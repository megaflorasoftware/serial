import { describe, expect, it, vi } from "vitest";

/**
 * The client-mode seam behind atproto soft-disable and the dev loopback
 * client: PUBLIC_BASE_URL alone decides whether this instance runs the
 * confidential client (https), the RFC 8252 loopback development client
 * (plain-http loopback outside production), or no client at all — in which
 * case isAtprotoConfigured() must report false even with both keys set, so
 * no surface renders flows the SDK would reject at construction.
 */

interface MockEnv {
  PUBLIC_BASE_URL: string;
  NODE_ENV: "development" | "test" | "production";
  LOG_LEVEL: "error" | "warning" | "info" | "debug";
  TRUSTED_ORIGINS: string[];
  COOKIE_DOMAIN?: string;
  ATPROTO_CLIENT_PRIVATE_KEYS?: string;
  ATPROTO_STORE_ENCRYPTION_KEY?: string;
  SENTRY_DSN_BACKEND?: string;
}

const envHolder = vi.hoisted(() => {
  const holder: { current: MockEnv } = {
    current: {
      PUBLIC_BASE_URL: "https://serial.example",
      NODE_ENV: "development",
      LOG_LEVEL: "error",
      TRUSTED_ORIGINS: [],
    },
  };
  return holder;
});

vi.mock("~/env", () => ({
  get env() {
    return envHolder.current;
  },
}));

const { getAtprotoClientMode } = await import("~/server/auth/atproto/mode");
const {
  getAtprotoClientMetadata,
  assertAllowedAtprotoScope,
  hasAtprotoWriteScope,
  retainAllowedAtprotoScope,
  ATPROTO_SPACE_SCOPE,
  atprotoScopeForStorage,
  atprotoScopeWith,
  hasAtprotoSpaceScope,
  hasAtprotoStorageScope,
} = await import("~/server/auth/atproto/config");
const { isAtprotoConfigured } = await import("~/server/auth/constants");

function setEnv(overrides: Partial<MockEnv>) {
  envHolder.current = { ...envHolder.current, ...overrides };
}

describe("getAtprotoClientMode", () => {
  it("is confidential for an https non-loopback base URL", () => {
    setEnv({ PUBLIC_BASE_URL: "https://serial.tube", NODE_ENV: "production" });
    expect(getAtprotoClientMode()).toBe("confidential");
  });

  it("is loopback for plain-http loopback base URLs", () => {
    for (const base of [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://[::1]:3000",
    ]) {
      setEnv({ PUBLIC_BASE_URL: base, NODE_ENV: "development" });
      expect(getAtprotoClientMode()).toBe("loopback");
    }
  });

  it("selects loopback regardless of NODE_ENV — a loopback base URL is machine-local", () => {
    // The e2e production-preview servers run production builds on a
    // localhost base URL and must keep the loopback client.
    setEnv({
      PUBLIC_BASE_URL: "http://localhost:3000",
      NODE_ENV: "production",
    });
    expect(getAtprotoClientMode()).toBe("loopback");
  });

  it("is unavailable for http non-loopback, https loopback, and malformed base URLs", () => {
    const cases: Array<[MockEnv["PUBLIC_BASE_URL"], MockEnv["NODE_ENV"]]> = [
      // The SDK rejects non-loopback http metadata even in development.
      ["http://serial.internal:3000", "development"],
      // The SDK forbids https on loopback hosts outright.
      ["https://localhost:3000", "development"],
      ["not a url", "development"],
    ];
    for (const [base, nodeEnv] of cases) {
      setEnv({ PUBLIC_BASE_URL: base, NODE_ENV: nodeEnv });
      expect(getAtprotoClientMode()).toBe("unavailable");
    }
  });
});

