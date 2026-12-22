import { APIError } from "better-auth/api";
import type { GenericOAuthConfig } from "better-auth/plugins";
import { env } from "~/env";

/**
 * Generic OAuth runs on Better Auth's shared social endpoints. The settings
 * here keep an instance compatible with what its identity provider already
 * has registered and with the account rows its users already have.
 */

const AUTH_MOUNT = "/api/auth";

/** Where Better Auth serves OAuth callbacks. */
const CALLBACK_PATH = `${AUTH_MOUNT}/callback/`;

/**
 * The callback path Serial has always had operators register with their
 * identity provider. Requests to it are served by CALLBACK_PATH.
 */
const REGISTERED_CALLBACK_PATH = `${AUTH_MOUNT}/oauth2/callback/`;

function getRegisteredCallbackUrl(providerId: string): string {
  const baseUrl = env.PUBLIC_BASE_URL.replace(/\/$/, "");
  return `${baseUrl}${REGISTERED_CALLBACK_PATH}${providerId}`;
}

/** Point a request for the registered callback path at the served one. */
export function resolveOAuthCallbackRequest(request: Request): Request {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(REGISTERED_CALLBACK_PATH)) return request;
  url.pathname = url.pathname.replace(REGISTERED_CALLBACK_PATH, CALLBACK_PATH);
  return new Request(url, request);
}

/**
 * The provider-side id stored in `account.accountId`: `id`, or `sub` for
 * providers that send no `id`. Existing rows are keyed on this order, so
 * changing it would sign linked users into new accounts.
 */
const getAccountSubject: NonNullable<GenericOAuthConfig["accountSubject"]> = ({
  profile,
}) => {
  const { id, sub } = profile as { id?: string | number; sub?: string };
  const hasId = id !== undefined && id !== null && id !== "";
  return hasId ? id : (sub ?? "");
};

export function getGenericOAuthConfig(): GenericOAuthConfig {
  const providerId = env.OAUTH_PROVIDER_ID!;
  return {
    providerId,
    clientId: env.OAUTH_CLIENT_ID!,
    clientSecret: env.OAUTH_CLIENT_SECRET!,
    discoveryUrl: env.OAUTH_DISCOVERY_URL,
    authorizationUrl: env.OAUTH_AUTHORIZATION_URL,
    tokenUrl: env.OAUTH_TOKEN_URL,
    userInfoUrl: env.OAUTH_USER_INFO_URL,
    scopes: env.OAUTH_SCOPES?.split(" ") ?? undefined,
    // Opt-in, because some providers reject PKCE from confidential clients.
    pkce: env.OAUTH_PKCE ?? false,
    redirectURI: env.OAUTH_REDIRECT_URI || getRegisteredCallbackUrl(providerId),
    accountSubject: getAccountSubject,
    // Signing out of Serial should not end the user's session everywhere else.
    disableProviderLogout: true,
  };
}

/** Endpoints that accept an ID token in place of the redirect round trip. */
const ID_TOKEN_PATHS = new Set(["/sign-in/social", "/link-social"]);

/**
 * Serial only trusts an ID token it fetched from the provider itself. One
 * submitted by the caller skips the state and nonce that tie a sign-in to
 * the browser that started it.
 */
export function assertNoSubmittedIdToken(path: string, body: unknown): void {
  if (!ID_TOKEN_PATHS.has(path)) return;
  if (typeof body !== "object" || body === null || !("idToken" in body)) return;
  throw new APIError("BAD_REQUEST", {
    message: "ID token sign in is not supported",
  });
}
