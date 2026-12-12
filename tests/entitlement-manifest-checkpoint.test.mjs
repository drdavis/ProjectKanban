import assert from "node:assert/strict";
import {generateKeyPairSync, sign as signBytes} from "node:crypto";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {after, before, test} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {migrate} from "drizzle-orm/pglite/migrator";
import {entitlementManifestCheckpoints} from "../lib/entitlement-manifest-checkpoint-schema.ts";
import {installVerifiedEntitlementKeyManifest} from "../lib/entitlement-manifest-checkpoint.ts";

const root = generateKeyPairSync("ed25519");
const rotatedRoot = generateKeyPairSync("ed25519");
const lease = generateKeyPairSync("ed25519");
const issuer = "https://license.projectkanban.test";
const audience = "projectkanban-entitlement-keys";
const config = {issuer, audience, root: {kid: "root-1", publicKey: root.publicKey}};
const rotatedConfig = {issuer, audience, root: {kid: "root-2", publicKey: rotatedRoot.publicKey}};
const publicX = lease.publicKey.export({format: "jwk"}).x;

function manifest(version, overrides = {}) {
  return {
    v: 1, iss: issuer, aud: audience, version, iat: 1_000 + version,
    keys: [{kid: "lease-1", kty: "OKP", crv: "Ed25519", x: publicX, use: "lease", valid_from: 900, valid_until: 4_000, revoked: false}],
    ...overrides,
  };
}

function sign(payload, signingRoot = root, kid = "root-1") {
  const header = {alg: "Ed25519", kid, typ: "pk-entitlement-keys+jwt"};
  const input = [header, payload].map(value => Buffer.from(JSON.stringify(value)).toString("base64url")).join(".");
  return `${input}.${signBytes(null, Buffer.from(input), signingRoot.privateKey).toString("base64url")}`;
}

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

let pg;
let db;

before(async () => {
  pg = new PGlite();
  db = drizzle(pg, {casing: "snake_case"});
  await migrate(db, {migrationsFolder});
});

after(async () => pg?.close());

const install = (installationId, token, trustedConfig = config) =>
  installVerifiedEntitlementKeyManifest(db, installationId, token, trustedConfig);
const rows = () => db.select().from(entitlementManifestCheckpoints);

test("accepts a first manifest, advances it, and permits an exact replay without writing", async () => {
  const firstToken = sign(manifest(1));
  const first = await install("ordered", firstToken);
  assert.equal(first.valid, true);
  assert.equal(first.leaseKeys[0].kid, "lease-1");
  const checkpointTx = async () => (await pg.query(
    "SELECT xmin::text AS tx FROM entitlement_manifest_checkpoints WHERE installation_id = $1", ["ordered"],
  )).rows[0].tx;
  const firstWrite = await checkpointTx();
  const replay = await install("ordered", firstToken);
  assert.equal(replay.valid, true);
  assert.equal(await checkpointTx(), firstWrite);
  assert.deepEqual((await rows()).filter(row => row.installationId === "ordered"), [
    {installationId: "ordered", issuer, audience, version: 1, digest: first.checkpoint.digest},
  ]);

  const advanced = await install("ordered", sign(manifest(2)));
  assert.equal(advanced.valid, true);
  assert.equal((await rows()).find(row => row.installationId === "ordered").version, 2);
});

test("rejects stale and conflicting manifests without returning keys or changing the row", async () => {
  await install("rejections", sign(manifest(2)));
  const before = (await rows()).find(row => row.installationId === "rejections");
  const stale = await install("rejections", sign(manifest(1)));
  assert.equal(stale.reason, "version-rollback");
  assert.deepEqual(stale.leaseKeys, []);
  const conflict = await install("rejections", sign(manifest(2, {iat: 9_999})));
  assert.equal(conflict.reason, "version-conflict");
  assert.deepEqual(conflict.statusKeys, []);
  assert.deepEqual((await rows()).find(row => row.installationId === "rejections"), before);
});

test("invalid signatures never mutate a checkpoint or return keys", async () => {
  const count = (await rows()).length;
  const invalid = await install("invalid", sign(manifest(1), rotatedRoot));
  assert.equal(invalid.reason, "invalid-signature");
  assert.deepEqual(invalid.leaseKeys, []);
  assert.equal((await rows()).length, count);
});

