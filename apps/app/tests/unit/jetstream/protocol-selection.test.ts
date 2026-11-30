import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocketServer } from "ws";
import { afterEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createBookmarkTestDatabase } from "../bookmarks/database";
import type { StreamTransport } from "~/server/jetstream/transport";
import { resolveStreamService } from "~/server/jetstream/endpoint";
import { ensureStream } from "~/server/jetstream/store";
import {
  refreshStreamOrigin,
  startStreamWorker,
} from "~/server/jetstream/service";
import { insertFeedWithOrigins, withOrigins } from "~/server/feeds/origins";
import { retryStream } from "~/server/jetstream/transport";
import {
  atprotoStreamState,
  feedOriginAtproto,
  feedOriginAtprotoDocuments,
  feedOrigins,
  feeds,
  user,
} from "~/server/db/schema";

const state = vi.hoisted(() => ({
  endpoint: "",
  transports: [] as string[],
  opened: [] as string[],
}));
vi.mock("~/env", () => ({
  env: {
    get ATPROTO_JETSTREAM_ENDPOINT() {
      return state.endpoint;
    },
    BACKGROUND_REFRESH_ENABLED: true,
  },
}));
vi.mock("~/server/jetstream/transport", () => ({
  createStreamTransport: ({ service }: { service: string }) => {
    state.transports.push(service);
    return {
      service,
      hasReplay: false,
      report: vi.fn(),
      tip: async () => 1,
      recover() {
        throw new Error("No recovery in this fixture");
      },
      async *stream(_after: number, signal: AbortSignal) {
        state.opened.push(service);
        // The connection opens and delivers nothing until it is closed.
        await new Promise((resolve) =>
          signal.addEventListener("abort", resolve),
        );
        yield* [];
      },
    } as unknown as StreamTransport;
  },
  retryStream: vi.fn(() => delay(5)),
}));
vi.mock("~/server/api/publisher", () => ({ publisher: { publish: vi.fn() } }));
vi.mock("~/server/subscriptions/helpers", () => ({
  getUserPlanId: async () => "pro",
}));
vi.mock("~/server/logger", () => ({
  captureException: vi.fn(),
  logMessage: vi.fn(),
  logWarning: vi.fn(),
  logError: vi.fn(),
}));

let fixture: Awaited<ReturnType<typeof createBookmarkTestDatabase>> | undefined;
let closeHost: (() => Promise<void>) | undefined;
afterEach(async () => {
  await closeHost?.();
  await fixture?.cleanup();
  closeHost = fixture = undefined;
  state.transports = [];
  state.opened = [];
});

