import assert from "node:assert/strict";
import {after, before, test} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {eq} from "drizzle-orm";
import {entitlementInstallationReports, entitlementSeats} from "../lib/entitlement-seat-schema.ts";
import {reconcileInstallationSeatReport} from "../lib/entitlement-seat-ledger.ts";
import {agentPrincipal, humanPrincipal, servicePrincipal} from "../lib/principals.ts";

let pg;
let db;

before(async () => {
  pg = new PGlite();
  db = drizzle(pg, {casing: "snake_case"});
  await pg.exec(`
    create table entitlement_installation_reports (
      installation_id text primary key,
      observed_at timestamptz not null
    );
    create table entitlement_seats (
      installation_id text not null references entitlement_installation_reports(installation_id) on delete cascade,
      provider text not null,
      subject text not null,
      owner boolean not null default false,
      primary key (installation_id, provider, subject)
    );
  `);
});

after(async () => pg?.close());

const report = (installationId, observedAt, memberships) =>
  reconcileInstallationSeatReport(db, {installationId, observedAt: new Date(observedAt), memberships});
const member = (subject, role = "editor", enabled = true) =>
  ({principal: humanPrincipal(subject, true), role, enabled, productId: crypto.randomUUID()});

test("counts eligible verified humans once across products and preserves ownership", async () => {
  const memberships = [
    member("owner", "owner"), member("owner", "viewer"), member("editor"), member("viewer", "viewer"),
    member("disabled", "editor", false),
    {principal: humanPrincipal("unverified", false), role: "editor", enabled: true},
    {principal: agentPrincipal({productId: "p", tokenId: "a", legacyAuditSubject: "owner"}), role: "editor", enabled: true},
    {principal: servicePrincipal({provider: "github", integrationId: "app", productId: "p"}), role: "owner", enabled: true},
    {principal: humanPrincipal("pending", true), role: "pending", enabled: true},
    {productId: "membership-id-alone", role: "editor", enabled: true},
  ];
  assert.deepEqual(await report("one", "2026-12-10T10:00:00Z", memberships), {count: 3, exceedsFour: false});
  const rows = await db.select().from(entitlementSeats).where(eq(entitlementSeats.installationId, "one"));
  assert.equal(rows.find((row) => row.subject === "owner").owner, true);
});

test("reports over four without enforcing and keeps installations isolated", async () => {
  assert.deepEqual(await report("large", "2026-12-10T10:00:00Z", [1, 2, 3, 4, 5].map((n) => member(`u${n}`))), {count: 5, exceedsFour: true});
  assert.deepEqual(await report("small", "2026-12-10T10:00:00Z", [member("u1")]), {count: 1, exceedsFour: false});
  assert.equal((await db.select().from(entitlementSeats).where(eq(entitlementSeats.installationId, "large"))).length, 5);
});

test("stale and replayed observations do not change the stored report", async () => {
  await report("ordered", "2026-12-10T12:00:00Z", [member("current")]);
  assert.deepEqual(await report("ordered", "2026-12-10T11:00:00Z", [member("stale"), member("extra")]), {count: 1, exceedsFour: false});
  assert.deepEqual(await report("ordered", "2026-12-10T12:00:00Z", [member("replay-change")]), {count: 1, exceedsFour: false});
  const seats = await db.select().from(entitlementSeats).where(eq(entitlementSeats.installationId, "ordered"));
  assert.equal(seats[0].subject, "current");
});

test("a newer empty complete snapshot releases every installation seat", async () => {
  await report("emptied", "2026-12-10T10:00:00Z", [member("one"), member("two")]);
  assert.deepEqual(await report("emptied", "2026-12-10T10:01:00Z", []), {count: 0, exceedsFour: false});
  assert.equal((await db.select().from(entitlementSeats).where(eq(entitlementSeats.installationId, "emptied"))).length, 0);
  const [installation] = await db.select().from(entitlementInstallationReports).where(eq(entitlementInstallationReports.installationId, "emptied"));
  assert.equal(installation.observedAt.toISOString(), "2026-12-10T10:01:00.000Z");
});
