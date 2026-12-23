import { ORPCError } from "@orpc/server";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { DatabaseAtprotoConnection } from "~/server/db/schema";
import type { AtprotoStorageChange } from "~/lib/auth/atproto-storage";
import type { ORPCContext } from "~/server/orpc/base";
import {
  getPublicationSyncJob,
  wakePublicationSyncJobs,
} from "~/server/publication-sync/jobs";
import { wakeFeedOriginChecks } from "~/server/origin-checks/worker";
import {
  ATPROTO_PROVIDER_ID,
  getAdminSigninMethods,
  getEnabledAuthProviders,
} from "~/lib/constants";
import {
  atprotoScopeForStorage,
  atprotoScopeWith,
  atprotoStorageGrant,
  hasAtprotoSpaceScope,
  hasAtprotoStorageScope,
  hasAtprotoWriteScope,
} from "~/server/auth/atproto/config";
import {
  atprotoStorageChangeSchema,
  DEFAULT_ATPROTO_STORAGE_LOCATION,
  grantCoversStorageChange,
  storageChangeWritesPublicly,
  storagePause,
  usesPrivateStorage,
} from "~/lib/auth/atproto-storage";
import { didSchema, identifierSchema } from "~/server/auth/atproto/schemas";
import {
  atprotoSyncPreferencesSchema,
  DEFAULT_ATPROTO_SYNC_SETTINGS,
  syncMethodNeedsWriteScope,
  syncPreferencesFromSettings,
} from "~/lib/auth/atproto-sync-settings";
import { getKV } from "~/server/kv";
import {
  isAtprotoConfigured,
  isOAuthConfigured,
} from "~/server/auth/constants";
import { refreshEmailVerificationExempt } from "~/server/auth/email-verification-policy";
import { account, appConfig, atprotoConnections } from "~/server/db/schema";
import { protectedProcedure } from "~/server/orpc/base";
import { logError } from "~/server/logger";
import { env } from "~/env";

/**
 * The ConnectionsDialog surface for the AT Protocol connection: status,
 * link start, unlink, and the Atmosphere subscription sync settings. The
 * OAuth round trips themselves live on the Better Auth plugin
 * (server/auth/atproto/plugin.ts); linking and Consent upgrades start here
 * because they require the caller's session, and their callbacks land on
 * the plugin's dedicated endpoints.
 */

type AtprotoDatabase = ORPCContext["db"];

/**
 * A user's Atmosphere attachment: the connection row (credentials and
 * settings) and the sign-in account row. Either can exist without the
 * other for a while (a bound row whose blob was destroyed, a connection
 * lost mid-unlink), so every surface reads both.
 */
async function findAtprotoAttachment(db: AtprotoDatabase, userId: string) {
  const [connection, accountRow] = await Promise.all([
    db.query.atprotoConnections.findFirst({
      where: eq(atprotoConnections.userId, userId),
    }),
    db
      .select({ accountId: account.accountId, scope: account.scope })
      .from(account)
      .where(
        and(
          eq(account.userId, userId),
          eq(account.providerId, ATPROTO_PROVIDER_ID),
        ),
      )
      .get(),
  ]);
  return { connection, accountRow };
}

/** Whether a connection row holds working credentials. */
function isConnectionActive(
  connection: DatabaseAtprotoConnection | undefined,
): boolean {
  return !!connection && connection.status === "active" && !!connection.session;
}

/**
 * The signed-in user's connection, when it holds working credentials.
 * `before` names what the caller was about to do, for the refusal.
 */
async function requireActiveConnection(
  db: AtprotoDatabase,
  userId: string,
  before: string,
) {
  const connection = await db.query.atprotoConnections.findFirst({
    where: eq(atprotoConnections.userId, userId),
  });
  if (!connection || !isConnectionActive(connection)) {
    throw new ORPCError("PRECONDITION_FAILED", {
      message: `Connect your Atmosphere account before ${before}.`,
    });
  }
  return connection;
}