test("refuses a caller-supplied checkpoint", async () => {
  await assert.rejects(
    install("caller-checkpoint", sign(manifest(1)), {...config, checkpoint: {version: 1, digest: "A".repeat(43)}}),
    /does not accept a caller-supplied checkpoint/,
  );
  assert.equal((await rows()).some(row => row.installationId === "caller-checkpoint"), false);
});

test("isolates checkpoints by exact installation, issuer, and audience", async () => {
  const otherIssuer = "https://staging-license.projectkanban.test";
  const otherAudience = "staging-entitlement-keys";
  const variants = [
    ["environment", config, manifest(1)],
    ["other-installation", config, manifest(1)],
    ["environment", {...config, issuer: otherIssuer}, manifest(1, {iss: otherIssuer})],
    ["environment", {...config, audience: otherAudience}, manifest(1, {aud: otherAudience})],
  ];
  for (const [installationId, trusted, payload] of variants) {
    assert.equal((await install(installationId, sign(payload), trusted)).valid, true);
  }
  assert.equal((await rows()).filter(row => row.installationId === "environment").length, 3);
});

test("preserves the checkpoint across an explicitly trusted root rotation", async () => {
  assert.equal((await install("rotation", sign(manifest(1)))).valid, true);
  assert.equal((await install("rotation", sign(manifest(2), rotatedRoot, "root-2"), rotatedConfig)).valid, true);
  const rollback = await install("rotation", sign(manifest(1)), config);
  assert.equal(rollback.reason, "version-rollback");
  const [stored] = (await rows()).filter(row => row.installationId === "rotation");
  assert.equal(stored.version, 2);
});

test("serializes competing same-version submissions", async () => {
  assert.equal((await install("race", sign(manifest(1)))).valid, true);
  const candidates = [sign(manifest(2, {iat: 2_001})), sign(manifest(2, {iat: 2_002}))];
  const results = await Promise.all(candidates.map(token => install("race", token)));
  assert.deepEqual(results.map(result => result.valid).sort(), [false, true]);
  assert.equal(results.find(result => !result.valid).reason, "version-conflict");
  assert.deepEqual(results.find(result => !result.valid).leaseKeys, []);
  assert.equal((await rows()).find(row => row.installationId === "race").version, 2);
});

test("generated SQL integrity constraints reject malformed checkpoint rows", async () => {
  await assert.rejects(pg.exec(`INSERT INTO entitlement_manifest_checkpoints
    (installation_id, issuer, audience, version, digest)
    VALUES (' ' , 'issuer', 'audience', 1, '${"A".repeat(43)}')`), /installation_id_nonempty/);
  await assert.rejects(pg.exec(`INSERT INTO entitlement_manifest_checkpoints
    (installation_id, issuer, audience, version, digest)
    VALUES ('bad-version', 'issuer', 'audience', 9007199254740992, '${"A".repeat(43)}')`), /version_safe/);
  await assert.rejects(pg.exec(`INSERT INTO entitlement_manifest_checkpoints
    (installation_id, issuer, audience, version, digest)
    VALUES ('bad-digest', 'issuer', 'audience', 1, '${"a".repeat(43)}')`), /digest_canonical/);
});

test("checkpoint state survives closing and reopening a durable PGlite client", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pk-manifest-checkpoint-"));
  const dataPath = join(directory, "pglite-data");
  let durablePg = new PGlite(dataPath);
  try {
    let durableDb = drizzle(durablePg, {casing: "snake_case"});
    await migrate(durableDb, {migrationsFolder});
    const current = sign(manifest(2));
    assert.equal((await installVerifiedEntitlementKeyManifest(durableDb, "durable", current, config)).valid, true);
    await durablePg.close();

    durablePg = new PGlite(dataPath);
    durableDb = drizzle(durablePg, {casing: "snake_case"});
    const rollback = await installVerifiedEntitlementKeyManifest(durableDb, "durable", sign(manifest(1)), config);
    assert.equal(rollback.reason, "version-rollback");
    const replay = await installVerifiedEntitlementKeyManifest(durableDb, "durable", current, config);
    assert.equal(replay.valid, true);
    assert.equal((await durableDb.select().from(entitlementManifestCheckpoints))[0].version, 2);
  } finally {
    await durablePg.close();
    await rm(directory, {recursive: true, force: true});
  }
});
