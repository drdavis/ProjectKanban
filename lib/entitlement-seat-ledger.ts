import {count, eq} from "drizzle-orm";
import type {database} from "./db";
import {entitlementInstallationReports, entitlementSeats} from "./entitlement-seat-schema.ts";
import {humanSeatIdentity, type Principal} from "./principals.ts";

const COMMUNITY_SEAT_LIMIT = 4;
const ELIGIBLE_ROLES = new Set(["owner", "editor", "viewer"]);

export type InstallationSeatMembership = {
  principal: Principal | null | undefined;
  role: string;
  enabled: boolean;
  productId?: string;
};

export type InstallationSeatReport = {
  installationId: string;
  observedAt: Date;
  memberships: readonly InstallationSeatMembership[];
};

export type InstallationSeatReportResult = {
  count: number;
  exceedsFour: boolean;
};

type Database = ReturnType<typeof database>;

export function projectInstallationSeatReport(report: InstallationSeatReport) {
  const identities = new Map<string, {provider: string; subject: string; owner: boolean}>();
  for (const membership of report.memberships) {
    if (membership.enabled !== true || !ELIGIBLE_ROLES.has(membership.role)) continue;
    const identity = humanSeatIdentity(membership.principal);
    if (!identity) continue;
    const key = `${identity.provider}\0${identity.subject}`;
    const existing = identities.get(key);
    identities.set(key, {...identity, owner: membership.role === "owner" || existing?.owner === true});
  }
  return {identities: [...identities.values()], count: identities.size, exceedsFour: identities.size > COMMUNITY_SEAT_LIMIT};
}

/** Replaces one installation's report with a newer, complete trusted snapshot. The caller must resolve verification and enabled access independently of product membership. */
export async function reconcileInstallationSeatReport(
  db: Database,
  report: InstallationSeatReport,
): Promise<InstallationSeatReportResult> {
  const {installationId, memberships} = report;
  const observedAt = new Date(report.observedAt.getTime());
  if (!installationId.trim()) throw new Error("An installation ID is required.");
  if (!Number.isFinite(observedAt.getTime())) throw new Error("A valid observation time is required.");

  return db.transaction(async (tx) => {
    const initialized = await tx.insert(entitlementInstallationReports).values({
      installationId,
      observedAt,
    }).onConflictDoNothing().returning({installationId: entitlementInstallationReports.installationId});

    const [stored] = await tx.select().from(entitlementInstallationReports)
      .where(eq(entitlementInstallationReports.installationId, installationId))
      .for("update");

    if (initialized.length > 0 || stored.observedAt.getTime() < observedAt.getTime()) {
      const {identities} = projectInstallationSeatReport({installationId, observedAt, memberships});

      await tx.delete(entitlementSeats)
        .where(eq(entitlementSeats.installationId, installationId));
      if (identities.length) {
        await tx.insert(entitlementSeats).values(identities.map((identity) => ({
          installationId,
          ...identity,
        })));
      }
      if (initialized.length === 0) {
        await tx.update(entitlementInstallationReports)
          .set({observedAt})
          .where(eq(entitlementInstallationReports.installationId, installationId));
      }
    }

    const [{value}] = await tx.select({value: count()}).from(entitlementSeats)
      .where(eq(entitlementSeats.installationId, installationId));
    return {count: value, exceedsFour: value > COMMUNITY_SEAT_LIMIT};
  });
}