export const getConnectionStatus = protectedProcedure.handler(
  async ({ context }) => {
    const { connection, accountRow } = await findAtprotoAttachment(
      context.db,
      context.user.id,
    );

    const isConnected = isConnectionActive(connection);
    // The sign-in method (the account row) can outlive its working
    // credentials: a bound row whose blob was destroyed (failed refresh,
    // grant revoked at the PDS, rotated store key) or a connection lost
    // mid-unlink. Either way the row must surface reconnect and disconnect
    // affordances rather than a bare "not connected".
    const needsReconnect = (!!connection || !!accountRow) && !isConnected;
    const scopes = connection?.scopes;
    const storageLocation =
      connection?.storageLocation ?? DEFAULT_ATPROTO_STORAGE_LOCATION;

    return {
      isConnected,
      needsReconnect,
      handle:
        connection?.handle ?? connection?.did ?? accountRow?.accountId ?? null,
      isConfigured: isAtprotoConfigured(),
      /** Whether the stored grant lets a write method save without consent. */
      hasWriteScope:
        isConnected &&
        hasAtprotoStorageScope(connection?.scopes, storageLocation),
      syncPreferences: syncPreferencesFromSettings(
        connection ?? DEFAULT_ATPROTO_SYNC_SETTINGS,
      ),
      storage: {
        location: storageLocation,
        /** The data saved before the last change is still on its way. */
        moving: !!connection?.storageMove,
        /**
         * The side of the storage the grant no longer reaches, so sync or
         * the move waits for the user to grant it again.
         */
        paused:
          isConnected && connection
            ? storagePause(connection, atprotoStorageGrant(scopes))
            : null,
        /** Which permissions the stored grant already holds. */
        hasPublicWriteScope: isConnected && hasAtprotoWriteScope(scopes),
        hasPrivateScope: isConnected && hasAtprotoSpaceScope(scopes),
      },
    };
  },
);

/**
 * Save the Atmosphere subscription sync settings. A write method the
 * stored grant does not cover saves nothing: the caller gets a consent URL
 * instead, the pending preferences ride in the OAuth state, and the
 * plugin's upgrade callback saves them once consent succeeds.
 */
export const saveSyncSettings = protectedProcedure
  .input(atprotoSyncPreferencesSchema)
  .handler(async ({ context, input }) => {
    const connection = await requireActiveConnection(
      context.db,
      context.user.id,
      "changing sync settings",
    );

    const { saveAtprotoSyncSettings, upgradeAtprotoAuth } =
      await import("~/server/auth/atproto/service");

    if (
      syncMethodNeedsWriteScope(input.method) &&
      !hasAtprotoStorageScope(connection.scopes, connection.storageLocation)
    ) {
      // A Consent upgrade starts an authorize round trip like a link, so
      // it shares the link budget.
      await enforceLinkRateLimit(context.user.id);
      try {
        const url = await upgradeAtprotoAuth({
          did: connection.did,
          scope: atprotoScopeForStorage(
            connection.scopes,
            connection.storageLocation,
          ),
          userId: context.user.id,
          pendingSyncPreferences: input,
          syncSettingsVersion: connection.syncSettingsVersion,
        });
        return { saved: false as const, consentUrl: url.toString() };
      } catch (err) {
        logError("[atproto] upgrade authorize failed:", err);
        throw new ORPCError("BAD_REQUEST", {
          message:
            "Could not request Atmosphere permissions. Please try again.",
        });
      }
    }

    const saved = await saveAtprotoSyncSettings({
      userId: context.user.id,
      did: connection.did,
      preferences: input,
    });
    if (!saved) {
      // The connection was unlinked between the read and the write.
      throw new ORPCError("PRECONDITION_FAILED", {
        message:
          "Connect your Atmosphere account before changing sync settings.",
      });
    }
    wakePublicationSyncJobs(context.db);
    wakeFeedOriginChecks(context.db);
    return { saved: true as const, consentUrl: null };
  });

const CHANGING_STORAGE = "changing where its data is kept";

/**
 * What the Data storage pane needs from the PDS and nowhere else: whether it
 * has private spaces at all, and how many subscriptions the current location
 * holds, whichever app wrote them. Read when the pane opens. A count that
 * cannot be read is null, and the pane words itself without one.
 */
