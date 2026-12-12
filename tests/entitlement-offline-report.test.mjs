import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { reportEntitlementOffline } from "../lib/entitlement-offline-report.ts";

const leaseKeys = generateKeyPairSync("ed25519");
const installationKeys = generateKeyPairSync("ed25519");
const otherInstallationKeys = generateKeyPairSync("ed25519");

function thumbprint(publicKey) {
  const { crv, kty, x } = publicKey.export({ format: "jwk" });
  return createHash("sha256").update(JSON.stringify({ crv, kty, x }), "utf8").digest("base64url");
}

const configuration = {
  issuer: "https://license.projectkanban.test",
  audience: "projectkanban-entitlement",
  licenseId: "license-offline-30",
  installationId: "installation-offline-30",
  installationKeyThumbprint: thumbprint(installationKeys.publicKey),
  keys: [{ kid: "lease-key-30", use: "lease", publicKey: leaseKeys.publicKey }],
};
const claims = {
  v: 1,
  iss: configuration.issuer,
  aud: configuration.audience,
  sub: configuration.licenseId,
  installation_id: configuration.installationId,
  installation_key_id: configuration.installationKeyThumbprint,
  jti: "lease-offline-30",
  sequence: 1,
  policy_epoch: 1,
  edition: "community",
  human_seat_limit: 4,
  capabilities: [],
  iat: 1_000,
  nbf: 1_000,
  refresh_after: 2_000,
  exp: 3_000,
};
const header = { alg: "Ed25519", kid: "lease-key-30", typ: "pk-entitlement+jwt" };

function lease(overrides = {}, signingKey = leaseKeys.privateKey) {
  const encoded = [header, { ...claims, ...overrides }]
    .map(value => Buffer.from(JSON.stringify(value)).toString("base64url"));
  const input = encoded.join(".");
  return `${input}.${sign(null, Buffer.from(input), signingKey).toString("base64url")}`;
}

const providerFor = (keys = installationKeys) => challenge => ({
  publicKey: keys.publicKey,
  signature: sign(null, challenge, keys.privateKey),
});

function clockSequence(...values) {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)];
}

test("reports Current and Grace only after fresh proof", async () => {
  assert.equal((await reportEntitlementOffline(lease(), configuration, () => 1_500, providerFor())).state, "Current");
  assert.equal((await reportEntitlementOffline(lease(), configuration, () => 2_500, providerFor())).state, "Grace");
});

test("returns an existing Restricted reason and skips possession", async () => {
  let calls = 0;
  const provider = challenge => { calls += 1; return providerFor()(challenge); };
  const signed = lease();
  const pieces = signed.split(".");
  const alteredSignature = Buffer.from(pieces[2], "base64url");
  alteredSignature[0] ^= 1;
  const altered = `${pieces[0]}.${pieces[1]}.${alteredSignature.toString("base64url")}`;
  const revokedKey = Object.assign(Object.create({ revoked: true }), configuration.keys[0]);
  for (const [token, config, now, reason] of [
    [altered, configuration, 1_500, "invalid-signature"],
    [lease({ installation_id: "other" }), configuration, 1_500, "binding-mismatch"],
    [lease(), { ...configuration, keys: [revokedKey] }, 1_500, "revoked-signing-key"],
    [lease(), configuration, 3_000, "expired"],
  ]) assert.deepEqual(await reportEntitlementOffline(token, config, () => now, provider), {
    state: "Restricted", reason,
  });
  assert.equal(calls, 0);
});

test("collapses missing, unavailable, and wrong possession keys to a stable reason", async () => {
  for (const provider of [
    undefined,
    () => { throw new Error("operator credential detail"); },
    providerFor(otherInstallationKeys),
  ]) assert.deepEqual(await reportEntitlementOffline(lease(), configuration, () => 1_500, provider), {
    state: "Restricted", reason: "possession-failed",
  });
});

test("rechecks exact refresh and exclusive expiry boundaries after proof", async () => {
  for (const [boundary, state, reason] of [
    [2_000, "Grace", "renewal-due"],
    [3_000, "Restricted", "expired"],
  ]) {
    let now = boundary - 1;
    const report = await reportEntitlementOffline(lease(), configuration, () => now, async challenge => {
      await Promise.resolve();
      now = boundary;
      return providerFor()(challenge);
    });
    assert.equal(report.state, state);
    assert.equal(report.reason, reason);
    if (state === "Restricted") assert.deepEqual(report, { state, reason });
    else assert.equal(report.timing.now, boundary);
  }
});

test("rejects invalid clocks before and after proof", async () => {
  for (const value of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal((await reportEntitlementOffline(lease(), configuration, () => value, providerFor())).reason, "invalid-timing");
    assert.equal((await reportEntitlementOffline(
      lease(), configuration, clockSequence(1_500, value), providerFor(),
    )).reason, "invalid-timing");
  }
  assert.equal((await reportEntitlementOffline(lease(), configuration, () => { throw Error("clock"); }, providerFor())).reason, "invalid-timing");
  let clockCalls = 0;
  assert.equal((await reportEntitlementOffline(lease(), configuration, () => {
    if (clockCalls++ === 0) return 1_500;
    throw Error("post-proof clock");
  }, providerFor())).reason, "invalid-timing");
});

test("floors small backward jumps and rejects jumps greater than five minutes", async () => {
  const accepted = await reportEntitlementOffline(
    lease(), configuration, clockSequence(1_500, 1_200), providerFor(),
  );
  assert.equal(accepted.state, "Current");
  assert.equal(accepted.timing.now, 1_500);
  assert.deepEqual(await reportEntitlementOffline(
    lease(), configuration, clockSequence(1_500, 1_199), providerFor(),
  ), { state: "Restricted", reason: "clock-rollback" });
});

test("snapshots mutable trust configuration before the first await", async () => {
  const mutable = { ...configuration, keys: configuration.keys.map(key => ({ ...key })) };
  const original = lease();
  const report = await reportEntitlementOffline(original, mutable, () => 1_500, async challenge => {
    mutable.issuer = "changed";
    mutable.installationId = "changed";
    mutable.installationKeyThumbprint = thumbprint(otherInstallationKeys.publicKey);
    mutable.keys[0].kid = "changed";
    mutable.keys[0].revoked = true;
    await Promise.resolve();
    return providerFor()(challenge);
  });
  assert.equal(report.state, "Current");
  assert.equal(report.reason, "current");
});

test("successful proof returns sanitized state for the original lease", async () => {
  const token = lease();
  const report = await reportEntitlementOffline(token, configuration, clockSequence(1_500, 1_501), providerFor());
  const serialized = JSON.stringify(report);
  assert.deepEqual(Object.keys(report).sort(), ["reason", "state", "timing"]);
  assert.equal(serialized.includes(token), false);
  assert.equal(serialized.includes(configuration.installationId), false);
  assert.equal(serialized.includes(configuration.installationKeyThumbprint), false);
});
