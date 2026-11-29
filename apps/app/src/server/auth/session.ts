/**
 * How long a session stays valid after its last renewal. This is Better
 * Auth's own default, set explicitly because the admin retention chart infers
 * continuous use from session lifespans and relies on this being no longer
 * than one retention window (see ~/server/api/routers/admin/retention.ts).
 */
export const SESSION_EXPIRES_IN_SECONDS = 7 * 24 * 60 * 60;
