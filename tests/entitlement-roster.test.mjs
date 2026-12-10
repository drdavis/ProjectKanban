import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {after, before, test} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {eq} from "drizzle-orm";
import {run} from "../scripts/report-entitlement-seats.mjs";
import {readEntitlementRoster} from "../lib/entitlement-roster.ts";
import {projectInstallationSeatReport, reconcileInstallationSeatReport} from "../lib/entitlement-seat-ledger.ts";
import {entitlementInstallationReports, entitlementSeats} from "../lib/entitlement-seat-schema.ts";

let pg;
let db;
const ids = {
  owner: "owner", editor: "editor", viewer: "viewer", bootstrap: "bootstrap",
  banned: "banned", unverified: "unverified", duplicate: "duplicate",
};

before(async () => {
  pg = new PGlite();
  db = drizzle(pg, {casing: "snake_case"});
  await pg.exec(await readFile(new URL("../drizzle/0000_initial.sql", import.meta.url), "utf8"));
  await pg.exec(await readFile(new URL("../drizzle/0006_product_members.sql", import.meta.url), "utf8"));
  await pg.exec(await readFile(new URL("../drizzle/0009_entitlement_seat_ledger.sql", import.meta.url), "utf8"));
  await pg.exec(`
    CREATE SCHEMA neon_auth;
    CREATE TABLE neon_auth."user" (
      id text PRIMARY KEY, email text NOT NULL, "emailVerified" boolean NOT NULL, banned boolean
    );
    INSERT INTO neon_auth."user" VALUES
      ('owner','owner@example.test',true,false),
      ('editor','editor@example.test',true,false),
      ('viewer','viewer@example.test',true,false),
      ('bootstrap','Bootstrap@Example.Test',true,false),
      ('banned','banned@example.test',true,true),
      ('unverified','unverified@example.test',false,false),
      ('duplicate','duplicate@example.test',true,false),
      ('pending-invite','pending@example.test',true,false);
    INSERT INTO products (id, owner, name) VALUES
      ('00000000-0000-0000-0000-000000000001','owner','one'),
      ('00000000-0000-0000-0000-000000000002','duplicate','two'),
      ('00000000-0000-0000-0000-000000000003','missing-auth','three');
    INSERT INTO product_members VALUES
      ('00000000-0000-0000-0000-000000000001','editor','editor'),
      ('00000000-0000-0000-0000-000000000001','viewer','viewer'),
      ('00000000-0000-0000-0000-000000000001','duplicate','viewer'),
      ('00000000-0000-0000-0000-000000000002','duplicate','editor'),
      ('00000000-0000-0000-0000-000000000001','banned','editor'),
      ('00000000-0000-0000-0000-000000000001','unverified','viewer'),
      ('00000000-0000-0000-0000-000000000001','pending-invite','pending');
  `);
});

after(async () => pg?.close());

test("one SQL snapshot joins verified access and preserves cross-board deduplication", async () => {
  let calls = 0;
  const client = {query: async (sql, parameters) => { calls++; return pg.query(sql, parameters); }};
  const report = await readEntitlementRoster(client, "installation", " BOOTSTRAP@example.test, banned@example.test ");
  assert.equal(calls, 1);
  assert.ok(report.observedAt instanceof Date);
  assert.deepEqual(report.memberships.map((item) => item.principal.subject).sort(),
    [ids.bootstrap, ids.duplicate, ids.editor, ids.owner, ids.viewer]);
  assert.equal(report.memberships.find((item) => item.principal.subject === ids.owner).role, "owner");
  const projection = projectInstallationSeatReport(report);
  assert.equal(projection.count, 5);
  assert.equal(projection.exceedsFour, true);
});

test("an empty eligible roster still has a database observation time", async () => {
  const empty = new PGlite();
  try {
    await empty.exec(`CREATE TABLE products (owner text); CREATE TABLE product_members (user_id text, role text);
      CREATE SCHEMA neon_auth; CREATE TABLE neon_auth."user" (id text, email text, "emailVerified" boolean, banned boolean);`);
    const report = await readEntitlementRoster(empty, "empty", "");
    assert.equal(report.memberships.length, 0);
    assert.ok(Number.isFinite(report.observedAt.getTime()));
  } finally { await empty.close(); }
});

test("removing the last access source releases the persisted seat", async () => {
  const first = await readEntitlementRoster(pg, "removal", "bootstrap@example.test");
  first.observedAt = new Date(first.observedAt.getTime() - 1_000);
  await reconcileInstallationSeatReport(db, first);
  await pg.query("DELETE FROM product_members WHERE user_id = $1", [ids.viewer]);
  const second = await readEntitlementRoster(pg, "removal", "bootstrap@example.test");
  await reconcileInstallationSeatReport(db, second);
  const rows = await db.select().from(entitlementSeats).where(eq(entitlementSeats.installationId, "removal"));
  assert.equal(rows.some((row) => row.subject === ids.viewer), false);
});

test("a missing auth source fails before report tables change", async () => {
  const broken = new PGlite();
  try {
    await broken.exec(`CREATE TABLE products (owner text); CREATE TABLE product_members (user_id text, role text);
      CREATE TABLE entitlement_installation_reports (installation_id text PRIMARY KEY, observed_at timestamptz NOT NULL);`);
    await assert.rejects(readEntitlementRoster(broken, "untouched", ""));
    const result = await broken.query("SELECT count(*)::int AS count FROM entitlement_installation_reports");
    assert.equal(result.rows[0].count, 0);
  } finally { await broken.close(); }
  assert.equal((await db.select().from(entitlementInstallationReports).where(eq(entitlementInstallationReports.installationId, "untouched"))).length, 0);
});

test("the CLI rejects ambiguous flags before opening a database connection", async () => {
  const env = {DATABASE_URL: "this URL must never be opened"};
  await assert.rejects(run(["--installation-id", "test", "--persist", "--dry-run"], env), /Usage:/);
  await assert.rejects(run(["--installation-id", "test", "--dryrun"], env), /Usage:/);
});