describe("getAtprotoClientMetadata in loopback mode", () => {
  it("builds the RFC 8252 loopback public client with 127.0.0.1 redirect URIs", () => {
    setEnv({
      PUBLIC_BASE_URL: "http://localhost:3000",
      NODE_ENV: "development",
    });
    const metadata = getAtprotoClientMetadata();

    expect(metadata.client_id?.startsWith("http://localhost?")).toBe(true);
    expect(metadata.token_endpoint_auth_method).toBe("none");
    // Order matters: the SDK defaults to the first entry, the sign-in
    // callback; the mapped host keeps "localhost" out of the redirect URIs.
    expect(metadata.redirect_uris).toEqual([
      "http://127.0.0.1:3000/api/auth/atproto/callback",
      "http://127.0.0.1:3000/api/auth/atproto/link-callback",
      "http://127.0.0.1:3000/api/auth/atproto/upgrade-callback",
    ]);
    // The metadata bounds every grant the client may request, so it
    // carries the social set and the private space beside identity.
    expect(metadata.scope).toBe(
      `atproto include:site.standard.authSocial ${ATPROTO_SPACE_SCOPE}`,
    );
    expect(metadata.jwks_uri).toBeUndefined();
  });

  it("keeps the confidential shape on https base URLs", () => {
    setEnv({ PUBLIC_BASE_URL: "https://serial.tube", NODE_ENV: "production" });
    const metadata = getAtprotoClientMetadata();

    expect(metadata.client_id).toBe(
      "https://serial.tube/api/auth/atproto/client-metadata.json",
    );
    expect(metadata.token_endpoint_auth_method).toBe("private_key_jwt");
    expect(metadata.redirect_uris).toEqual([
      "https://serial.tube/api/auth/atproto/callback",
      "https://serial.tube/api/auth/atproto/link-callback",
      "https://serial.tube/api/auth/atproto/upgrade-callback",
    ]);
  });
});

describe("isAtprotoConfigured soft-disable", () => {
  const keys = {
    ATPROTO_CLIENT_PRIVATE_KEYS: "[]",
    ATPROTO_STORE_ENCRYPTION_KEY: "x",
  };

  it("is false without the key pair regardless of base URL", () => {
    setEnv({
      PUBLIC_BASE_URL: "https://serial.tube",
      NODE_ENV: "production",
      ATPROTO_CLIENT_PRIVATE_KEYS: undefined,
      ATPROTO_STORE_ENCRYPTION_KEY: undefined,
    });
    expect(isAtprotoConfigured()).toBe(false);
  });

  it("is false when keys are set but no client mode is viable", () => {
    setEnv({
      ...keys,
      PUBLIC_BASE_URL: "http://serial.internal:3000",
      NODE_ENV: "production",
    });
    expect(isAtprotoConfigured()).toBe(false);
  });

  it("is true with keys and a viable mode, confidential or loopback", () => {
    setEnv({
      ...keys,
      PUBLIC_BASE_URL: "https://serial.tube",
      NODE_ENV: "production",
    });
    expect(isAtprotoConfigured()).toBe(true);

    setEnv({
      ...keys,
      PUBLIC_BASE_URL: "http://localhost:3000",
      NODE_ENV: "development",
    });
    expect(isAtprotoConfigured()).toBe(true);
  });
});

describe("assertAllowedAtprotoScope", () => {
  it("accepts the identity scope", () => {
    expect(() => assertAllowedAtprotoScope("atproto")).not.toThrow();
  });

  it("accepts the social permission set beside identity", () => {
    expect(() =>
      assertAllowedAtprotoScope("atproto include:site.standard.authSocial"),
    ).not.toThrow();
  });

  it("rejects an empty scope", () => {
    expect(() => assertAllowedAtprotoScope("   ")).toThrow(/scope is required/);
  });

  it("rejects any token outside the allowlist, even beside an allowed one", () => {
    expect(() => assertAllowedAtprotoScope("repo:*")).toThrow(/Disallowed/);
    expect(() => assertAllowedAtprotoScope("atproto repo:*")).toThrow(
      /Disallowed/,
    );
  });
});

