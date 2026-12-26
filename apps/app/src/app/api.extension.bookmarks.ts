import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  BOOKMARK_CAPTURE_LIMITS,
  EXTENSION_BOOKMARK_CONTRACT_VERSION,
  EXTENSION_CAPTURE_FAILURE_REASONS,
  extensionCaptureCandidateSchema,
  extensionDiscoveredFeedsSchema,
} from "~/server/bookmarks/contracts";
import {
  BookmarkNotFoundError,
  deleteBookmark,
  saveBookmarkFromExtension,
  setBookmarkTag,
  setBookmarkView,
} from "~/server/bookmarks/service";
import { tagNameSchema } from "~/lib/schemas/tag-name";
import { InvalidBookmarkUrlError } from "~/server/bookmarks/url";
import { authenticatedExtensionUser } from "~/server/auth/extensionRequest";
import { db } from "~/server/db";
import { loadExtensionBookmarkWorkspace } from "~/server/bookmarks/extensionWorkspace";
import {
  createExtensionBookmarkTag,
  createExtensionBookmarkView,
} from "~/server/bookmarks/extensionOrganization";
import {
  publishBookmarkConsolidationDeletions,
  publishBookmarkDeletion,
  publishBookmarkUpsert,
} from "~/server/mixed-content/events";
import {
  extensionPreflightResponse,
  extensionJsonResponse as jsonResponse,
  prepareExtensionJsonRequest,
} from "~/server/http/extensionApi";
import { ALL_CONTENT_STATUS_KEYS } from "~/lib/reconciliation";
import { organizationInvalidationSummary } from "~/server/reconciliation/invalidation";

export function preflightResponse() {
  return extensionPreflightResponse(["POST", "PATCH", "DELETE"]);
}

type ExtensionBookmarkRouteDependencies = {
  authenticate: typeof authenticatedExtensionUser;
  save: typeof saveBookmarkFromExtension;
  notify?: (
    userId: string,
    result: Awaited<ReturnType<typeof saveBookmarkFromExtension>>,
  ) => ReturnType<typeof publishBookmarkUpsert>;
  workspace?: typeof loadExtensionBookmarkWorkspace;
};

const DEFAULT_ROUTE_DEPENDENCIES: ExtensionBookmarkRouteDependencies = {
  authenticate: authenticatedExtensionUser,
  save: saveBookmarkFromExtension,
  notify: async (userId, result) => {
    const removedBookmarkIds =
      result.removedBookmarkIds ??
      (result.removedBookmarkId ? [result.removedBookmarkId] : []);
    await publishBookmarkConsolidationDeletions({
      userId,
      bookmarkIds: removedBookmarkIds,
      canonicalUrl: result.bookmark.canonicalUrl,
    });
    return publishBookmarkUpsert({
      database: db,
      userId,
      bookmarkId: result.bookmark.id,
      contentStatusKeys: ALL_CONTENT_STATUS_KEYS,
    });
  },
  workspace: loadExtensionBookmarkWorkspace,
};

const extensionBookmarkRequestSchema = z.strictObject({
  contractVersion: z.literal(EXTENSION_BOOKMARK_CONTRACT_VERSION),
  sourceUrl: z.string(),
  bookmarkId: z.string().min(1).optional(),
  capture: extensionCaptureCandidateSchema,
  captureFailureReason: z.enum(EXTENSION_CAPTURE_FAILURE_REASONS).optional(),
  feeds: extensionDiscoveredFeedsSchema.optional().default([]),
});

