import { z } from "zod";
import { buildSubscriptionRecordKey, isRecordKey } from "@serial/standard-site";
import {
  acceptedResponse,
  readSubscriptionListing,
  SUBSCRIPTION_COLLECTION,
  subscriptionRecordValue,
  SubscriptionRequestError,
  subscriptionRequestSignal,
} from "./record-store";
import type { SubscriptionRecordStore } from "./record-store";
import type { restoreAtprotoSession } from "~/server/auth/atproto/service";
import {
  ATPROTO_SPACE_KEY,
  ATPROTO_SPACE_TYPE,
} from "~/server/auth/atproto/config";

/**
 * The one private space Serial keeps for an account. The user is its
 * authority, so its reference follows from their DID alone.
 */
export function privateSpaceRef(did: string) {
  return `at:space/${did}/${ATPROTO_SPACE_TYPE}/${ATPROTO_SPACE_KEY}`;
}

const PERSONAL_SPACE_POLICY = { $type: "com.atproto.personalspace.policy" };
const spacesSchema = z.object({
  spaces: z.array(
    z.looseObject({ space: z.string(), repoRev: z.string().optional() }),
  ),
});
/** A space listing names each record by collection and key, with no URI. */
const listedSchema = z.looseObject({
  collection: z.string(),
  rkey: z.string(),
  cid: z.string(),
});
const writeSchema = z.object({ cid: z.string() });

type SpaceRequests = {
  did: string;
  restore?: typeof restoreAtprotoSession;
};

/** Every space request is signed in: a space has no public read. */
function spaceRequests(input: SpaceRequests) {
  const restore =
    input.restore ??
    (async (did: string) =>
      (await import("~/server/auth/atproto/service")).restoreAtprotoSession(
        did,
      ));
  return {
    async read(method: string, query: Record<string, string>) {
      const session = await restore(input.did);
      const search = new URLSearchParams(query).toString();
      return acceptedResponse(
        await session.fetchHandler(`/xrpc/${method}?${search}`, {
          signal: subscriptionRequestSignal(),
        }),
      );
    },
    /** `authorize` runs on both sides of reading the session, as a refresh can take a while. */
    async write(
      method: string,
      body: unknown,
      authorize?: () => Promise<void>,
    ) {
      await authorize?.();
      const session = await restore(input.did);
      await authorize?.();
      return acceptedResponse(
        await session.fetchHandler(`/xrpc/${method}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: subscriptionRequestSignal(),
        }),
      );
    },
  };
}

function hasCode(error: unknown, code: string) {
  return error instanceof SubscriptionRequestError && error.code === code;
}

/** Creates the account's private space, or leaves the one it already has. */
export async function ensurePrivateSpace(input: SpaceRequests) {
  try {
    await spaceRequests(input).write("com.atproto.space.createSpace", {
      spaceType: ATPROTO_SPACE_TYPE,
      skey: ATPROTO_SPACE_KEY,
      policy: PERSONAL_SPACE_POLICY,
    });
  } catch (error) {
    if (!hasCode(error, "SpaceAlreadyExists")) throw error;
  }
}

/** A PDS that does not know the space methods answers this way. */
const UNSUPPORTED_STATUSES = new Set([404, 501]);
const UNSUPPORTED_CODES = new Set(["MethodNotImplemented", "XRPCNotSupported"]);

/**
 * Whether the account's PDS has spaces at all. Nothing advertises it, so this
 * asks for the account's spaces and reads the refusal: a PDS without spaces
 * does not know the method, while one with them answers or asks for a scope.
 * Any other failure says nothing either way and counts as support, since the
 * permission request is the real test.
 */
export async function pdsSupportsPrivateSpaces(input: SpaceRequests) {
  try {
    await spaceRequests(input).read("com.atproto.space.listSpaces", {
      spaceType: ATPROTO_SPACE_TYPE,
      limit: "1",
    });
    return true;
  } catch (error) {
    return !(
      error instanceof SubscriptionRequestError &&
      (UNSUPPORTED_STATUSES.has(error.status) ||
        UNSUPPORTED_CODES.has(error.code ?? ""))
    );
  }
}

/** Publication subscriptions in the account's private space. */
export function createPrivateSubscriptionStore(
  input: SpaceRequests & { authorizeWrite: () => Promise<void> },
): SubscriptionRecordStore {
  const space = privateSpaceRef(input.did);
  const requests = spaceRequests(input);
  const recordUri = (rkey: string) =>
    `${space}/${input.did}/${SUBSCRIPTION_COLLECTION}/${rkey}`;
  const recordUriPrefix = recordUri("");
  const write = (method: string, body: Record<string, unknown>) =>
    requests.write(
      method,
      { space, repo: input.did, collection: SUBSCRIPTION_COLLECTION, ...body },
      input.authorizeWrite,
    );
  return {
    visibility: "private",
    async latestRev() {
      const response = await requests.read("com.atproto.space.listSpaces", {
        spaceDid: input.did,
        spaceType: ATPROTO_SPACE_TYPE,
        limit: "100",
      });
      const { spaces } = spacesSchema.parse(await response.json());
      return spaces.find((listed) => listed.space === space)?.repoRev ?? null;
    },
    list: () =>
      readSubscriptionListing({
        async readPage(cursor) {
          const response = await requests.read(
            "com.atproto.space.listRecords",
            {
              space,
              repo: input.did,
              collection: SUBSCRIPTION_COLLECTION,
              limit: "100",
              ...(cursor ? { cursor } : {}),
            },
          );
          return response.json();
        },
        toListed(raw) {
          const listed = listedSchema.parse(raw);
          if (
            listed.collection !== SUBSCRIPTION_COLLECTION ||
            !isRecordKey(listed.rkey)
          )
            throw new Error("Invalid publication subscription listing");
          return { ...listed, uri: recordUri(listed.rkey) };
        },
      }),
    async create(publicationUri) {
      const rkey = await buildSubscriptionRecordKey(publicationUri);
      const response = await write("com.atproto.space.putRecord", {
        rkey,
        record: subscriptionRecordValue(publicationUri),
      });
      const { cid } = writeSchema.parse(await response.json());
      return { uri: recordUri(rkey), cid, publicationUri };
    },
    async remove(record) {
      const rkey = record.uri.startsWith(recordUriPrefix)
        ? record.uri.slice(recordUriPrefix.length)
        : "";
      if (!isRecordKey(rkey)) throw new Error("Subscription URI mismatch");
      await write("com.atproto.space.deleteRecord", { rkey });
    },
  };
}
