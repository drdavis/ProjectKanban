import { sql } from "drizzle-orm";
import { bigint, boolean, check, pgTable, primaryKey, text } from "drizzle-orm/pg-core";

export const statusLedger = pgTable("entitlement_status_ledger", {
  scope: text().primaryKey(),
  highTime: bigint("high_time", { mode: "number" }).notNull(),
  clockBlocked: boolean("clock_blocked").notNull().default(false),
  epoch: bigint({ mode: "number" }).notNull().default(0),
  lastOperation: text("last_operation"),
  licenseRevoked: boolean("license_revoked").notNull().default(false),
  installationRevoked: boolean("installation_revoked").notNull().default(false),
  challenge: text(),
  issuedAt: bigint("issued_at", { mode: "number" }),
}, table => [
  check("status_epoch_safe", sql`${table.epoch} between 0 and 9007199254740991`),
  check("status_time_safe", sql`${table.highTime} between 0 and 9007199254740991`),
  check("status_challenge_pair", sql`(${table.challenge} is null) = (${table.issuedAt} is null)`),
]);

export const revokedLeases = pgTable("entitlement_revoked_leases", {
  scope: text().notNull().references(() => statusLedger.scope),
  leaseId: text("lease_id").notNull(),
}, table => [primaryKey({ columns: [table.scope, table.leaseId] })]);
