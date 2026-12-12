import { createHash, randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { database } from "./db";
import { revokedLeases, statusLedger } from "./entitlement-status-schema.ts";
import { verifyEntitlementStatus, type EntitlementStatusConfiguration } from "./entitlement-status.ts";

type Database = ReturnType<typeof database>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Configuration = Omit<EntitlementStatusConfiguration, "expectedChallenge" | "currentPolicyEpoch">;
type Row = typeof statusLedger.$inferSelect;
const lifetimeSeconds = 300;

function snapshot(config: Configuration) {
  const {issuer, audience, licenseId, installationId, installationKeyThumbprint} = config;
  const binding = [issuer, audience, licenseId, installationId, installationKeyThumbprint];
  if (binding.some(value => !value.trim() || value.length > 256)) throw Error("Invalid status binding");
  const scope = createHash("sha256").update(JSON.stringify(binding)).digest("hex");
  const keys = config.keys.map(({kid, use, publicKey, revoked, validFromIat, validUntilIat}) =>
    ({kid, use, publicKey, revoked, validFromIat, validUntilIat}));
  return {scope, trusted: {issuer, audience, licenseId, installationId, installationKeyThumbprint, keys}};
}

async function lock(tx: Transaction, scope: string) {
  await tx.insert(statusLedger).values({scope, highTime: 0}).onConflictDoNothing();
  const [row] = await tx.select().from(statusLedger).where(eq(statusLedger.scope, scope)).for("update");
  return row;
}

async function sampleTime(tx: Transaction, row: Row) {
  if (row.clockBlocked) return null;
  const [sample] = await tx.select({
    now: sql<number>`floor(extract(epoch from clock_timestamp()))::bigint`.mapWith(Number),
  }).from(statusLedger).where(eq(statusLedger.scope, row.scope));
  if (!Number.isSafeInteger(sample.now) || sample.now < row.highTime - 300) {
    await tx.update(statusLedger).set({clockBlocked: true, challenge: null, issuedAt: null})
      .where(eq(statusLedger.scope, row.scope));
    return null;
  }
  if (sample.now > row.highTime) {
    row.highTime = sample.now;
    await tx.update(statusLedger).set({highTime: row.highTime}).where(eq(statusLedger.scope, row.scope));
  }
  return row.highTime;
}

/** A retry reuses the single outstanding challenge until consumption or expiry. */
export async function beginStatusCheck(db: Database, config: Configuration) {
  const {scope} = snapshot(config);
  return db.transaction(async tx => {
    const row = await lock(tx, scope);
    const now = await sampleTime(tx, row);
    if (now === null) return null;
    if (row.challenge && row.issuedAt !== null && now < row.issuedAt + lifetimeSeconds) {
      return {value: row.challenge, issuedAt: row.issuedAt, expiresAt: row.issuedAt + lifetimeSeconds};
    }
    const value = randomBytes(32).toString("base64url");
    await tx.update(statusLedger).set({challenge: value, issuedAt: now}).where(eq(statusLedger.scope, scope));
    return {value, issuedAt: now, expiresAt: now + lifetimeSeconds};
  });
}

export async function recordSignedStatus(db: Database, config: Configuration, token: string) {
  const {scope, trusted} = snapshot(config);
  return db.transaction(async tx => {
    const row = await lock(tx, scope);
    const now = await sampleTime(tx, row);
    if (now === null) return "clock-blocked";
    if (!row.challenge || row.issuedAt === null) return "no-challenge";
    const expiresAt = row.issuedAt + lifetimeSeconds;
    const report = await verifyEntitlementStatus(token, {
      ...trusted, currentPolicyEpoch: row.epoch,
      expectedChallenge: {value: row.challenge, issuedAt: row.issuedAt, expiresAt},
    }, () => now);
    if (!report.valid) return report.reason;
    const finalTime = await sampleTime(tx, row);
    if (finalTime === null) return "clock-blocked";
    if (finalTime >= expiresAt) return "challenge-expired";
    const op = report.operation;
    const lastOperation = JSON.stringify(op);
    if (row.epoch === report.policyEpoch && row.lastOperation !== lastOperation) return "epoch-conflict";
    if (op.type === "revoke-lease") {
      await tx.insert(revokedLeases).values({scope, leaseId: op.leaseId}).onConflictDoNothing();
    }
    await tx.update(statusLedger).set({
      epoch: report.policyEpoch, lastOperation, challenge: null, issuedAt: null,
      licenseRevoked: op.type === "revoke-license" || (row.licenseRevoked && op.type !== "reinstate-license"),
      installationRevoked: op.type === "revoke-installation" || (row.installationRevoked && op.type !== "reinstate-installation"),
    }).where(eq(statusLedger.scope, scope));
    return "recorded";
  });
}

export async function readStatusReport(db: Database, config: Configuration, leaseId: string) {
  const {scope} = snapshot(config);
  return db.transaction(async tx => {
    const row = await lock(tx, scope);
    const time = await sampleTime(tx, row);
    const [lease] = await tx.select().from(revokedLeases)
      .where(and(eq(revokedLeases.scope, scope), eq(revokedLeases.leaseId, leaseId)));
    return {epoch: row.epoch, time, clockBlocked: time === null, leaseRevoked: Boolean(lease),
      licenseRevoked: row.licenseRevoked, installationRevoked: row.installationRevoked};
  });
}