export const getStorageOverview = protectedProcedure.handler(
  async ({ context }) => {
    const { did, storageLocation } = await requireActiveConnection(
      context.db,
      context.user.id,
      CHANGING_STORAGE,
    );
    const [{ pdsSupportsPrivateSpaces }, { createSubscriptionStore }] =
      await Promise.all([
        import("~/server/publication-sync/private-record-store"),
        import("~/server/publication-sync/location-store"),
      ]);
    const store = createSubscriptionStore(storageLocation, {
      did,
      authorizeWrite: () =>
        Promise.reject(new Error("A storage overview does not write")),
    });
    const [privateSupported, subscriptionCount] = await Promise.all([
      pdsSupportsPrivateSpaces({ did }),
      store.list().then(
        (listing) => listing.records.length,
        () => null,
      ),
    ]);
    return { privateSupported, subscriptionCount };
  },
);

/**
 * Starts the consent round trip for a change of storage location. The change
 * rides in the OAuth state and the upgrade callback saves it once the grant
 * exists, so nothing changes if the user abandons consent.
 */
async function requestStorageConsent(
  userId: string,
  connection: DatabaseAtprotoConnection,
  change: AtprotoStorageChange,
) {
  await enforceLinkRateLimit(userId);
  try {
    const { upgradeAtprotoAuth } =
      await import("~/server/auth/atproto/service");
    const url = await upgradeAtprotoAuth({
      did: connection.did,
      // Either location is one side of every change, so the private space
      // is always part of the grant.
      scope: atprotoScopeWith(connection.scopes, {
        space: true,
        write: storageChangeWritesPublicly(change),
      }),
      userId,
      pendingStorageChange: change,
      syncSettingsVersion: connection.syncSettingsVersion,
    });
    return { saved: false as const, consentUrl: url.toString() };
  } catch (err) {
    logError("[atproto] storage upgrade authorize failed:", err);
    throw new ORPCError("BAD_REQUEST", {
      message: "Could not request Atmosphere permissions. Please try again.",
    });
  }
}

/**
 * Change where Serial keeps the user's Atmosphere data. Like a sync settings
 * save, a change the stored grant does not cover saves nothing and returns a
 * consent URL. Otherwise the location changes at once and the data already
 * saved follows in the background.
 */
export const changeStorageLocation = protectedProcedure
  .input(atprotoStorageChangeSchema)
  .handler(async ({ context, input }) => {
    const connection = await requireActiveConnection(
      context.db,
      context.user.id,
      CHANGING_STORAGE,
    );
    if (connection.storageMove || connection.storageLocation === input.location)
      throw new ORPCError("CONFLICT", {
        message: "Your data is already there, or still on its way.",
      });
    const grant = atprotoStorageGrant(connection.scopes);
    if (!grantCoversStorageChange(input, grant))
      return requestStorageConsent(context.user.id, connection, input);
    const { persistAtprotoStorageChange } =
      await import("~/server/auth/atproto/storage-settings");
    const saved = await persistAtprotoStorageChange(
      {
        userId: context.user.id,
        did: connection.did,
        change: input,
        // A change made in another tab since the read above wins.
        expectedVersion: connection.syncSettingsVersion,
      },
      context.db,
    );
    if (!saved)
      throw new ORPCError("CONFLICT", {
        message: "Your storage settings changed. Review them and try again.",
      });
    wakePublicationSyncJobs(context.db);
    return { saved: true as const, consentUrl: null };
  });

/**
 * Ask again for what the grant lost. Nothing about the location changes: the
 * consent return only schedules the sync or the move that was waiting.
 */
