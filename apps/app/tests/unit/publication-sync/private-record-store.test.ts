import { describe, expect, it, vi } from "vitest";
import { buildSubscriptionRecordKey } from "@serial/standard-site";
import type { OAuthSession } from "@atproto/oauth-client-node";
import {
  createPrivateSubscriptionStore,
  ensurePrivateSpace,
  pdsSupportsPrivateSpaces,
  privateSpaceRef,
} from "~/server/publication-sync/private-record-store";

const did = "did:plc:abcdefghijklmnopqrstuvwx";
const publication = `at://${did}/site.standard.publication/one`;
const collection = "site.standard.graph.subscription";
const space = `at:space/${did}/computer.serial.library/self`;
const uri = (key: string) => `${space}/${did}/${collection}/${key}`;

function fixture() {
  const fetchHandler = vi.fn<OAuthSession["fetchHandler"]>();
  const restore = vi.fn(
    async () => ({ fetchHandler }) as unknown as OAuthSession,
  );
  const authorizeWrite = vi.fn(async () => {});
  const store = createPrivateSubscriptionStore({
    did,
    restore,
    authorizeWrite,
  });
  return { store, fetchHandler, restore, authorizeWrite };
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const requestOf = (call: Parameters<OAuthSession["fetchHandler"]>) => ({
  url: new URL(call[0], "https://pds.example.com"),
  body: call[1]?.body ? JSON.parse(String(call[1].body)) : null,
});

describe("private subscription record store", () => {
  it("keeps one space per account, named by its DID alone", () => {
    expect(privateSpaceRef(did)).toBe(space);
  });

  it("lists through the signed-in session and names each record by its space URI", async () => {
    const f = fixture();
    f.fetchHandler
      .mockResolvedValueOnce(
        json({
          records: [
            { collection, rkey: "a", cid: "a", value: { publication } },
          ],
          cursor: "next",
        }),
      )
      .mockResolvedValueOnce(
        json({
          records: [
            { collection, rkey: "b", cid: "b", value: { publication } },
            { collection, rkey: "bad", cid: "c", value: {} },
          ],
        }),
      );
    expect(await f.store.list()).toEqual({
      records: [
        { uri: uri("a"), cid: "a", publicationUri: publication },
        { uri: uri("b"), cid: "b", publicationUri: publication },
      ],
      invalidRecordUris: [uri("bad")],
    });
    const first = requestOf(f.fetchHandler.mock.calls[0]!).url;
    expect(first.pathname).toBe("/xrpc/com.atproto.space.listRecords");
    expect(Object.fromEntries(first.searchParams)).toEqual({
      space,
      repo: did,
      collection,
      limit: "100",
    });
    expect(
      requestOf(f.fetchHandler.mock.calls[1]!).url.searchParams.get("cursor"),
    ).toBe("next");
    // A space has no public read, and reading asks for no write permission.
    expect(f.restore).toHaveBeenCalledTimes(2);
    expect(f.authorizeWrite).not.toHaveBeenCalled();
  });

  it("refuses a listing that strays outside the subscription collection", async () => {
    const f = fixture();
    f.fetchHandler.mockResolvedValue(
      json({
        records: [
          { collection: "com.example.post", rkey: "a", cid: "a", value: {} },
        ],
      }),
    );
    await expect(f.store.list()).rejects.toThrow(
      "Invalid publication subscription listing",
    );
  });

  it("writes a subscription under the key the public repository uses", async () => {
    const f = fixture();
    f.fetchHandler.mockResolvedValue(json({ uri: "ignored", cid: "new" }));
    const rkey = await buildSubscriptionRecordKey(publication);
    expect(await f.store.create(publication)).toEqual({
      uri: uri(rkey),
      cid: "new",
      publicationUri: publication,
    });
    const request = requestOf(f.fetchHandler.mock.calls[0]!);
    expect(request.url.pathname).toBe("/xrpc/com.atproto.space.putRecord");
    expect(request.body).toMatchObject({
      space,
      repo: did,
      collection,
      rkey,
      record: { $type: collection, publication },
    });
    // Before and after the session is read, as a refresh can take a while.
    expect(f.authorizeWrite).toHaveBeenCalledTimes(2);
  });

  it("deletes by key and never touches a record outside its space", async () => {
    const f = fixture();
    f.fetchHandler.mockResolvedValue(json({}));
    await f.store.remove({
      uri: uri("a"),
      cid: "a",
      publicationUri: publication,
    });
    expect(requestOf(f.fetchHandler.mock.calls[0]!).body).toEqual({
      space,
      repo: did,
      collection,
      rkey: "a",
    });
    await expect(
      f.store.remove({
        uri: `at://${did}/${collection}/a`,
        cid: "a",
        publicationUri: publication,
      }),
    ).rejects.toThrow("Subscription URI mismatch");
    expect(f.fetchHandler).toHaveBeenCalledTimes(1);
  });

  it("stops a write the caller no longer authorizes", async () => {
    const f = fixture();
    f.authorizeWrite.mockRejectedValue(new Error("changed"));
    await expect(f.store.create(publication)).rejects.toThrow("changed");
    expect(f.fetchHandler).not.toHaveBeenCalled();
  });

  it("reads the revision of the account's repo in the space", async () => {
    const f = fixture();
    f.fetchHandler.mockImplementation(async () =>
      json({
        spaces: [
          { space: "at:space/did:plc:other/com.example.forum/a", repoRev: "x" },
          { space, repoRev: "3lrev" },
        ],
      }),
    );
    expect(await f.store.latestRev()).toBe("3lrev");
    f.fetchHandler.mockImplementation(async () =>
      json({ spaces: [{ space }] }),
    );
    // Nothing written yet: there is no revision to compare against.
    expect(await f.store.latestRev()).toBeNull();
  });
});

describe("private space setup", () => {
  it("creates the personal space and leaves an existing one alone", async () => {
    const fetchHandler = vi
      .fn<OAuthSession["fetchHandler"]>()
      .mockResolvedValueOnce(json({ space }))
      .mockResolvedValueOnce(json({ error: "SpaceAlreadyExists" }, 400))
      .mockResolvedValueOnce(json({ error: "UnsupportedPolicy" }, 400));
    const restore = async () => ({ fetchHandler }) as unknown as OAuthSession;
    await ensurePrivateSpace({ did, restore });
    expect(requestOf(fetchHandler.mock.calls[0]!).body).toEqual({
      spaceType: "computer.serial.library",
      skey: "self",
      policy: { $type: "com.atproto.personalspace.policy" },
    });
    await expect(ensurePrivateSpace({ did, restore })).resolves.toBeUndefined();
    await expect(ensurePrivateSpace({ did, restore })).rejects.toThrow();
  });

  it.each([
    [json({ spaces: [] }), true],
    // The PDS knows the method and wants a scope the grant lacks.
    [json({ error: "InsufficientScope" }, 403), true],
    [json({ error: "MethodNotImplemented" }, 501), false],
    [json({ error: "XRPCNotSupported" }, 404), false],
    [new Response("Not Found", { status: 404 }), false],
    // An outage says nothing about spaces; the permission request decides.
    [json({ error: "InternalServerError" }, 500), true],
  ])(
    "reads spaces support from how the PDS answers",
    async (response, supported) => {
      const fetchHandler = vi
        .fn<OAuthSession["fetchHandler"]>()
        .mockResolvedValue(response);
      const restore = async () => ({ fetchHandler }) as unknown as OAuthSession;
      expect(await pdsSupportsPrivateSpaces({ did, restore })).toBe(supported);
    },
  );
});
