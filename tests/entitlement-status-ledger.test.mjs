import assert from "node:assert/strict";
import {generateKeyPairSync, sign} from "node:crypto";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {migrate} from "drizzle-orm/pglite/migrator";
import {beginStatusCheck, recordSignedStatus, readStatusReport} from "../lib/entitlement-status-ledger.ts";

const key = generateKeyPairSync("ed25519");
const config = {
  issuer: "issuer", audience: "app", licenseId: "license", installationId: "local",
  installationKeyThumbprint: "thumbprint",
  keys: [{kid: "status", use: "status", publicKey: key.publicKey, validFromIat: 1, validUntilIat: 4102444800}],
};

function response(challenge, policy_epoch, operation) {
  const header = {alg: "Ed25519", kid: "status", typ: "pk-entitlement-status+jwt"};
  const claims = {
    v: 1, iss: "issuer", aud: "app", sub: "license", installation_id: "local", installation_key_id: "thumbprint",
    challenge: challenge.value, challenge_issued_at: challenge.issuedAt, challenge_expires_at: challenge.expiresAt,
    iat: challenge.issuedAt, policy_epoch, operation, lease_id: operation === "revoke_lease" ? "lease" : undefined,
  };
  const input = [header, claims].map(x => Buffer.from(JSON.stringify(x)).toString("base64url")).join(".");
  return input + "." + sign(null, Buffer.from(input), key.privateKey).toString("base64url");
}

test("serializes challenge consumption and preserves revocation and clock state after reopening", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pk-status-"));
  let pg = new PGlite(dir);
  try {
    let db = drizzle(pg);
    await migrate(db, {migrationsFolder: "./drizzle"});
    const begin = () => beginStatusCheck(db, config);
    const apply = token => recordSignedStatus(db, config, token);
    const report = () => readStatusReport(db, config, "lease");
    const challenge = await begin();
    assert.deepEqual(await begin(), challenge);
    assert.equal(await apply("invalid"), "malformed-token");
    const token = response(challenge, 1, "revoke_lease");
    assert.deepEqual((await Promise.all([apply(token), apply(token)])).sort(), ["no-challenge", "recorded"]);
    const second = await begin();
    assert.equal(await apply(token), "wrong-challenge");
    assert.equal(await apply(response(second, 1, "revoke_license")), "epoch-conflict");
    assert.equal(await apply(response(second, 2, "revoke_license")), "recorded");
    assert.equal(await apply(response(await begin(), 3, "revoke_installation")), "recorded");
    await pg.close();
    pg = new PGlite(dir);
    db = drizzle(pg);
    assert.equal((await report()).licenseRevoked, true);
    const fourth = await begin();
    assert.equal(await apply(response(fourth, 2, "reinstate_license")), "stale-policy-epoch");
    assert.equal(await apply(response(fourth, 4, "reinstate_license")), "recorded");
    const state = await report();
    assert.equal(state.licenseRevoked, false);
    assert.equal(state.installationRevoked, true);
    assert.equal(state.leaseRevoked, true);
    assert.equal(state.epoch, 4);
    assert.equal((await readStatusReport(db, config, "other")).leaseRevoked, false);
    const future = await pg.query("update entitlement_status_ledger set high_time = high_time + 60 returning high_time");
    assert.equal((await report()).time, Number(future.rows[0].high_time));
    await pg.exec("update entitlement_status_ledger set high_time = high_time + 600");
    assert.equal(await begin(), null);
    await pg.exec("update entitlement_status_ledger set high_time = 1");
    assert.equal((await report()).clockBlocked, true);
    assert.equal(await apply(token), "clock-blocked");
    assert.equal((await readStatusReport(db, {...config, installationId: "other"}, "lease")).epoch, 0);
  } finally {
    await pg.close();
    await rm(dir, {recursive: true, force: true});
  }
});