export async function saveExtensionBookmark(
  request: Request,
  dependencies: ExtensionBookmarkRouteDependencies = DEFAULT_ROUTE_DEPENDENCIES,
) {
  const prepared = await prepareExtensionJsonRequest({
    request,
    maxBytes: BOOKMARK_CAPTURE_LIMITS.extensionRequestBytes,
    requestLabel: "bookmark",
    authenticate: dependencies.authenticate,
  });
  if (!prepared.ok) return prepared.response;
  const authenticatedUser = prepared.user;

  try {
    const parsedRequest = extensionBookmarkRequestSchema.safeParse(
      prepared.body,
    );
    if (!parsedRequest.success) {
      return jsonResponse({ error: "The bookmark request is invalid" }, 400);
    }
    const bookmarkRequest = parsedRequest.data;
    const result = await dependencies.save({
      database: db,
      userId: authenticatedUser.id,
      sourceUrl: bookmarkRequest.sourceUrl,
      bookmarkId: bookmarkRequest.bookmarkId,
      capture: bookmarkRequest.capture,
      captureFailureReason: bookmarkRequest.captureFailureReason,
    });
    const publishedBookmark = await dependencies.notify?.(
      authenticatedUser.id,
      result,
    );
    const workspace = await dependencies.workspace?.({
      database: db,
      userId: authenticatedUser.id,
      bookmarkId: result.bookmark.id,
      ...(publishedBookmark ? { bookmark: publishedBookmark } : {}),
    });
    return jsonResponse(
      workspace
        ? {
            ...result,
            feeds: bookmarkRequest.feeds,
            bookmark: workspace.bookmark,
            workspace: {
              views: workspace.views,
              tags: workspace.tags,
            },
          }
        : { ...result, feeds: bookmarkRequest.feeds },
      result.disposition === "created" ? 201 : 200,
    );
  } catch (error) {
    if (error instanceof TypeError) {
      return jsonResponse({ error: "The bookmark request is invalid" }, 400);
    }
    if (error instanceof InvalidBookmarkUrlError) {
      return jsonResponse({ error: "The bookmark URL is invalid" }, 400);
    }
    if (error instanceof BookmarkNotFoundError) {
      return jsonResponse({ error: "The Bookmark was not found" }, 404);
    }
    return jsonResponse({ error: "Unable to save the bookmark" }, 500);
  }
}

const extensionBookmarkMutationSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("set-view"),
    bookmarkId: z.string().min(1),
    viewId: z.number().int().positive(),
    assigned: z.boolean(),
  }),
  z.strictObject({
    action: z.literal("set-tag"),
    bookmarkId: z.string().min(1),
    tagId: z.number().int().positive(),
    assigned: z.boolean(),
  }),
  z.strictObject({
    action: z.literal("create-view"),
    bookmarkId: z.string().min(1),
    name: z.string().trim().min(1).max(256),
  }),
  z.strictObject({
    action: z.literal("create-tag"),
    bookmarkId: z.string().min(1),
    name: z.string().trim().max(256).pipe(tagNameSchema),
  }),
]);

type ExtensionBookmarkMutationDependencies = {
  authenticate: typeof authenticatedExtensionUser;
  setView: typeof setBookmarkView;
  setTag: typeof setBookmarkTag;
  createView: typeof createExtensionBookmarkView;
  createTag: typeof createExtensionBookmarkTag;
  publish: typeof publishBookmarkUpsert;
};

const DEFAULT_MUTATION_DEPENDENCIES: ExtensionBookmarkMutationDependencies = {
  authenticate: authenticatedExtensionUser,
  setView: setBookmarkView,
  setTag: setBookmarkTag,
  createView: createExtensionBookmarkView,
  createTag: createExtensionBookmarkTag,
  publish: publishBookmarkUpsert,
};

