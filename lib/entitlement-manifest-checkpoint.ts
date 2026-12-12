import {and, eq, lt} from "drizzle-orm";
import type {database} from "./db";
import {entitlementManifestCheckpoints} from "./entitlement-manifest-checkpoint-schema.ts";
import {
  type EntitlementKeyManifestReason,
  type EntitlementManifestConfiguration,
  type EntitlementManifestVerification,
  verifyEntitlementKeyManifest,
} from "./entitlement-key-manifest.ts";

type Database = ReturnType<typeof database>;
export type TrustedEntitlementManifestConfiguration =
  Omit<EntitlementManifestConfiguration, "checkpoint"> & {readonly checkpoint?: never};

const rejected = (reason: EntitlementKeyManifestReason): EntitlementManifestVerification => ({
  valid: false,
  reason,
  leaseKeys: [],
  statusKeys: [],
});

/**
 * Verifies and durably checkpoints a root-signed manifest before releasing its keys.
 * This is report-only trust state; it does not activate entitlement enforcement.
 */
export async function installVerifiedEntitlementKeyManifest(
  db: Database,
  installationId: string,
  token: string,
  configuration: TrustedEntitlementManifestConfiguration,
): Promise<EntitlementManifestVerification> {
  const {issuer, audience, root} = configuration;
  if (!installationId.trim() || !issuer.trim() || !audience.trim()) {
    throw new Error("Installation ID, issuer, and audience are required.");
  }
  if (Object.hasOwn(configuration, "checkpoint")) {
    throw new Error("The durable manifest installer does not accept a caller-supplied checkpoint.");
  }

  // Signature and all manifest bindings are checked before opening a mutating transaction.
  const candidate = await verifyEntitlementKeyManifest(token, {issuer, audience, root: {...root}});
  if (!candidate.valid) return candidate;
  if (!candidate.checkpoint) return rejected("invalid-checkpoint");
  const {version, digest} = candidate.checkpoint;

  const outcome = await db.transaction(async (tx): Promise<"accepted" | "version-rollback" | "version-conflict"> => {
    const installed = await tx.insert(entitlementManifestCheckpoints).values({
      installationId,
      issuer,
      audience,
      version,
      digest,
    }).onConflictDoUpdate({
      target: [
        entitlementManifestCheckpoints.installationId,
        entitlementManifestCheckpoints.issuer,
        entitlementManifestCheckpoints.audience,
      ],
      set: {version, digest},
      setWhere: lt(entitlementManifestCheckpoints.version, version),
    }).returning({
      version: entitlementManifestCheckpoints.version,
      digest: entitlementManifestCheckpoints.digest,
    });
    if (installed.length > 0) return "accepted";

    const [stored] = await tx.select({
      version: entitlementManifestCheckpoints.version,
      digest: entitlementManifestCheckpoints.digest,
    }).from(entitlementManifestCheckpoints).where(and(
      eq(entitlementManifestCheckpoints.installationId, installationId),
      eq(entitlementManifestCheckpoints.issuer, issuer),
      eq(entitlementManifestCheckpoints.audience, audience),
    ));
    if (!stored || stored.version < version) throw new Error("Manifest checkpoint did not advance during installation.");
    if (stored.version > version) return "version-rollback";
    return stored.digest === digest ? "accepted" : "version-conflict";
  });

  return outcome === "accepted" ? candidate : rejected(outcome);
}
