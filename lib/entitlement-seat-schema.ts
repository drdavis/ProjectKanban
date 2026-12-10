import {boolean, pgTable, primaryKey, text, timestamp} from "drizzle-orm/pg-core";

export const entitlementInstallationReports = pgTable("entitlement_installation_reports", {
  installationId: text("installation_id").primaryKey(),
  observedAt: timestamp("observed_at", {withTimezone: true}).notNull(),
});

export const entitlementSeats = pgTable("entitlement_seats", {
  installationId: text("installation_id").notNull().references(
    () => entitlementInstallationReports.installationId,
    {onDelete: "cascade"},
  ),
  provider: text().notNull(),
  subject: text().notNull(),
  owner: boolean().notNull().default(false),
}, (table) => [
  primaryKey({columns: [table.installationId, table.provider, table.subject]}),
]);