describe("stored scope helpers", () => {
  it("recognizes expanded subscription permissions and retains them on reconnect", () => {
    const scope =
      "repo?collection=site.standard.graph.recommend&collection=site.standard.graph.subscription atproto";
    expect(hasAtprotoWriteScope(scope)).toBe(true);
    expect(retainAllowedAtprotoScope(scope)).toBe(
      "atproto include:site.standard.authSocial",
    );
  });

  it("detects write scope only when the social set was granted", () => {
    expect(hasAtprotoWriteScope("atproto")).toBe(false);
    expect(hasAtprotoWriteScope(null)).toBe(false);
    expect(
      hasAtprotoWriteScope("atproto include:site.standard.authSocial"),
    ).toBe(true);
  });

  it.each([
    "repo:site.standard.graph.subscription",
    "repo?collection=site.standard.graph.subscription&action=create&action=update&action=delete",
    "repo?collection=site.standard.graph.subscription&action=create repo?collection=site.standard.graph.subscription&action=update repo?collection=site.standard.graph.subscription&action=delete",
    "repo:*",
  ])("recognizes complete subscription-write capabilities in %s", (grant) => {
    expect(hasAtprotoWriteScope(`atproto ${grant}`)).toBe(true);
  });

  it.each([
    "repo?collection=site.standard.graph.recommend",
    "repo?collection=site.standard.graph.subscription&action=create",
    "repo?collection=site.standard.graph.subscription&action=create&action=delete",
    "repo?collection=site.standard.graph.subscription&action=read",
    "repo?collection=site.standard.graph.subscription&unknown=true",
    "repo?collection=site.standard.graph.*",
    "repo:%ZZ",
    "repo:site.standard.graph.subscription?collection=site.standard.graph.recommend",
  ])("rejects unrelated, incomplete, or malformed grants: %s", (grant) => {
    expect(hasAtprotoWriteScope(`atproto ${grant}`)).toBe(false);
    expect(retainAllowedAtprotoScope(`atproto ${grant}`)).toBe("atproto");
  });

  it("re-requests only the allowed tokens of a previous grant on reconnect", () => {
    expect(retainAllowedAtprotoScope(null)).toBe("atproto");
    expect(retainAllowedAtprotoScope("atproto")).toBe("atproto");
    expect(
      retainAllowedAtprotoScope("atproto include:site.standard.authSocial"),
    ).toBe("atproto include:site.standard.authSocial");
    // A token this instance never allowlisted is never forwarded, even if
    // an older grant carried it.
    expect(retainAllowedAtprotoScope("atproto unknown:scope")).toBe("atproto");
  });

  it("names the collection so the private space grant needs no published declaration", () => {
    expect(ATPROTO_SPACE_SCOPE).toBe(
      "space:computer.serial.library?collection=site.standard.graph.subscription&manage=create",
    );
    expect(() =>
      assertAllowedAtprotoScope(`atproto ${ATPROTO_SPACE_SCOPE}`),
    ).not.toThrow();
  });

  it.each([
    ATPROTO_SPACE_SCOPE,
    // A provider may reorder the parameters or spell out defaults.
    "space:computer.serial.library?manage=create&collection=site.standard.graph.subscription&authority=self",
    "space:computer.serial.library",
    "space:*?collection=site.standard.graph.subscription",
    "space:computer.serial.library?collection=*",
  ])("recognizes a grant that reaches the private space: %s", (grant) => {
    expect(hasAtprotoSpaceScope(`atproto ${grant}`)).toBe(true);
  });

  it.each([
    "atproto",
    "atproto include:site.standard.authSocial",
    "atproto repo:*",
    "atproto space:com.example.forum",
    "atproto space:computer.serial.library?collection=com.example.post",
  ])("finds no private space in %s", (scope) => {
    expect(hasAtprotoSpaceScope(scope)).toBe(false);
    expect(hasAtprotoSpaceScope(null)).toBe(false);
  });

  it("asks a storage location's own permission before writing there", () => {
    const social = "atproto include:site.standard.authSocial";
    expect(hasAtprotoStorageScope(social, "public")).toBe(true);
    expect(hasAtprotoStorageScope(social, "private")).toBe(false);
    expect(
      hasAtprotoStorageScope(`atproto ${ATPROTO_SPACE_SCOPE}`, "private"),
    ).toBe(true);
    expect(
      hasAtprotoStorageScope(`atproto ${ATPROTO_SPACE_SCOPE}`, "public"),
    ).toBe(false);
  });

  it("adds what a consent needs without dropping what the grant held", () => {
    const social = "atproto include:site.standard.authSocial";
    expect(atprotoScopeWith("atproto", { space: true })).toBe(
      `atproto ${ATPROTO_SPACE_SCOPE}`,
    );
    expect(atprotoScopeWith(social, { space: true })).toBe(
      `${social} ${ATPROTO_SPACE_SCOPE}`,
    );
    expect(
      atprotoScopeForStorage(`atproto ${ATPROTO_SPACE_SCOPE}`, "public"),
    ).toBe(`${social} ${ATPROTO_SPACE_SCOPE}`);
    expect(atprotoScopeForStorage("atproto", "private")).toBe(
      `atproto ${ATPROTO_SPACE_SCOPE}`,
    );
    // A reconnect keeps the private space, or sync would stay cut off from it.
    expect(retainAllowedAtprotoScope(`${social} ${ATPROTO_SPACE_SCOPE}`)).toBe(
      `${social} ${ATPROTO_SPACE_SCOPE}`,
    );
  });
});