/** A v2 host whose first upgrade is misrouted to a 404, as a proxy might once. */
async function hostWithOneMisroute() {
  const server = createServer();
  const sockets = new WebSocketServer({
    noServer: true,
    handleProtocols: () => "xrpc.v1.json",
  });
  let upgrades = 0;
  server.on("upgrade", (request, socket, head) => {
    if (upgrades++ === 0) {
      socket.end("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => ws.close());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error();
  closeHost = () =>
    new Promise<void>((resolve) =>
      sockets.close(() => server.close(() => resolve())),
    );
  return `http://127.0.0.1:${address.port}`;
}

/** A host that answers every upgrade with `status`, and counts them. */
async function hostAnswering(status: number) {
  const server = createServer();
  const host = { service: "", upgrades: 0 };
  server.on("upgrade", (_request, socket) => {
    host.upgrades++;
    socket.end(`HTTP/1.1 ${status} Test\r\nContent-Length: 0\r\n\r\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closeHost = () =>
    new Promise<void>((resolve) => server.close(() => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error();
  host.service = `http://127.0.0.1:${address.port}`;
  return host;
}

/** Runs the worker until `connected` holds, then stops it. */
async function runWorkerUntil(
  database: NonNullable<typeof fixture>["database"],
  connected: () => void,
  start = startStreamWorker,
) {
  const shutdown = new AbortController();
  const worker = start(database, shutdown.signal);
  try {
    await vi.waitFor(connected, { timeout: 3000 });
  } finally {
    shutdown.abort();
    await worker;
  }
}

/** A reader whose Feed follows one Publication, so the worker connects. */
async function followedOrigin(
  database: NonNullable<typeof fixture>["database"],
) {
  const now = new Date();
  await database.insert(user).values({
    id: "reader",
    name: "Reader",
    email: "reader@example.com",
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  const feed = await insertFeedWithOrigins(database, {
    userId: "reader",
    isActive: true,
    details: {
      name: "Publication",
      platform: "website",
      imageUrl: "",
      origins: [
        {
          kind: "atproto",
          locator: "at://did:plc:alice/site.standard.publication/site",
        },
      ],
    },
  });
  return feed.origins[0]!.id;
}

it("resumes on v2 after a restart when the first probe on a fresh database was misrouted", async () => {
  fixture = await createBookmarkTestDatabase();
  const service = await hostWithOneMisroute();
  state.endpoint = service;
  await followedOrigin(fixture.database);
  // First process: the misrouted probe answers v1 and the fresh checkpoint takes it.
  await ensureStream(fixture.database, await resolveStreamService(service));
  // Restart: a new process probes again and the host answers v2.
  vi.resetModules();
  const restarted = await import("~/server/jetstream/endpoint");
  const resolved = await restarted.resolveStreamService(service);
  expect(resolved).toBe(service);
  // The restarted worker that takes the lease moves the checkpoint to v2.
  const { startStreamWorker: restartedWorker } =
    await import("~/server/jetstream/service");
  await runWorkerUntil(
    fixture.database,
    () => expect(state.opened).toEqual([service]),
    restartedWorker,
  );
  await expect(ensureStream(fixture.database, resolved)).resolves.toMatchObject(
    { service },
  );
});

it("connects the worker on v2 once a v2 host stops misrouting its probe", async () => {
  fixture = await createBookmarkTestDatabase();
  const database = fixture.database;
  const service = await hostWithOneMisroute();
  state.endpoint = service;
  await followedOrigin(database);
  // A healthy v2 checkpoint from before this process started.
  await database
    .insert(atprotoStreamState)
    .values({ id: "primary", service, seq: "1" });
  await runWorkerUntil(database, () => expect(state.opened).toEqual([service]));
});

it("asks the host again as the lease holder connects after a misrouted probe, and moves to v2", async () => {
  fixture = await createBookmarkTestDatabase();
  const database = fixture.database;
  const service = await hostWithOneMisroute();
  state.endpoint = service;
  await followedOrigin(database);
  // The fresh checkpoint starts on v1; the probe as the worker connects
  // opens a v2 connection.
  await runWorkerUntil(database, () => expect(state.opened).toEqual([service]));
  expect(state.transports).toEqual([`${service}/subscribe`, service]);
  expect(await database.select().from(atprotoStreamState)).toMatchObject([
    { service, seq: null, generation: 1 },
  ]);
});

it.each([
  ["no answer", 503],
  ["a request for credentials", 401],
])(
  "keeps a v1 checkpoint when the lease holder's probe gets %s",
  async (_answer, status) => {
    fixture = await createBookmarkTestDatabase();
    const database = fixture.database;
    const host = await hostAnswering(status);
    state.endpoint = host.service;
    await followedOrigin(database);
    // A recent v1 cursor, which the worker resumes from.
    const seq = String(Date.now() * 1000);
    await database
      .insert(atprotoStreamState)
      .values({ id: "primary", service: `${host.service}/subscribe`, seq });
    await runWorkerUntil(database, () =>
      expect(state.opened).toEqual([`${host.service}/subscribe`]),
    );
    expect(host.upgrades).toBe(1);
    expect(await database.select().from(atprotoStreamState)).toMatchObject([
      { service: `${host.service}/subscribe`, seq, generation: 0 },
    ]);
  },
);

it("moves a v2 checkpoint to v1, losing every position it held, once the configuration names /subscribe on the same host", async () => {
  fixture = await createBookmarkTestDatabase();
  const database = fixture.database;
  const service = "https://jetstream.example.com";
  state.endpoint = `${service}/subscribe`;
  const originId = await followedOrigin(database);
  // A covered origin with positions from the v2 stream.
  await database
    .update(feedOriginAtproto)
    .set({
      initialized: true,
      streamService: service,
      streamSeq: "50",
      streamMode: "live",
      publicationSeq: "10",
      accountSeq: "20",
      repositorySeq: "30",
      identitySeq: "40",
    })
    .where(eq(feedOriginAtproto.originId, originId));
  await database.insert(feedOriginAtprotoDocuments).values({
    originId,
    uri: "at://did:plc:alice/site.standard.document/post",
    cid: "post",
    status: "ready",
    eventSeq: "45",
  });
  await database
    .update(feedOrigins)
    .set({ nextFetchAt: new Date(Date.now() + 6 * 60 * 60 * 1000) })
    .where(eq(feedOrigins.id, originId));
  await database
    .insert(atprotoStreamState)
    .values({ id: "primary", service, seq: "50" });
  // The worker claims the stream on v2, moves it, and takes the new
  // protocol's tip as its boundary.
  await runWorkerUntil(database, () =>
    expect(state.opened).toEqual([`${service}/subscribe`]),
  );
  expect(state.transports).toEqual([service, `${service}/subscribe`]);
  expect(await database.select().from(atprotoStreamState)).toMatchObject([
    { service: `${service}/subscribe`, seq: null, generation: 1 },
  ]);
  // The origin scans its repository at its next refresh, which is now.
  const origin = (await database
    .select()
    .from(feedOriginAtproto)
    .where(eq(feedOriginAtproto.originId, originId))
    .get())!;
  expect(origin).toMatchObject({
    streamService: `${service}/subscribe`,
    streamSeq: null,
    streamMode: "direct",
    publicationSeq: null,
    accountSeq: null,
    repositorySeq: null,
    identitySeq: null,
  });
  expect(
    (await database.select().from(feedOriginAtprotoDocuments))[0]?.eventSeq,
  ).toBeNull();
  const schedule = (await database
    .select()
    .from(feedOrigins)
    .where(eq(feedOrigins.id, originId))
    .get())!;
  expect(schedule.nextFetchAt!.getTime()).toBeLessThanOrEqual(Date.now());
});

it("refuses a checkpoint on another host even when the configuration names /subscribe", async () => {
  fixture = await createBookmarkTestDatabase();
  const database = fixture.database;
  state.endpoint = "https://jetstream.example.com/subscribe";
  await followedOrigin(database);
  await database
    .insert(atprotoStreamState)
    .values({ id: "primary", service: "https://other.example.com", seq: "50" });
  vi.mocked(retryStream).mockClear();
  // The worker is refused, waits, and is refused again.
  await runWorkerUntil(database, () =>
    expect(vi.mocked(retryStream).mock.calls.length).toBeGreaterThan(1),
  );
  expect(state.opened).toEqual([]);
  expect(await database.select().from(atprotoStreamState)).toMatchObject([
    { service: "https://other.example.com", seq: "50", generation: 0 },
  ]);
});

/** The reader's Feed and origin, as a fetch hands them to the stream. */
async function fetchable(database: NonNullable<typeof fixture>["database"]) {
  const [feed] = await withOrigins(
    database,
    await database.select().from(feeds),
  );
  return { feed: feed!, origin: feed!.origins[0]! };
}

it("refreshes on the checkpoint's protocol without moving it when the configuration names the other one", async () => {
  fixture = await createBookmarkTestDatabase();
  const database = fixture.database;
  const service = "https://jetstream.example.com";
  state.endpoint = `${service}/subscribe`;
  const originId = await followedOrigin(database);
  // A v2 origin in a recovery backoff, so the refresh contacts no host.
  await database
    .update(feedOriginAtproto)
    .set({
      initialized: true,
      streamService: service,
      streamSeq: "50",
      streamMode: "catchup",
      accountSeq: "20",
      recoveryRetryAt: new Date(Date.now() + 60_000),
    })
    .where(eq(feedOriginAtproto.originId, originId));
  await database
    .insert(atprotoStreamState)
    .values({ id: "primary", service, seq: "50" });
  const { outcome } = await refreshStreamOrigin(
    database,
    await fetchable(database),
  );
  expect(outcome.status).toBe("deferred");
  expect(state.transports).toEqual([service]);
  expect(await database.select().from(atprotoStreamState)).toMatchObject([
    { service, seq: "50", generation: 0 },
  ]);
  expect(
    await database
      .select()
      .from(feedOriginAtproto)
      .where(eq(feedOriginAtproto.originId, originId))
      .get(),
  ).toMatchObject({
    streamService: service,
    streamSeq: "50",
    accountSeq: "20",
  });
});

it("refreshes a v1 checkpoint without probing the host", async () => {
  fixture = await createBookmarkTestDatabase();
  const database = fixture.database;
  const host = await hostAnswering(404);
  state.endpoint = host.service;
  const originId = await followedOrigin(database);
  await database
    .update(feedOriginAtproto)
    .set({
      streamService: `${host.service}/subscribe`,
      recoveryRetryAt: new Date(Date.now() + 60_000),
    })
    .where(eq(feedOriginAtproto.originId, originId));
  await database
    .insert(atprotoStreamState)
    .values({ id: "primary", service: `${host.service}/subscribe`, seq: "1" });
  for (let refresh = 0; refresh < 2; refresh++)
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    await refreshStreamOrigin(database, await fetchable(database));
  expect(host.upgrades).toBe(0);
  expect(state.transports).toEqual([
    `${host.service}/subscribe`,
    `${host.service}/subscribe`,
  ]);
});
