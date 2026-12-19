import { z } from "zod";
import {
  APIError,
  createAuthEndpoint,
  getSessionFromCtx,
} from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { handleOAuthUserInfo } from "better-auth/oauth2";
import {
  ATPROTO_PROVIDER_ID,
  ATPROTO_ROUTE_PREFIX,
  ATPROTO_ROUTES,
  getAtprotoLinkRedirectUri,
  getAtprotoUpgradeRedirectUri,
  placeholderEmailForDid,
  validateAtprotoConfigAtStartup,
} from "./config";
import { getAtprotoClient } from "./client";
import { isConsentDenied, isStorageConsent } from "./consent";
import { didSchema, identifierSchema } from "./schemas";
import {
  AtprotoLinkError,
  atprotoSignInScope,
  AtprotoUpgradeError,
  bindAtprotoConnection,
  completeAtprotoLink,
  completeAtprotoUpgrade,
  finishAtprotoAuth,
  resolveAndStoreAtprotoHandle,
  resolveAtprotoDid,
  revokeAtprotoConnectionIfUnbound,
  startAtprotoAuth,
} from "./service";
import { searchAtprotoActorsTypeahead } from "./typeahead";
import type { BetterAuthPlugin } from "better-auth";
import type {
  AtprotoConsentResult,
  AtprotoLinkResult,
} from "~/lib/auth/atproto";
import { wakePublicationSyncJobs } from "~/server/publication-sync/jobs";
import { wakeFeedOriginChecks } from "~/server/origin-checks/worker";
import { db } from "~/server/db";
import { enforceResolvedSignupPolicy } from "~/server/auth/policy";
import {
  ATPROTO_CONSENT_RESULT_PARAM,
  ATPROTO_LINK_RESULT_PARAM,
  ATPROTO_STORAGE_RESULT_PARAM,
} from "~/lib/auth/atproto";
import { extensionConnectCallbackSchema } from "~/lib/extension-auth";
import { logError } from "~/server/logger";

/**
 * Serial-owned Better Auth plugin for AT Protocol OAuth. Mounted under the
 * existing /api/auth catch-all, so the shared policy hooks in
 * server/auth/index.tsx fire for these paths like any other provider:
 * /atproto/authorize is gated as an atproto sign-in attempt, and
 * /atproto/callback is a sign-up-capable completion whose disallowed
 * auto-signups the post-auth policy rolls back.
 *
 * Only protocol machinery lives here. Account outcome is delegated to
 * Better Auth's own OAuth account handling (DID as the immutable account
 * id, deterministic .invalid placeholder email, no token values) and the
 * shared policy service; credential material only ever touches the
 * encrypted stores.
 */

// `method` reopens the Atmosphere subscreen when atproto is a secondary
// method on the page; the client ignores it when atproto renders inline.
const SIGN_IN_ERROR_REDIRECT = "/auth/sign-in?error=atproto&method=atproto";
const SIGN_IN_SUCCESS_REDIRECT = "/";
const AUTHORIZE_FAILED_MESSAGE =
  "Could not start Atmosphere sign in for that handle. Check the handle and try again.";

/**
 * Link flows return into the signed-in app rather than the auth pages; the
 * app shell reads the result param, toasts it, and reopens the connections
 * dialog.
 */
const linkResultRedirect = (result: AtprotoLinkResult) =>
  `/?${ATPROTO_LINK_RESULT_PARAM}=${result}`;

/**
 * Same convention for a Consent upgrade, on its own param. A change of
 * storage location returns on a third, so the app can tell the two apart.
 */
const consentResultRedirect = (
  result: AtprotoConsentResult,
  storageChange = false,
) =>
  `/?${storageChange ? ATPROTO_STORAGE_RESULT_PARAM : ATPROTO_CONSENT_RESULT_PARAM}=${result}`;

