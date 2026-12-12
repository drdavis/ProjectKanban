import { verifyEntitlementLease } from "./entitlement-lease.ts";
import { reportEntitlementInstallationPossession } from "./entitlement-installation-possession.ts";

const MAX_CLOCK_ROLLBACK_SECONDS = 300;

/**
 * @typedef {import("./entitlement-lease.ts").EntitlementLeaseReason
 *   | "possession-failed" | "clock-rollback"} EntitlementOfflineReason
 * @typedef {{
 *   readonly state: import("./entitlement-lease.ts").EntitlementLeaseState,
 *   readonly reason: EntitlementOfflineReason,
 *   readonly timing?: import("./entitlement-lease.ts").EntitlementLeaseTiming,
 * }} EntitlementOfflineReport
 */

/** @param {EntitlementOfflineReason} reason @returns {EntitlementOfflineReport} */
function restricted(reason) {
  return { state: "Restricted", reason };
}

/**
 * @param {import("./entitlement-lease.ts").LeaseVerificationKey} key
 * @returns {import("./entitlement-lease.ts").LeaseVerificationKey}
 */
function snapshotKey(key) {
  return {
    kid: key.kid,
    ...(key.use === undefined ? {} : { use: key.use }),
    publicKey: key.publicKey,
    ...(key.validFromIat === undefined ? {} : { validFromIat: key.validFromIat }),
    ...(key.validUntilIat === undefined ? {} : { validUntilIat: key.validUntilIat }),
    ...(key.revoked === undefined ? {} : { revoked: key.revoked }),
  };
}

/** Combines a verified lease with fresh installation-key proof for report-only use. */
/**
 * @param {string | null | undefined} token
 * @param {import("./entitlement-lease.ts").EntitlementLeaseConfiguration} configuration
 * @param {() => number} clock
 * @param {import("./entitlement-installation-possession.ts").InstallationPossessionProvider} [possessionProvider]
 * @returns {Promise<EntitlementOfflineReport>}
 */
export async function reportEntitlementOffline(token, configuration, clock, possessionProvider) {
  // Snapshot every trusted scalar and key-ring entry before signature
  // verification yields. This snapshot is intentionally local to one call.
  const snapshot = {
    issuer: configuration.issuer,
    audience: configuration.audience,
    licenseId: configuration.licenseId,
    installationId: configuration.installationId,
    installationKeyThumbprint: configuration.installationKeyThumbprint,
    keys: configuration.keys.map(snapshotKey),
  };

  const initial = await verifyEntitlementLease(token, snapshot, clock);
  if (initial.state === "Restricted") return initial;

  const initialNow = initial.timing?.now;
  // Accepted verifier results always carry timing. Keep the guard explicit so
  // this coordinator fails closed if that contract ever changes.
  if (initialNow === undefined || !Number.isSafeInteger(initialNow) || initialNow < 0) {
    return restricted("invalid-timing");
  }

  const possession = await reportEntitlementInstallationPossession(snapshot, possessionProvider);
  if (!possession.verified) return restricted("possession-failed");

  let sampledNow;
  try {
    sampledNow = clock();
  } catch {
    return restricted("invalid-timing");
  }
  if (!Number.isSafeInteger(sampledNow) || sampledNow < 0) return restricted("invalid-timing");
  if (sampledNow < initialNow - MAX_CLOCK_ROLLBACK_SECONDS) return restricted("clock-rollback");

  // Small backward movement uses only this call's earlier verified time as a
  // floor. It is not a durable rollback detector or trusted-time anchor.
  const effectiveNow = Math.max(sampledNow, initialNow);
  return verifyEntitlementLease(token, snapshot, () => effectiveNow);
}
