import { z } from "zod";
import {
  buildSubscriptionRecordKey,
  parseAtUri,
  parsePublicationUri,
  parseSubscriptionRecord,
  STANDARD_SITE_COLLECTIONS,
} from "@serial/standard-site";
import type { restoreAtprotoSession } from "~/server/auth/atproto/service";
import { createHardenedFetch } from "~/server/auth/atproto/hardened-fetch";
import { resolvePublicPds } from "~/server/auth/atproto/did-resolver";
import { createPublicationClient } from "~/server/rss/atprotoClient";

export type SubscriptionRecord = {
  uri: string;
  cid: string;
  publicationUri: string;
};
/** The subscription collection as the PDS lists it: what parses, and what does not. */
export type SubscriptionListing = {
  records: SubscriptionRecord[];
  invalidRecordUris: string[];
};
/** Subscription transport is independent of sync policy and persistence. */
export interface SubscriptionRecordStore {
  visibility: "public" | "private";
  latestRev: () => Promise<string | null>;
  list: () => Promise<SubscriptionListing>;
  create: (publicationUri: string) => Promise<SubscriptionRecord>;
  remove: (record: SubscriptionRecord) => Promise<void>;
}
const pageSchema = z.object({
  records: z.array(z.unknown()).max(100),
  cursor: z.string().max(4096).optional(),
});
const writeSchema = z.object({ uri: z.string(), cid: z.string() });
export const SUBSCRIPTION_COLLECTION = STANDARD_SITE_COLLECTIONS.subscription;
export const MAX_SUBSCRIPTION_RECORDS = 10_000;
const REQUEST_TIMEOUT_MS = 15_000;

/** The PDS answered a subscription request with an error. */
export class SubscriptionRequestError extends Error {
  constructor(
    readonly status: number,
    /** The XRPC error name, when the PDS gave one. */
    readonly code: string | null,
  ) {
    super(`Publication subscription request failed (${status})`);
  }
}

const errorBodySchema = z.object({ error: z.string() });

/** The response when the PDS took the request, and its error otherwise. */
export async function acceptedResponse(response: Response) {
  if (response.ok) return response;
  const body = errorBodySchema.safeParse(
    await response.json().catch(() => null),
  );
  throw new SubscriptionRequestError(
    response.status,
    body.success ? body.data.error : null,
  );
}

export function subscriptionRequestSignal() {
  return AbortSignal.timeout(REQUEST_TIMEOUT_MS);
}

/** The value Serial writes for a Publication subscription, in either location. */
export function subscriptionRecordValue(publicationUri: string) {
  return {
    $type: SUBSCRIPTION_COLLECTION,
    publication: publicationUri,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Reads a subscription listing page by page, within the bounds every
 * location keeps. `readPage` fetches one page. `toListed` turns one of its
 * entries into the `{ uri, cid, value }` shape, or throws when the entry does
 * not belong to the listing that was asked for.
 */
export async function readSubscriptionListing(input: {
  readPage: (cursor: string | undefined) => Promise<unknown>;
  toListed: (raw: unknown) => { uri: string };
}): Promise<SubscriptionListing> {
  const deadline = Date.now() + 45_000;
  const records: SubscriptionRecord[] = [];
  const invalidRecordUris: string[] = [];
  const seenUris = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    if (Date.now() >= deadline)
      throw new Error("Publication subscription listing timed out");
    // Each page names the next, so the pages are read in order.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const page = pageSchema.parse(await input.readPage(cursor));
    for (const raw of page.records) {
      const listed = input.toListed(raw);
      if (seenUris.has(listed.uri))
        throw new Error("Invalid publication subscription listing");
      seenUris.add(listed.uri);
      const record = parseSubscriptionRecord(listed);
      if (!record || !parsePublicationUri(record.value.publication)) {
        invalidRecordUris.push(listed.uri);
        continue;
      }
      records.push({
        uri: record.uri,
        cid: record.cid,
        publicationUri: record.value.publication,
      });
    }
    cursor = page.cursor;
    if (
      cursor &&
      (cursors.has(cursor) || seenUris.size >= MAX_SUBSCRIPTION_RECORDS)
    )
      throw new Error("Publication subscription listing exceeded its bounds");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return { records, invalidRecordUris };
}

export function createPublicSubscriptionStore(input: {
  did: string;
  authorizeWrite: () => Promise<void>;
  restore?: typeof restoreAtprotoSession;
  latestRev?: () => Promise<string | null>;
  fetch?: typeof globalThis.fetch;
  resolvePds?: typeof resolvePublicPds;
}): SubscriptionRecordStore {
  const restore =
    input.restore ??
    (async (did: string) =>
      (await import("~/server/auth/atproto/service")).restoreAtprotoSession(
        did,
      ));
  const fetch = input.fetch ?? createHardenedFetch();
  let pds: Promise<string> | undefined;
  async function request(
    method: string,
    query?: Record<string, string>,
    body?: unknown,
  ) {
    let response: Response;
    if (body) {
      await input.authorizeWrite();
      const session = await restore(input.did);
      await input.authorizeWrite();
      response = await session.fetchHandler(`/xrpc/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: subscriptionRequestSignal(),
      });
    } else {
      pds ??= (input.resolvePds ?? resolvePublicPds)(input.did);
      const url = new URL(`/xrpc/${method}`, await pds);
      url.search = new URLSearchParams(query).toString();
      response = await fetch(url, { signal: subscriptionRequestSignal() });
    }
    return acceptedResponse(response);
  }
  return {
    visibility: "public",
    latestRev:
      input.latestRev ?? (() => createPublicationClient().latestRev(input.did)),
    list: () =>
      readSubscriptionListing({
        async readPage(cursor) {
          const response = await request("com.atproto.repo.listRecords", {
            repo: input.did,
            collection: SUBSCRIPTION_COLLECTION,
            limit: "100",
            ...(cursor ? { cursor } : {}),
          });
          return response.json();
        },
        toListed(raw) {
          const envelope = z.looseObject({ uri: z.string() }).parse(raw);
          const uri = parseAtUri(envelope.uri);
          if (
            !uri ||
            uri.did !== input.did ||
            uri.collection !== SUBSCRIPTION_COLLECTION
          )
            throw new Error("Invalid publication subscription listing");
          return envelope;
        },
      }),
    async create(publicationUri) {
      const rkey = await buildSubscriptionRecordKey(publicationUri);
      const response = await request("com.atproto.repo.putRecord", undefined, {
        repo: input.did,
        collection: SUBSCRIPTION_COLLECTION,
        rkey,
        swapRecord: null,
        record: subscriptionRecordValue(publicationUri),
      });
      const record = writeSchema.parse(await response.json());
      if (record.uri !== `at://${input.did}/${SUBSCRIPTION_COLLECTION}/${rkey}`)
        throw new Error("Subscription URI mismatch");
      return { ...record, publicationUri };
    },
    async remove(record) {
      const uri = parseAtUri(record.uri);
      if (
        !uri ||
        uri.did !== input.did ||
        uri.collection !== SUBSCRIPTION_COLLECTION
      )
        throw new Error("Subscription URI mismatch");
      await request("com.atproto.repo.deleteRecord", undefined, {
        repo: input.did,
        collection: SUBSCRIPTION_COLLECTION,
        rkey: uri.rkey,
        swapRecord: record.cid,
      });
    },
  };
}
