import {sql} from "drizzle-orm";
import {bigint, check, pgTable, primaryKey, text} from "drizzle-orm/pg-core";

export const entitlementManifestCheckpoints = pgTable("entitlement_manifest_checkpoints", {
  installationId: text("installation_id").notNull(),
  issuer: text().notNull(),
  audience: text().notNull(),
  version: bigint({mode: "number"}).notNull(),
  digest: text().notNull(),
}, (table) => [
  primaryKey({name: "entitlement_manifest_scope_pk", columns: [table.installationId, table.issuer, table.audience]}),
  check("entitlement_manifest_checkpoints_installation_id_nonempty", sql`length(btrim(${table.installationId})) > 0`),
  check("entitlement_manifest_checkpoints_issuer_nonempty", sql`length(btrim(${table.issuer})) > 0`),
  check("entitlement_manifest_checkpoints_audience_nonempty", sql`length(btrim(${table.audience})) > 0`),
  check("entitlement_manifest_checkpoints_version_safe", sql`${table.version} > 0 AND ${table.version} <= 9007199254740991`),
  check("entitlement_manifest_checkpoints_digest_canonical", sql`${table.digest} ~ '^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$'`),
]);