export const atprotoPlugin = () => {
  // Fail closed at startup on malformed config: the store key throws
  // synchronously into the auth module's import; a bad keyset exits the
  // process once its async import settles.
  validateAtprotoConfigAtStartup((err) => {
    logError("[atproto] invalid ATPROTO_CLIENT_PRIVATE_KEYS:", err);
    process.exit(1);
  });

  return {
    id: "atproto",
    endpoints: {
      atprotoClientMetadata: createAuthEndpoint(
        ATPROTO_ROUTES.clientMetadata,
        { method: "GET" },
        async (ctx) => {
          const client = await getAtprotoClient();
          return ctx.json(client.clientMetadata);
        },
      ),

      atprotoJwks: createAuthEndpoint(
        ATPROTO_ROUTES.jwks,
        { method: "GET" },
        async (ctx) => {
          const client = await getAtprotoClient();
          return ctx.json(client.jwks);
        },
      ),

      /**
       * Start the login round trip. `identifier` is what the user typed (a
       * handle or DID); `did` is an optional pre-resolved DID from the
       * typeahead, trusted only as a resolution shortcut — the SDK still
       * verifies the full identity chain before any session exists.
       */
      atprotoAuthorize: createAuthEndpoint(
        ATPROTO_ROUTES.authorize,
        {
          method: "POST",
          body: z.object({
            identifier: identifierSchema,
            did: didSchema.optional(),
            // Only the extension connect page is a valid destination, the
            // same surface the sign-in page enforces for every method.
            callbackURL: extensionConnectCallbackSchema.optional(),
          }),
        },
        async (ctx) => {
          let did: string;
          try {
            did = await resolveAtprotoDid(ctx.body.did ?? ctx.body.identifier);
          } catch (err) {
            logError("[atproto] authorize failed:", err);
            throw new APIError("BAD_REQUEST", {
              message: AUTHORIZE_FAILED_MESSAGE,
            });
          }

          // Pre-flight the sign-up gate before any redirect is issued: an
          // unknown DID while atproto sign-up is unavailable gets immediate
          // feedback on the auth page instead of create-then-roll-back at
          // the callback. Sign-in only — the link flow starts through the
          // oRPC link procedure, not this endpoint.
          //
          // Accepted trade-off: while sign-ups are unavailable, the
          // distinct rejection lets a caller probe whether a DID has an
          // account here (bounded by this path's rate limit). That
          // membership oracle is inherent to giving real users immediate
          // feedback and is the user-approved behavior — not a bug.
          await enforceResolvedSignupPolicy({
            provider: "atproto",
            providerId: ATPROTO_PROVIDER_ID,
            accountId: did,
          });

          try {
            // The typed identifier (not the resolved DID) stays the
            // authorize input: the SDK forwards it as the login_hint, and
            // a handle reads better than a DID on the authorization
            // server's sign-in form. Resolution is cached, so this costs
            // no extra outbound call.
            const url = await startAtprotoAuth({
              identifier: ctx.body.did ?? ctx.body.identifier,
              scope: await atprotoSignInScope(did),
              returnTo: ctx.body.callbackURL,
            });
            return ctx.json({ url: url.toString() });
          } catch (err) {
            logError("[atproto] authorize failed:", err);
            throw new APIError("BAD_REQUEST", {
              message: AUTHORIZE_FAILED_MESSAGE,
            });
          }
        },
      ),

      /**
       * Proxy for the auth-page handle typeahead: only the search term goes
       * upstream, and any upstream failure degrades to an empty suggestion
       * list — plain typed entry always stays available.
       */
      atprotoTypeahead: createAuthEndpoint(
        ATPROTO_ROUTES.typeahead,
        {
          method: "GET",
          query: z.object({ q: z.string().trim().min(1).max(100) }),
        },
        async (ctx) => {
          const actors = await searchAtprotoActorsTypeahead(ctx.query.q);
          return ctx.json({ actors });
        },
      ),

      atprotoCallback: createAuthEndpoint(
        ATPROTO_ROUTES.callback,
        { method: "GET" },
        async (ctx) => {
          const url = new URL(ctx.request?.url ?? "http://invalid");
          let result;
          try {
            result = await finishAtprotoAuth(url.searchParams);
          } catch (err) {
            // Covers user-denied consent, expired/replayed state, code
            // exchange failures, and DID → PDS → issuer chain mismatches
            // (the SDK verifies the chain before returning a session).
            logError("[atproto] callback failed:", err);
            throw ctx.redirect(SIGN_IN_ERROR_REDIRECT);
          }

          // A link or upgrade flow's code can only be exchanged against its
          // own redirect URI, so this should be unreachable — but an add-on
          // flow must never complete as a sign-in (it would issue a session
          // for the DID it was started for), and that invariant belongs to
          // us, not the authorization server.
          if (
            result.linkUserId ||
            result.upgradeUserId ||
            result.pendingSyncPreferences ||
            result.pendingStorageChange ||
            result.pendingSyncSettingsVersion !== null
          ) {
            logError("[atproto] add-on state arrived on the sign-in callback");
            throw ctx.redirect(SIGN_IN_ERROR_REDIRECT);
          }

          const { did, handle } = result;
          const destination = result.returnTo ?? SIGN_IN_SUCCESS_REDIRECT;
          const outcome = await handleOAuthUserInfo(ctx, {
            userInfo: {
              id: did,
              email: placeholderEmailForDid(did),
              name: handle ?? did,
              emailVerified: false,
              image: undefined,
            },
            account: {
              providerId: ATPROTO_PROVIDER_ID,
              accountId: did,
              scope: result.grantedScope,
            },
            callbackURL: destination,
            // Serial's providerId namespace is developer-controlled, but
            // atproto identities must never inherit linking trust from a
            // name match against generic trusted providers.
            trustProviderByName: false,
          });

          if (outcome.error || !outcome.data) {
            logError("[atproto] account resolution failed:", outcome.error);
            throw ctx.redirect(SIGN_IN_ERROR_REDIRECT);
          }

          // Any throw past this point must stay an auth-level redirect: a
          // raw error would abort the request before the after-hook runs,
          // leaving the just-created user without post-auth policy (and
          // without rollback).
          const { session, user } = outcome.data;
          try {
            await bindAtprotoConnection(did, user.id);
            await setSessionCookie(ctx, { session, user });
          } catch (err) {
            logError("[atproto] failed to finalize sign-in:", err);
            throw ctx.redirect(SIGN_IN_ERROR_REDIRECT);
          }
          throw ctx.redirect(destination);
        },
      ),

      /**
       * Complete a link flow: attach the verified DID to the signed-in
       * user as an add-on connection. Deliberately not classified by the
       * policy hooks in server/auth/index.tsx — no user is created and no
       * session is issued here, so sign-in gating and auto-signup rollback
       * do not apply; the oRPC link procedure already required a session
       * to start the flow.
       */
      atprotoLinkCallback: createAuthEndpoint(
        ATPROTO_ROUTES.linkCallback,
        { method: "GET" },
        async (ctx) => {
          const session = await getSessionFromCtx(ctx);
          if (!session) {
            throw ctx.redirect(linkResultRedirect("error"));
          }

          const url = new URL(ctx.request?.url ?? "http://invalid");
          let result;
          try {
            result = await finishAtprotoAuth(url.searchParams, {
              redirectUri: getAtprotoLinkRedirectUri(),
              // Bind first, resolve the handle after: display data must not
              // hold up the redirect or the connected state.
              deferHandleResolution: true,
            });
          } catch (err) {
            logError("[atproto] link callback failed:", err);
            throw ctx.redirect(linkResultRedirect("error"));
          }

          try {
            await completeAtprotoLink({
              did: result.did,
              grantedScope: result.grantedScope,
              sessionUserId: session.user.id,
              linkUserId: result.linkUserId,
              createAccountRow: (data) =>
                ctx.context.internalAdapter.createAccount(data),
            });
          } catch (err) {
            logError("[atproto] link failed:", err);
            // The code exchange already stored a live session for the DID.
            // When the failure leaves the connection unbound, revoke it
            // rather than leak an orphaned grant at the PDS; a row bound
            // to its owner is left alone (see the helper's rationale).
            await revokeAtprotoConnectionIfUnbound(result.did).catch(
              (revokeErr) =>
                logError(
                  "[atproto] failed to revoke after link failure:",
                  revokeErr,
                ),
            );
            const linkResult: AtprotoLinkResult =
              err instanceof AtprotoLinkError && err.code !== "state"
                ? err.code
                : "error";
            throw ctx.redirect(linkResultRedirect(linkResult));
          }

          // Backfill the handle in the background (it reports its own
          // failures); until it lands the connections UI shows the DID.
          void resolveAndStoreAtprotoHandle(result.did);

          throw ctx.redirect(linkResultRedirect("success"));
        },
      ),

      /**
       * Complete a Consent upgrade: the code exchange replaced the stored
       * grant for the connection's own DID (the service pins the subject),
       * and the sync preferences the user pressed Save on ride in the
       * server-stored state. Like the link callback, unclassified by the
       * policy hooks: no user is created and no session is issued.
       */
      atprotoUpgradeCallback: createAuthEndpoint(
        ATPROTO_ROUTES.upgradeCallback,
        { method: "GET" },
        async (ctx) => {
          const session = await getSessionFromCtx(ctx);
          if (!session) {
            throw ctx.redirect(consentResultRedirect("state"));
          }

          const url = new URL(ctx.request?.url ?? "http://invalid");
          let result;
          try {
            result = await finishAtprotoAuth(url.searchParams, {
              redirectUri: getAtprotoUpgradeRedirectUri(),
              // The connection already has its display data; nothing here
              // should wait on handle resolution.
              deferHandleResolution: true,
            });
          } catch (err) {
            const storageChange = isStorageConsent(err);
            if (isConsentDenied(err)) {
              throw ctx.redirect(
                consentResultRedirect("denied", storageChange),
              );
            }
            logError("[atproto] upgrade callback failed:", err);
            throw ctx.redirect(consentResultRedirect("error", storageChange));
          }
          const storageChange = !!result.pendingStorageChange;

          try {
            await completeAtprotoUpgrade({
              did: result.did,
              grantedScope: result.grantedScope,
              sessionUserId: session.user.id,
              upgradeUserId: result.upgradeUserId,
              pendingSyncPreferences: result.pendingSyncPreferences,
              pendingStorageChange: result.pendingStorageChange,
              pendingSyncSettingsVersion: result.pendingSyncSettingsVersion,
            });
          } catch (err) {
            // The code exchange already replaced the stored grant for the
            // connection's own DID (the service pinned the subject), so a
            // failure here leaves the previous settings unchanged. A
            // disconnect during consent may have unbound the row; clean
            // up those credentials while retaining any bound owner's grant.
            logError("[atproto] upgrade failed:", err);
            await revokeAtprotoConnectionIfUnbound(result.did).catch(
              (revokeErr) =>
                logError(
                  "[atproto] failed to revoke after upgrade failure:",
                  revokeErr,
                ),
            );
            const consentResult: AtprotoConsentResult =
              err instanceof AtprotoUpgradeError ? err.code : "error";
            throw ctx.redirect(
              consentResultRedirect(consentResult, storageChange),
            );
          }

          wakePublicationSyncJobs(db);
          wakeFeedOriginChecks(db);
          throw ctx.redirect(consentResultRedirect("success", storageChange));
        },
      ),
    },
    rateLimit: [
      // Buckets are keyed per client IP and path. Authorize stays the
      // tightest bucket because each call fans out to identity resolution.
      {
        pathMatcher: (path: string) => path === ATPROTO_ROUTES.authorize,
        window: 60,
        max: 30,
      },
      {
        pathMatcher: (path: string) =>
          path === ATPROTO_ROUTES.callback ||
          path === ATPROTO_ROUTES.linkCallback,
        window: 60,
        max: 60,
      },
      {
        // Consent upgrades get their own budget so a burst of sign-in
        // callbacks cannot consume the returns of legitimate consent round
        // trips. Every bucket here keys on a client address Better Auth
        // only resolves from a forwarded header: until the deployment
        // names its proxies, a single-value header is taken at face value
        // and a multi-hop one resolves to nothing at all. Treat these as
        // budgets per path, not per caller — the same caveat the sign-in
        // and link callbacks above have always carried.
        pathMatcher: (path: string) => path === ATPROTO_ROUTES.upgradeCallback,
        window: 60,
        max: 30,
      },
      {
        // Debounced keystrokes fire roughly once per typing pause, so a
        // legitimate correction-heavy session needs real headroom; still
        // bounded so the proxy can't be driven as a free search relay.
        pathMatcher: (path: string) => path === ATPROTO_ROUTES.typeahead,
        window: 60,
        max: 180,
      },
      {
        // Metadata documents are fetched by authorization servers and
        // PDSes, not browsers.
        pathMatcher: (path: string) => path.startsWith(ATPROTO_ROUTE_PREFIX),
        window: 60,
        max: 120,
      },
    ],
  } satisfies BetterAuthPlugin;
};