export const restoreStorageAccess = protectedProcedure.handler(
  async ({ context }) => {
    const connection = await requireActiveConnection(
      context.db,
      context.user.id,
      CHANGING_STORAGE,
    );
    // Nothing is asked for before the user chose something that needs it.
    if (!storagePause(connection, atprotoStorageGrant(connection.scopes)))
      throw new ORPCError("CONFLICT", {
        message: "Serial already has the access it needs.",
      });
    // The change in force: where the data is, and how the move still under
    // way treats what it leaves, which decides whether it writes publicly.
    const leavesNothingBehind = connection.storageMove?.keepCopy === false;
    return requestStorageConsent(context.user.id, connection, {
      location: connection.storageLocation,
      existingData: leavesNothingBehind ? "move" : "copy",
    });
  },
);

/**
 * Each link start fans out to identity resolution and writes an auth-state
 * row with a 1-hour TTL, so it gets the same kind of budget the plugin
 * puts on its authorize endpoint — here per user, since the procedure is
 * session-required. The read-then-write window can undercount a burst
 * slightly; this is an abuse ceiling, not an exact quota.
 */
const LINK_RATE_LIMIT_MAX_PER_WINDOW = 10;
const LINK_RATE_LIMIT_WINDOW_SECONDS = 60;

async function enforceLinkRateLimit(userId: string): Promise<void> {
  const kv = await getKV();
  const window = Math.floor(
    Date.now() / (LINK_RATE_LIMIT_WINDOW_SECONDS * 1000),
  );
  const key = `atproto-link-rate:${userId}:${window}`;
  const count = Number((await kv.get(key)) ?? "0");
  if (count >= LINK_RATE_LIMIT_MAX_PER_WINDOW) {
    throw new ORPCError("TOO_MANY_REQUESTS", {
      message: "Too many connection attempts. Try again in a minute.",
    });
  }
  await kv.set(key, String(count + 1), LINK_RATE_LIMIT_WINDOW_SECONDS * 2);
}

export const linkAccount = protectedProcedure
  .input(
    z.object({
      identifier: identifierSchema,
      /**
       * Optional pre-resolved DID from the typeahead, trusted only as a
       * resolution shortcut — the SDK still verifies the full identity
       * chain before the callback binds anything.
       */
      did: didSchema.optional(),
    }),
  )
  .handler(async ({ context, input }) => {
    if (!isAtprotoConfigured()) {
      throw new ORPCError("PRECONDITION_FAILED", {
        message: "Atmosphere is not available on this instance.",
      });
    }
    await enforceLinkRateLimit(context.user.id);

    const { connection, accountRow } = await findAtprotoAttachment(
      context.db,
      context.user.id,
    );
    if (isConnectionActive(connection)) {
      throw new ORPCError("CONFLICT", {
        message:
          "You already have an Atmosphere account connected. Disconnect it first.",
      });
    }

    // A different DID already attached (even with a disconnected
    // connection) would only fail at the callback with "exists", burning a
    // real grant at the PDS. A typed handle can't be compared to the
    // stored DID before resolution, so this blocks only the clear case;
    // the callback stays the authoritative enforcement either way.
    const resolutionTarget = input.did ?? input.identifier;
    if (
      accountRow &&
      resolutionTarget.startsWith("did:") &&
      accountRow.accountId !== resolutionTarget
    ) {
      throw new ORPCError("CONFLICT", {
        message:
          "You already have an Atmosphere account connected. Disconnect it first.",
      });
    }

    try {
      // Dynamic import keeps the SDK off the module graph of unconfigured
      // instances, matching the auth module's own pattern.
      const { startAtprotoLink } =
        await import("~/server/auth/atproto/service");
      const url = await startAtprotoLink({
        identifier: resolutionTarget,
        userId: context.user.id,
      });
      return { url: url.toString() };
    } catch (err) {
      logError("[atproto] link authorize failed:", err);
      throw new ORPCError("BAD_REQUEST", {
        message:
          "Could not start the Atmosphere connection for that handle. Check the handle and try again.",
      });
    }
  });

/**
 * Restore a connection whose credentials were lost: a link of the DID the
 * account already holds, so no handle is asked for and the round trip
 * lands on the same row. Re-requests the grant the connection held so a
 * reconnect never narrows what the user consented to; when the connection
 * row itself is gone, the account row remembers the grant it was created
 * with.
 */
