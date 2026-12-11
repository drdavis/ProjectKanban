import assert from "node:assert/strict";
import { generateKeyPairSync, sign as signBytes } from "node:crypto";
import { test } from "node:test";
import { verifyEntitlementKeyManifest } from "../lib/entitlement-key-manifest.ts";
import { verifyEntitlementLease } from "../lib/entitlement-lease.ts";

const root = generateKeyPairSync("ed25519");
const otherRoot = generateKeyPairSync("ed25519");
const lease = generateKeyPairSync("ed25519");
const status = generateKeyPairSync("ed25519");
const publicJwk = key => key.export({ format: "jwk" });
const config = {
  issuer: "https://license.projectkanban.test",
  audience: "projectkanban-entitlement-keys",
  root: { kid: "offline-root-1", publicKey: root.publicKey },
};
const keyEntry = (kid, key, use, overrides = {}) => ({
  kid, kty: "OKP", crv: "Ed25519", x: publicJwk(key).x, use,
  valid_from: 900, valid_until: 4_000, revoked: false, ...overrides,
});
const payload = {
  v: 1, iss: config.issuer, aud: config.audience, version: 1, iat: 1_000,
  keys: [keyEntry("lease-1", lease.publicKey, "lease"), keyEntry("status-1", status.publicKey, "status")],
};
const header = { alg: "Ed25519", kid: config.root.kid, typ: "pk-entitlement-keys+jwt" };

function signRaw(payloadText, headerText = JSON.stringify(header), privateKey = root.privateKey) {
  const input = [headerText, payloadText].map(value => Buffer.from(value).toString("base64url")).join(".");
  return `${input}.${signBytes(null, Buffer.from(input), privateKey).toString("base64url")}`;
}
const sign = (value = payload, protectedHeader = header, privateKey = root.privateKey) =>
  signRaw(JSON.stringify(value), JSON.stringify(protectedHeader), privateKey);

