import { createServer } from "node:http";
import { generateKeyPairSync, sign } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  applyMigrations,
  createLocalBenchmarkTarget,
  openBenchmarkDatabase,
} from "../../../scripts/performance/database";
import type { AddressInfo } from "node:net";
import {
  account,
  appConfig,
  session as sessionTable,
  user,
} from "~/server/db/schema";

/**
 * Drives the real auth route against a local identity provider. Generic
 * OAuth runs on Better Auth's own endpoints, so the paths, account ids, and
 * authorization parameters it uses can change underneath Serial. These
 * tests pin what an instance and its registered provider rely on.
 */

const BASE_URL = "http://localhost:3000";
const AUTH_URL = `${BASE_URL}/api/auth`;
const PROVIDER_ID = "oidc";
const CLIENT_ID = "client";
const CALLBACK_URL = `${AUTH_URL}/callback/${PROVIDER_ID}`;
const REGISTERED_CALLBACK_URL = `${AUTH_URL}/oauth2/callback/${PROVIDER_ID}`;
const LONG_AGO = new Date("2026-01-01T00:00:00.000Z");

const signingKey = generateKeyPairSync("rsa", { modulusLength: 2048 });

let issuer: string;
let userInfo: Record<string, unknown>;
let idTokenClaims: Record<string, unknown> | undefined;
let tokenRequests: URLSearchParams[];

function signIdToken(claims: Record<string, unknown>) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = [
    encode({ alg: "RS256", kid: "test" }),
    encode({
      iss: issuer,
      aud: CLIENT_ID,
      iat: now,
      exp: now + 300,
      ...claims,
    }),
  ].join(".");
  const signature = sign("sha256", Buffer.from(body), signingKey.privateKey);
  return `${body}.${signature.toString("base64url")}`;
}

const identityProvider = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => {
    const respond = (body: object) => {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(body));
    };
    switch (request.url) {
      case "/discovery":
        return respond({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          userinfo_endpoint: `${issuer}/userinfo`,
          end_session_endpoint: `${issuer}/logout`,
          jwks_uri: `${issuer}/jwks`,
          id_token_signing_alg_values_supported: ["RS256"],
        });
      case "/jwks":
        return respond({
          keys: [
            {
              ...signingKey.publicKey.export({ format: "jwk" }),
              kid: "test",
              alg: "RS256",
              use: "sig",
            },
          ],
        });
      case "/token":
        tokenRequests.push(
          new URLSearchParams(Buffer.concat(chunks).toString()),
        );
        return respond({
          access_token: "access-token",
          token_type: "bearer",
          ...(idTokenClaims ? { id_token: signIdToken(idTokenClaims) } : {}),
        });
      default:
        return respond(userInfo);
    }
  });
});

beforeAll(async () => {
  await new Promise<void>((resolve) =>
    identityProvider.listen(0, "127.0.0.1", resolve),
  );
  const { port } = identityProvider.address() as AddressInfo;
  issuer = `http://127.0.0.1:${port}`;
});

afterAll(() => {
  identityProvider.close();
});

let database: ReturnType<typeof openBenchmarkDatabase>;
let target: ReturnType<typeof createLocalBenchmarkTarget>;

beforeEach(async () => {
  target = createLocalBenchmarkTarget();
  database = openBenchmarkDatabase({ url: target.url });
  await applyMigrations(database.baseClient);

  userInfo = { sub: "subject", name: "Person", email: "person@example.com" };
  idTokenClaims = undefined;
  tokenRequests = [];

  vi.resetModules();
  vi.stubEnv("DATABASE_URL", target.url);
  vi.stubEnv("PUBLIC_BASE_URL", BASE_URL);
  vi.stubEnv("BETTER_AUTH_SECRET", "test-generic-oauth-secret");
  vi.stubEnv("SKIP_ENV_VALIDATION", "false");
  vi.stubEnv("OAUTH_PROVIDER_ID", PROVIDER_ID);
  vi.stubEnv("OAUTH_CLIENT_ID", CLIENT_ID);
  vi.stubEnv("OAUTH_CLIENT_SECRET", "client-secret");

  // Policy leaves an instance without users open for its first sign-up.
  await database.database.insert(user).values({
    id: "existing",
    name: "Existing",
    email: "existing@example.com",
    emailVerified: true,
    createdAt: LONG_AGO,
    updatedAt: LONG_AGO,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  database.close();
  target.cleanup();
});

function useManualUrls() {
  vi.stubEnv("OAUTH_AUTHORIZATION_URL", `${issuer}/authorize`);
  vi.stubEnv("OAUTH_TOKEN_URL", `${issuer}/token`);
  vi.stubEnv("OAUTH_USER_INFO_URL", `${issuer}/userinfo`);
}

function useDiscovery() {
  vi.stubEnv("OAUTH_DISCOVERY_URL", `${issuer}/discovery`);
}

async function setProviders(
  key: "enabled-signin-providers" | "enabled-signup-providers",
  providers: string[],
) {
  const value = JSON.stringify(providers);
  await database.database
    .insert(appConfig)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appConfig.key, set: { value } });
}

