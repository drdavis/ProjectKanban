import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { build } from "esbuild";

const product = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const owner = { id: "owner", email: "Owner@example.test", emailVerified: true };
const pg = new PGlite();
let requestUser;
let get;

const client = {
  begin: (mode, run) => pg.transaction(async connection => {
    await connection.exec("SET TRANSACTION " + mode);
    const sql = async (parts, ...values) => {
      const query = parts.reduce((text, part, index) => text + "$" + index + part);
      return (await connection.query(query, values)).rows;
    };
    sql.unsafe = async (text, values) => (await connection.query(text, values)).rows;
    return run(sql);
  }),
};

before(async () => {
  const { outputFiles } = await build({
    entryPoints: ["app/api/installation-seats/route.ts"],
    bundle: true, format: "cjs", platform: "node", packages: "external", write: false,
    define: { "process.env.AUTH_ALLOWED_EMAILS": JSON.stringify("owner@example.test, editor@example.test") },
    plugins: [{ name: "test-boundaries", setup(builder) {
      builder.onLoad({ filter: /\/lib\/auth\.ts$/ }, () => ({
        contents: "export const neonAuth = () => ({ getSession: session })",
      }));
      builder.onLoad({ filter: /\/lib\/db\.ts$/ }, () => ({
        contents: "export const database = () => ({ $client: client })",
      }));
    } }],
  });
  const compiled = { exports: {} };
  new Function("module", "require", "session", "client", outputFiles[0].text)(
    compiled, createRequire(import.meta.url), () => ({ data: { user: requestUser } }), client,
  );
  get = compiled.exports.GET;
  await pg.exec(`
    CREATE SCHEMA neon_auth;
    CREATE TABLE neon_auth."user" (id text PRIMARY KEY, email text, "emailVerified" boolean, banned boolean);
    CREATE TABLE products (id uuid PRIMARY KEY, owner text);
    CREATE TABLE product_members (product_id uuid, user_id text, role text);
    INSERT INTO neon_auth."user" VALUES
      ('owner', 'owner@example.test', true, false), ('editor', 'editor@example.test', true, false),
      ('other', 'other@example.test', true, false), ('viewer', 'viewer@example.test', true, false),
      ('extra', 'extra@example.test', true, false);
    INSERT INTO products VALUES ('${product}', 'owner'), ('${other}', 'other');
    INSERT INTO product_members VALUES ('${product}', 'editor', 'editor'), ('${other}', 'owner', 'editor'),
      ('${other}', 'viewer', 'viewer'), ('${other}', 'extra', 'editor');
  `);
});

after(() => pg.close());

async function request(user, id = product) {
  requestUser = user;
  const response = await get(new Request("https://example.test/api/installation-seats?product=" + id));
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  return response;
}

test("only the verified allowlisted owner receives an installation aggregate", async () => {
  assert.equal((await request(null)).status, 401);
  for (const [user, id] of [
    [{ ...owner, emailVerified: false }, product],
    [{ ...owner, id: "editor", email: "editor@example.test" }, product],
    [{ ...owner, id: "other", email: "other@example.test" }, other],
    [owner, other], [owner, "invalid"],
  ]) {
    const denied = await request(user, id);
    assert.equal(denied.status, 404);
    assert.equal(await denied.text(), "");
  }
  const response = await request(owner);
  assert.equal(response.status, 200);
  const { observedAt, ...aggregate } = await response.json();
  assert.ok(Number.isFinite(Date.parse(observedAt)));
  assert.deepEqual(aggregate, { count: 5, exceedsFour: true, mode: "report-only" });
});

test("current database eligibility overrides a stale verified session", async () => {
  for (const change of ["banned = true", 'banned = false, "emailVerified" = false', '"emailVerified" = true, email = \'new@example.test\'']) {
    await pg.exec("UPDATE neon_auth.\"user\" SET " + change + " WHERE id = 'owner'");
    assert.equal((await request(owner)).status, 404);
  }
});

test("roster failures are sanitized", async () => {
  await pg.exec("DROP TABLE neon_auth.\"user\"");
  const response = await request(owner);
  assert.equal(response.status, 503);
  assert.equal(await response.text(), "");
});