test("accepts staged lease and status keys and preserves report-only metadata", async () => {
  const report = await verifyEntitlementKeyManifest(sign(), config);
  assert.equal(report.valid, true);
  assert.equal(report.reason, "valid");
  assert.equal(report.checkpoint.version, 1);
  assert.match(report.checkpoint.digest, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(report.leaseKeys.map(({ kid, validFromIat, validUntilIat, revoked }) => ({ kid, validFromIat, validUntilIat, revoked })), [
    { kid: "lease-1", validFromIat: 900, validUntilIat: 4_000, revoked: false },
  ]);
  assert.equal(report.statusKeys[0].kid, "status-1");
  assert.equal(report.statusKeys[0].use, "status");
  assert.equal(report.leaseKeys[0].use, "lease");
});

test("rejects wrong trust root, audience, tampering, and non-profile headers", async () => {
  assert.equal((await verifyEntitlementKeyManifest(sign(payload, header, otherRoot.privateKey), config)).reason, "invalid-signature");
  assert.equal((await verifyEntitlementKeyManifest(sign({ ...payload, aud: "wrong" }), config)).reason, "binding-mismatch");
  const token = sign();
  const parts = token.split(".");
  const signature = Buffer.from(parts[2], "base64url"); signature[0] ^= 1;
  assert.equal((await verifyEntitlementKeyManifest(`${parts[0]}.${parts[1]}.${signature.toString("base64url")}`, config)).reason, "invalid-signature");
  for (const bad of [{ ...header, alg: "EdDSA" }, { ...header, typ: "JWT" }, { ...header, extra: true }, { ...header, kid: "other" }]) {
    assert.equal((await verifyEntitlementKeyManifest(sign(payload, bad), config)).reason, "invalid-header");
  }
  assert.equal((await verifyEntitlementKeyManifest(sign(), { ...config, root: { ...config.root, publicKey: root.privateKey } })).reason, "invalid-root-key");
});

test("rejects duplicate properties, IDs, material aliases, root reuse, and extra fields", async () => {
  const duplicateTop = JSON.stringify(payload).replace('"v":1', '"v":1,"\\u0076":1');
  const duplicateNested = JSON.stringify(payload).replace('"kid":"lease-1"', '"kid":"lease-1","\\u006bid":"lease-1"');
  assert.equal((await verifyEntitlementKeyManifest(signRaw(duplicateTop), config)).reason, "malformed-token");
  assert.equal((await verifyEntitlementKeyManifest(signRaw(duplicateNested), config)).reason, "malformed-token");
  assert.equal((await verifyEntitlementKeyManifest(sign({ ...payload, keys: [...payload.keys, keyEntry("lease-1", generateKeyPairSync("ed25519").publicKey, "lease")] }), config)).reason, "duplicate-key-id");
  assert.equal((await verifyEntitlementKeyManifest(sign({ ...payload, keys: [...payload.keys, keyEntry("alias", lease.publicKey, "status")] }), config)).reason, "duplicate-key-material");
  assert.equal((await verifyEntitlementKeyManifest(sign({ ...payload, keys: [keyEntry("root-alias", root.publicKey, "lease")] }), config)).reason, "root-key-reuse");
  assert.equal((await verifyEntitlementKeyManifest(sign({ ...payload, extra: true }), config)).reason, "invalid-manifest");
  assert.equal((await verifyEntitlementKeyManifest(sign({ ...payload, keys: [{ ...payload.keys[0], use: "both" }] }), config)).reason, "invalid-manifest");
});

test("checkpoint rejects rollback and conflict but permits exact replay", async () => {
  const token = sign();
  const first = await verifyEntitlementKeyManifest(token, config);
  assert.equal((await verifyEntitlementKeyManifest(token, { ...config, checkpoint: { version: 1 } })).reason, "invalid-checkpoint");
  assert.equal((await verifyEntitlementKeyManifest(token, { ...config, checkpoint: first.checkpoint })).reason, "valid");
  assert.equal((await verifyEntitlementKeyManifest(sign({ ...payload, version: 2 }), { ...config, checkpoint: first.checkpoint })).reason, "valid");
  assert.equal((await verifyEntitlementKeyManifest(token, { ...config, checkpoint: { ...first.checkpoint, version: 2 } })).reason, "version-rollback");
  assert.equal((await verifyEntitlementKeyManifest(sign({ ...payload, iat: 1_001 }), { ...config, checkpoint: first.checkpoint })).reason, "version-conflict");
});

test("returns revoked and retiring keys, which the lease verifier enforces", async () => {
  const staged = { ...payload, keys: [
    keyEntry("lease-1", lease.publicKey, "lease", { valid_until: 1_500 }),
    keyEntry("status-1", status.publicKey, "status", { revoked: true }),
  ] };
  const report = await verifyEntitlementKeyManifest(sign(staged), config);
  assert.equal(report.leaseKeys[0].validUntilIat, 1_500);
  assert.equal(report.statusKeys[0].revoked, true);

  const leaseConfig = {
    issuer: config.issuer, audience: "projectkanban-entitlement", licenseId: "license-1",
    installationId: "installation-1", installationKeyThumbprint: "thumbprint-1", keys: report.leaseKeys,
  };
  const claims = {
    v: 1, iss: leaseConfig.issuer, aud: leaseConfig.audience, sub: leaseConfig.licenseId,
    installation_id: leaseConfig.installationId, installation_key_id: leaseConfig.installationKeyThumbprint,
    jti: "lease-jti", sequence: 1, policy_epoch: 1, edition: "community", human_seat_limit: 4,
    capabilities: [], iat: 1_000, nbf: 1_000, refresh_after: 2_000, exp: 3_000,
  };
  const leaseHeader = { alg: "Ed25519", kid: "lease-1", typ: "pk-entitlement+jwt" };
  const leaseToken = signRaw(JSON.stringify(claims), JSON.stringify(leaseHeader), lease.privateKey);
  assert.equal((await verifyEntitlementLease(leaseToken, leaseConfig, () => 1_100)).state, "Current");
  const retiredLease = signRaw(JSON.stringify({ ...claims, iat: 1_500, nbf: 1_500 }), JSON.stringify(leaseHeader), lease.privateKey);
  assert.equal((await verifyEntitlementLease(retiredLease, leaseConfig, () => 1_600)).reason, "signing-key-not-valid-at-issuance");

  const statusSignedLease = signRaw(JSON.stringify(claims), JSON.stringify({ ...leaseHeader, kid: "status-1" }), status.privateKey);
  const wrongUse = { ...leaseConfig, keys: [{ ...report.statusKeys[0], revoked: false }] };
  assert.equal((await verifyEntitlementLease(statusSignedLease, wrongUse, () => 1_100)).reason, "invalid-signing-key");

  const revoked = await verifyEntitlementKeyManifest(sign({ ...payload, keys: [keyEntry("lease-1", lease.publicKey, "lease", { revoked: true })] }), config);
  assert.equal((await verifyEntitlementLease(leaseToken, { ...leaseConfig, keys: revoked.leaseKeys }, () => 1_100)).reason, "revoked-signing-key");
});

test("caps bytes and key count and validates key bounds", async () => {
  assert.equal((await verifyEntitlementKeyManifest("a".repeat(64 * 1024 + 1), config)).reason, "token-too-large");
  const tooMany = Array.from({ length: 65 }, (_, index) => keyEntry(`key-${index}`, generateKeyPairSync("ed25519").publicKey, "lease"));
  assert.equal((await verifyEntitlementKeyManifest(sign({ ...payload, keys: tooMany }), config)).reason, "invalid-manifest");
  assert.equal((await verifyEntitlementKeyManifest(sign({ ...payload, keys: [{ ...payload.keys[0], valid_until: 900 }] }), config)).reason, "invalid-key");
});
