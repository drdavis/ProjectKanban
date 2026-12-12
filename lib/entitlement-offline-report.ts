import {
  type EntitlementLeaseConfiguration,
  type EntitlementLeaseReason,
  type EntitlementLeaseReport,
  verifyEntitlementLease,
} from "./entitlement-lease.ts";
import {
  type InstallationPossessionProvider,
  reportEntitlementInstallationPossession,
} from "./entitlement-installation-possession.ts";

const MAX_CLOCK_ROLLBACK_SECONDS = 300;

export type EntitlementOfflineReason = EntitlementLeaseReason | "possession-failed" | "clock-rollback";
export type EntitlementOfflineReport = Omit<EntitlementLeaseReport, "reason"> & {
  readonly reason: EntitlementOfflineReason;
};

function restricted(reason: EntitlementOfflineReason): EntitlementOfflineReport {
  return { state: "Restricted", reason };
}

/** Combines a verified lease with fresh installation-key proof for report-only use. */
export async function reportEntitlementOffline(
  token: string | null | undefined,
  configuration: EntitlementLeaseConfiguration,
  clock: () => number,
  possessionProvider?: InstallationPossessionProvider,
): Promise<EntitlementOfflineReport> {
  // Snapshot every trusted scalar and key-ring entry before signature
  // verification yields. This snapshot is intentionally local to one call.
  const snapshot: EntitlementLeaseConfiguration = {
    issuer: configuration.issuer,
    audience: configuration.audience,
    licenseId: configuration.licenseId,
    installationId: configuration.installationId,
    installationKeyThumbprint: configuration.installationKeyThumbprint,
    keys: configuration.keys.map(({ kid, publicKey, use, validFromIat, validUntilIat, revoked }) => ({
      kid, publicKey, use, validFromIat, validUntilIat, revoked,
    })),
  };

  const initial = await verifyEntitlementLease(token, snapshot, clock);
  if (initial.state === "Restricted") return restricted(initial.reason);

  const initialNow = initial.timing?.now;
  if (initialNow === undefined) return restricted("invalid-timing");

  const possession = await reportEntitlementInstallationPossession(snapshot, possessionProvider);
  if (!possession.verified) return restricted("possession-failed");

  // Sample time after the final signature verification, at the lease verifier's time check.
  let clockRolledBack = false;
  const final = await verifyEntitlementLease(token, snapshot, () => {
    const now = clock();
    if (!Number.isSafeInteger(now) || now < 0) return NaN;
    clockRolledBack = now < initialNow - MAX_CLOCK_ROLLBACK_SECONDS;
    return clockRolledBack ? NaN : Math.max(now, initialNow);
  });
  if (clockRolledBack) return restricted("clock-rollback");
  return final.state === "Restricted" ? restricted(final.reason) : final;
}