export const reconnectAccount = protectedProcedure.handler(
  async ({ context }) => {
    if (!isAtprotoConfigured()) {
      throw new ORPCError("PRECONDITION_FAILED", {
        message: "Atmosphere is not available on this instance.",
      });
    }

    const { connection, accountRow } = await findAtprotoAttachment(
      context.db,
      context.user.id,
    );
    const did = connection?.did ?? accountRow?.accountId;
    if (!did) {
      throw new ORPCError("PRECONDITION_FAILED", {
        message: "There is no Atmosphere account to reconnect.",
      });
    }
    if (isConnectionActive(connection)) {
      throw new ORPCError("CONFLICT", {
        message: "Your Atmosphere account is already connected.",
      });
    }
    // Budgeted only once the request can actually start a round trip.
    await enforceLinkRateLimit(context.user.id);

    try {
      const { startAtprotoLink } =
        await import("~/server/auth/atproto/service");
      const url = await startAtprotoLink({
        identifier: did,
        userId: context.user.id,
        previousScope: connection?.scopes ?? accountRow?.scope,
        storesPrivately: !!connection && usesPrivateStorage(connection),
      });
      return { url: url.toString() };
    } catch (err) {
      logError("[atproto] reconnect authorize failed:", err);
      throw new ORPCError("BAD_REQUEST", {
        message:
          "Could not reconnect your Atmosphere account. Please try again.",
      });
    }
  },
);

export const unlinkAccount = protectedProcedure.handler(async ({ context }) => {
  const accountRows = await context.db
    .select({
      id: account.id,
      userId: account.userId,
      providerId: account.providerId,
    })
    .from(account)
    .where(eq(account.userId, context.user.id))
    .all();
  const atprotoRows = accountRows.filter(
    (row) => row.providerId === ATPROTO_PROVIDER_ID,
  );
  const connection = await context.db.query.atprotoConnections.findFirst({
    where: eq(atprotoConnections.userId, context.user.id),
  });

  if (atprotoRows.length === 0 && !connection) {
    return { success: true };
  }

  // Refuse to remove the user's sole sign-in method. Methods are counted
  // by the same shared accounting the admin lockout guard uses, then
  // intersected with the enabled sign-in providers: a credential row is no
  // way back in while email sign-in is switched off.
  const signinConfig = await context.db
    .select({ value: appConfig.value })
    .from(appConfig)
    .where(eq(appConfig.key, "enabled-signin-providers"))
    .get();
  const enabledProviders = new Set(
    getEnabledAuthProviders(signinConfig?.value),
  );
  const [methods = []] = getAdminSigninMethods({
    adminUserIds: [context.user.id],
    accountRows,
    oauthProviderId: isOAuthConfigured() ? env.OAUTH_PROVIDER_ID : undefined,
    atprotoConfigured: isAtprotoConfigured(),
  });
  const remainingMethods = methods.filter(
    (method) => method !== "atproto" && enabledProviders.has(method),
  );
  if (atprotoRows.length > 0 && remainingMethods.length === 0) {
    throw new ORPCError("PRECONDITION_FAILED", {
      message:
        "Atmosphere is your only way to sign in. Add a password before disconnecting it.",
    });
  }

  if (connection) {
    // Revoke the grant server-side and destroy the credential material,
    // then release the row so the DID can be linked again later (the
    // unbound row is swept once stale).
    const { unlinkAtprotoConnection } =
      await import("~/server/auth/atproto/service");
    await unlinkAtprotoConnection(context.user.id);
  }

  if (atprotoRows.length > 0) {
    await context.db.delete(account).where(
      inArray(
        account.id,
        atprotoRows.map((row) => row.id),
      ),
    );
    // Account deletion has no Better Auth database hook; recompute the
    // email-verification exemption explicitly (fail-closed either way).
    await refreshEmailVerificationExempt(context.db, context.user.id);
  }

  return { success: true };
});

/** Read persisted progress without starting or owning server work. */
export const getSyncStatus = protectedProcedure.handler(({ context }) =>
  getPublicationSyncJob(context.db, context.user.id),
);
