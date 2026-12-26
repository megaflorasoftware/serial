import type { ConnectionState } from "~/lib/data/atoms";

export type ReaderChunkPreloadStatus = "idle" | "loading" | "loaded";

/**
 * The reader route ships as its own code-split chunk. After a deploy the
 * page can boot from new HTML while the previous service worker still
 * controls it, so the new reader chunk is in neither the old precache nor
 * the runtime script cache until something imports it. Fetch it as soon as
 * there is offline-readable content to show and a live connection to fetch
 * it over. The page gets one attempt, so it must never start while
 * disconnected.
 */
export function shouldPreloadReaderChunk(input: {
  connectionState: ConnectionState;
  hasOfflineContent: boolean;
  status: ReaderChunkPreloadStatus;
}) {
  return (
    input.status === "idle" &&
    input.hasOfflineContent &&
    input.connectionState === "connected"
  );
}

export function hasAnyKey(record: Record<string, unknown>) {
  for (const key in record) {
    if (Object.hasOwn(record, key)) return true;
  }
  return false;
}

// Session-scoped: the router caches a loaded chunk and does not report a
// failed import, so "loaded" records that the page's one attempt finished,
// not that it succeeded.
let status: ReaderChunkPreloadStatus = "idle";

export function getReaderChunkPreloadStatus() {
  return status;
}

export function setReaderChunkPreloadStatus(next: ReaderChunkPreloadStatus) {
  status = next;
}

export function resetReaderChunkPreloadForTests() {
  status = "idle";
}