async function openPublicSignup() {
  await setProviders("enabled-signup-providers", ["email", "oauth"]);
  await database.database.insert(appConfig).values({
    key: "public-signup-enabled",
    value: "true",
    updatedAt: new Date(),
  });
}

async function seedLinkedAccount(accountId: string) {
  await database.database.insert(account).values({
    id: "existing-oauth",
    accountId,
    providerId: PROVIDER_ID,
    userId: "existing",
    createdAt: LONG_AGO,
    updatedAt: LONG_AGO,
  });
}

async function requestAuth(request: Request): Promise<Response> {
  const { Route } = await import("~/app/api/auth.$");
  const handlers = Route.options.server?.handlers as unknown as Record<
    string,
    (context: { request: Request }) => Promise<Response>
  >;
  return handlers[request.method]!({ request });
}

function signIn(body: Record<string, unknown> = {}) {
  return requestAuth(
    new Request(`${AUTH_URL}/sign-in/social`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE_URL },
      body: JSON.stringify({
        provider: PROVIDER_ID,
        callbackURL: "/",
        ...body,
      }),
    }),
  );
}

const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0]!)
    .join("; ");

async function startSignIn() {
  const response = await signIn();
  expect(response.status).toBe(200);
  const { url } = (await response.json()) as { url: string };
  return { authorizationUrl: new URL(url), cookie: cookiesOf(response) };
}

/** Return from the provider to the given URL, as the browser would. */
async function returnTo(
  callbackUrl: string,
  { authorizationUrl, cookie }: Awaited<ReturnType<typeof startSignIn>>,
) {
  const nonce = authorizationUrl.searchParams.get("nonce");
  if (idTokenClaims && nonce) idTokenClaims = { ...idTokenClaims, nonce };

  const url = new URL(callbackUrl);
  url.searchParams.set("code", "code");
  url.searchParams.set("state", authorizationUrl.searchParams.get("state")!);
  return requestAuth(new Request(url, { headers: { cookie } }));
}

async function completeSignIn() {
  const started = await startSignIn();
  return returnTo(
    started.authorizationUrl.searchParams.get("redirect_uri")!,
    started,
  );
}

async function signedInUserIds() {
  const rows = await database.database
    .select({ userId: sessionTable.userId })
    .from(sessionTable)
    .all();
  return rows.map((row) => row.userId);
}

async function userEmails() {
  const rows = await database.database
    .select({ email: user.email })
    .from(user)
    .all();
  return rows.map((row) => row.email);
}

describe("instance policy", () => {
  beforeEach(async () => {
    useDiscovery();
    await setProviders("enabled-signin-providers", ["email", "oauth"]);
  });

  it("refuses to start or complete a sign-in while OAuth is disabled", async () => {
    await openPublicSignup();
    const started = await startSignIn();
    await setProviders("enabled-signin-providers", ["email"]);

    expect((await signIn()).status).toBe(400);
    for (const callbackUrl of [CALLBACK_URL, REGISTERED_CALLBACK_URL]) {
      expect((await returnTo(callbackUrl, started)).status).toBe(400);
    }
    expect(await signedInUserIds()).toEqual([]);
    expect(await userEmails()).toEqual(["existing@example.com"]);
  });

  it("rolls back a user the callback created while sign-ups are closed", async () => {
    const response = await completeSignIn();

    const sessionCookies = response.headers
      .getSetCookie()
      .filter((cookie) => cookie.startsWith("better-auth.session_token="));
    expect(sessionCookies.at(-1)).toContain("Max-Age=0");
    expect(await signedInUserIds()).toEqual([]);
    expect(await userEmails()).toEqual(["existing@example.com"]);
  });

  it("refuses ID tokens submitted by the caller", async () => {
    await openPublicSignup();
    const idToken = { token: signIdToken({ ...userInfo }) };

    expect((await signIn({ idToken })).status).toBe(400);
    expect(await signedInUserIds()).toEqual([]);
    expect(await userEmails()).toEqual(["existing@example.com"]);
  });

  it("signs up a new user while sign-ups are open", async () => {
    await openPublicSignup();

    expect((await completeSignIn()).status).toBe(302);
    expect(await signedInUserIds()).toHaveLength(1);
    expect(await userEmails()).toContain("person@example.com");
  });
});