export async function mutateExtensionBookmark(
  request: Request,
  dependencies: ExtensionBookmarkMutationDependencies = DEFAULT_MUTATION_DEPENDENCIES,
) {
  const prepared = await prepareExtensionJsonRequest({
    request,
    maxBytes: BOOKMARK_CAPTURE_LIMITS.extensionRequestBytes,
    requestLabel: "bookmark",
    authenticate: dependencies.authenticate,
  });
  if (!prepared.ok) return prepared.response;
  const authenticatedUser = prepared.user;
  try {
    const mutation = extensionBookmarkMutationSchema.parse(prepared.body);
    let createdOption:
      | {
          kind: "view";
          option: Awaited<ReturnType<typeof createExtensionBookmarkView>>;
        }
      | {
          kind: "tag";
          option: Awaited<ReturnType<typeof createExtensionBookmarkTag>>;
        }
      | undefined;
    if (mutation.action === "set-view") {
      await dependencies.setView({
        database: db,
        userId: authenticatedUser.id,
        bookmarkId: mutation.bookmarkId,
        viewId: mutation.viewId,
        assigned: mutation.assigned,
      });
    } else if (mutation.action === "set-tag") {
      await dependencies.setTag({
        database: db,
        userId: authenticatedUser.id,
        bookmarkId: mutation.bookmarkId,
        tagId: mutation.tagId,
        assigned: mutation.assigned,
      });
    } else if (mutation.action === "create-view") {
      const option = await dependencies.createView({
        database: db,
        userId: authenticatedUser.id,
        bookmarkId: mutation.bookmarkId,
        name: mutation.name,
      });
      createdOption = { kind: "view", option };
    } else {
      const option = await dependencies.createTag({
        database: db,
        userId: authenticatedUser.id,
        bookmarkId: mutation.bookmarkId,
        name: mutation.name,
      });
      createdOption = { kind: "tag", option };
    }
    const bookmark = await dependencies.publish({
      database: db,
      userId: authenticatedUser.id,
      bookmarkId: mutation.bookmarkId,
      invalidation: organizationInvalidationSummary(),
    });
    if (!bookmark) throw new BookmarkNotFoundError("Bookmark not found");
    return jsonResponse({
      bookmark,
      ...(createdOption ? { createdOption } : {}),
    });
  } catch (error) {
    if (error instanceof BookmarkNotFoundError) {
      return jsonResponse({ error: "The Bookmark was not found" }, 404);
    }
    if (error instanceof z.ZodError || error instanceof TypeError) {
      return jsonResponse({ error: "The bookmark request is invalid" }, 400);
    }
    return jsonResponse({ error: "Unable to update the Bookmark" }, 500);
  }
}

const extensionBookmarkDeleteSchema = z.strictObject({
  bookmarkId: z.string().min(1),
});

type ExtensionBookmarkRemovalDependencies = {
  authenticate: typeof authenticatedExtensionUser;
  remove: typeof deleteBookmark;
  publish: typeof publishBookmarkDeletion;
};

const DEFAULT_REMOVAL_DEPENDENCIES: ExtensionBookmarkRemovalDependencies = {
  authenticate: authenticatedExtensionUser,
  remove: deleteBookmark,
  publish: publishBookmarkDeletion,
};

export async function removeExtensionBookmark(
  request: Request,
  dependencies: ExtensionBookmarkRemovalDependencies = DEFAULT_REMOVAL_DEPENDENCIES,
) {
  const prepared = await prepareExtensionJsonRequest({
    request,
    maxBytes: BOOKMARK_CAPTURE_LIMITS.extensionRequestBytes,
    requestLabel: "bookmark",
    authenticate: dependencies.authenticate,
  });
  if (!prepared.ok) return prepared.response;
  const authenticatedUser = prepared.user;
  try {
    const input = extensionBookmarkDeleteSchema.parse(prepared.body);
    const deleted = await dependencies.remove({
      database: db,
      userId: authenticatedUser.id,
      bookmarkId: input.bookmarkId,
    });
    await dependencies.publish({
      userId: authenticatedUser.id,
      id: deleted.id,
      canonicalUrl: deleted.canonicalUrl,
      invalidation: organizationInvalidationSummary(),
    });
    return jsonResponse({ bookmarkId: deleted.id });
  } catch (error) {
    if (error instanceof BookmarkNotFoundError) {
      return jsonResponse({ error: "The Bookmark was not found" }, 404);
    }
    if (error instanceof z.ZodError || error instanceof TypeError) {
      return jsonResponse({ error: "The bookmark request is invalid" }, 400);
    }
    return jsonResponse({ error: "Unable to remove the Bookmark" }, 500);
  }
}

export const Route = createFileRoute("/api/extension/bookmarks")({
  server: {
    handlers: {
      POST: ({ request }) => saveExtensionBookmark(request),
      PATCH: ({ request }) => mutateExtensionBookmark(request),
      DELETE: ({ request }) => removeExtensionBookmark(request),
      OPTIONS: () => preflightResponse(),
    },
  },
});
