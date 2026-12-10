import {count, eq} from "drizzle-orm";
import type {database} from "./db";
import {entitlementInstallationReports, entitlementSeats} from "./entitlement-seat-schema";
import {humanSeatIdentity, type Principal} from "./principals";

const COMMUNITY_SEAT_LIMIT = 4;
const ELIGIBLE_ROLES = new Set(["owner", "editor", "viewer"]);

export type InstallationSeatMembership = {
  principal: Principal | null | undefined;
  role: "owner" | "editor" | "viewer" | string;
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

/** Replaces one installation's report with a newer, complete trusted snapshot. */
export async function reconcileInstallationSeatReport(
  db: Database,
  report: InstallationSeatReport,
): Promise<InstallationSeatReportResult> {
  if (!report.installationId) throw new Error("An installation ID is required.");
  if (!Number.isFinite(report.observedAt.getTime())) throw new Error("A valid observation time is required.");

  return db.transaction(async (tx) => {
    const initialized = await tx.insert(entitlementInstallationReports).values({
      installationId: report.installationId,
      observedAt: report.observedAt,
    }).onConflictDoNothing().returning({installationId: entitlementInstallationReports.installationId});

    const [stored] = await tx.select().from(entitlementInstallationReports)
      .where(eq(entitlementInstallationReports.installationId, report.installationId))
      .for("update");

    if (initialized.length > 0 || stored.observedAt.getTime() < report.observedAt.getTime()) {
      const identities = new Map<string, {provider: string; subject: string; owner: boolean}>();
      for (const membership of report.memberships) {
        if (membership.enabled !== true || !ELIGIBLE_ROLES.has(membership.role)) continue;
        const identity = humanSeatIdentity(membership.principal);
        if (!identity) continue;
        const key = `${identity.provider}\0${identity.subject}`;
        const existing = identities.get(key);
        identities.set(key, {...identity, owner: membership.role === "owner" || existing?.owner === true});
      }

      await tx.delete(entitlementSeats)
        .where(eq(entitlementSeats.installationId, report.installationId));
      if (identities.size) {
        await tx.insert(entitlementSeats).values([...identities.values()].map((identity) => ({
          installationId: report.installationId,
          ...identity,
        })));
      }
      await tx.update(entitlementInstallationReports)
        .set({observedAt: report.observedAt})
        .where(eq(entitlementInstallationReports.installationId, report.installationId));
    }

    const [{value}] = await tx.select({value: count()}).from(entitlementSeats)
      .where(eq(entitlementSeats.installationId, report.installationId));
    return {count: value, exceedsFour: value > COMMUNITY_SEAT_LIMIT};
  });
}