describe("existing linked accounts", () => {
  beforeEach(async () => {
    await setProviders("enabled-signin-providers", ["email", "oauth"]);
  });

  it.each([
    { name: "sub only", profile: { sub: "subject" }, accountId: "subject" },
    { name: "numeric id", profile: { id: 42 }, accountId: "42" },
    {
      name: "id ahead of sub",
      profile: { id: "legacy", sub: "subject" },
      accountId: "legacy",
    },
    {
      name: "sub when id is empty",
      profile: { id: "", sub: "subject" },
      accountId: "subject",
    },
  ])("resolve to the same user: $name", async ({ profile, accountId }) => {
    useManualUrls();
    userInfo = { ...profile, name: "Person", email: "person@example.com" };
    await seedLinkedAccount(accountId);

    const response = await completeSignIn();

    expect(response.headers.get("location")).toBe("/");
    expect(await signedInUserIds()).toEqual(["existing"]);
  });

  it.each([
    {
      name: "ID token with the profile",
      claims: { sub: "subject", email: "person@example.com", name: "Person" },
      profile: {},
      accountId: "subject",
    },
    {
      name: "profile from the userinfo endpoint",
      claims: { sub: "subject" },
      profile: { id: "legacy", sub: "subject" },
      accountId: "legacy",
    },
  ])(
    "resolve to the same user through discovery: $name",
    async ({ claims, profile, accountId }) => {
      useDiscovery();
      idTokenClaims = claims;
      userInfo = { ...profile, name: "Person", email: "person@example.com" };
      await seedLinkedAccount(accountId);

      const response = await completeSignIn();

      expect(response.headers.get("location")).toBe("/");
      expect(await signedInUserIds()).toEqual(["existing"]);
      const accounts = await database.database
        .select({ accountId: account.accountId })
        .from(account)
        .where(eq(account.userId, "existing"))
        .all();
      expect(accounts).toEqual([{ accountId }]);
    },
  );
});

describe("signing out", () => {
  it("stays in Serial instead of ending the provider's session", async () => {
    useDiscovery();
    await setProviders("enabled-signin-providers", ["email", "oauth"]);
    await seedLinkedAccount("subject");
    const signedIn = await completeSignIn();

    const response = await requestAuth(
      new Request(`${AUTH_URL}/sign-out`, {
        method: "POST",
        headers: { cookie: cookiesOf(signedIn), origin: BASE_URL },
      }),
    );

    expect(await response.json()).toEqual({ success: true });
    expect(await signedInUserIds()).toEqual([]);
  });
});

describe("provider registration", () => {
  beforeEach(async () => {
    useManualUrls();
    await setProviders("enabled-signin-providers", ["email", "oauth"]);
    await seedLinkedAccount("subject");
  });

  it("keeps using the callback URL providers have registered", async () => {
    const started = await startSignIn();
    expect(started.authorizationUrl.searchParams.get("redirect_uri")).toBe(
      REGISTERED_CALLBACK_URL,
    );

    await returnTo(REGISTERED_CALLBACK_URL, started);

    expect(tokenRequests[0]!.get("redirect_uri")).toBe(REGISTERED_CALLBACK_URL);
    expect(await signedInUserIds()).toEqual(["existing"]);
  });

  it("uses OAUTH_REDIRECT_URI when set", async () => {
    vi.stubEnv("OAUTH_REDIRECT_URI", CALLBACK_URL);
    const started = await startSignIn();
    expect(started.authorizationUrl.searchParams.get("redirect_uri")).toBe(
      CALLBACK_URL,
    );

    await returnTo(CALLBACK_URL, started);

    expect(tokenRequests[0]!.get("redirect_uri")).toBe(CALLBACK_URL);
    expect(await signedInUserIds()).toEqual(["existing"]);
  });

  it("sends a PKCE challenge only when OAUTH_PKCE is on", async () => {
    const byDefault = await startSignIn();
    expect(byDefault.authorizationUrl.searchParams.has("code_challenge")).toBe(
      false,
    );

    vi.resetModules();
    vi.stubEnv("OAUTH_PKCE", "true");
    const enabled = await startSignIn();
    expect(enabled.authorizationUrl.searchParams.has("code_challenge")).toBe(
      true,
    );
  });
});
