import assert from "node:assert/strict";
import { generateKeyPairSync, sign as signBytes } from "node:crypto";
import { test } from "node:test";
import { verifyEntitlementStatus } from "../lib/entitlement-status.ts";

const statusKey = generateKeyPairSync("ed25519");
const otherKey = generateKeyPairSync("ed25519");
const challenge = Buffer.alloc(32, 7).toString("base64url");
const config = {
  issuer: "https://license.projectkanban.test",
  audience: "projectkanban-entitlement-status",
  licenseId: "license-1",
  installationId: "installation-1",
  installationKeyThumbprint: "thumbprint-1",
  currentPolicyEpoch: 4,
  expectedChallenge: { value: challenge, issuedAt: 1_000, expiresAt: 1_300 },
  keys: [{ kid: "status-key-1", use: "status", publicKey: statusKey.publicKey, validFromIat: 900, validUntilIat: 2_000 }],
};
const claims = {
  v: 1, iss: config.issuer, aud: config.audience, sub: config.licenseId,
  installation_id: config.installationId, installation_key_id: config.installationKeyThumbprint,
  challenge, challenge_issued_at: 1_000, challenge_expires_at: 1_300,
  iat: 1_100, policy_epoch: 5, operation: "revoke_lease", lease_id: "lease-7",
};
const header = { alg: "Ed25519", kid: "status-key-1", typ: "pk-entitlement-status+jwt" };

function signRaw(payloadText, headerText = JSON.stringify(header), key = statusKey.privateKey) {
  const input = [headerText, payloadText].map(value => Buffer.from(value).toString("base64url")).join(".");
  return `${input}.${signBytes(null, Buffer.from(input), key).toString("base64url")}`;
}
const sign = (payload = claims, protectedHeader = header, key = statusKey.privateKey) =>
  signRaw(JSON.stringify(payload), JSON.stringify(protectedHeader), key);

test("verifies every bounded status operation without granting rights", async () => {
  const cases = [
    ["revoke_lease", { lease_id: "lease-7" }, { type: "revoke-lease", leaseId: "lease-7" }],
    ["revoke_license", {}, { type: "revoke-license" }],
    ["revoke_installation", {}, { type: "revoke-installation" }],
    ["reinstate_license", {}, { type: "reinstate-license" }],
    ["reinstate_installation", {}, { type: "reinstate-installation" }],
  ];
  for (const [operation, extra, expected] of cases) {
    const report = await verifyEntitlementStatus(sign({ ...claims, lease_id: undefined, operation, ...extra }), config, () => 1_150);
    assert.deepEqual(report, { valid: true, reason: "verified", policyEpoch: 5, issuedAt: 1_100, operation: expected });
    assert.equal("state" in report, false);
    assert.equal("capabilities" in report, false);
  }
});

test("pins status Ed25519 headers, key use, signature, and key lifecycle", async () => {
  for (const field of ["validFromIat", "validUntilIat"]) {
    const keys = [{ ...config.keys[0], [field]: undefined }];
    assert.equal((await verifyEntitlementStatus(sign(), { ...config, keys }, () => 1_150)).reason, "invalid-signing-key");
  }
  assert.equal((await verifyEntitlementStatus(sign(claims, { ...header, alg: "EdDSA" }), config, () => 1_150)).reason, "invalid-header");
  assert.equal((await verifyEntitlementStatus(sign(claims, { ...header, typ: "JWT" }), config, () => 1_150)).reason, "invalid-header");
  assert.equal((await verifyEntitlementStatus(sign(claims, { ...header, kid: "unknown" }), config, () => 1_150)).reason, "unknown-signing-key");
  assert.equal((await verifyEntitlementStatus(sign(), { ...config, keys: [{ ...config.keys[0], use: "lease" }] }, () => 1_150)).reason, "invalid-signing-key");
  assert.equal((await verifyEntitlementStatus(sign(), { ...config, keys: [{ ...config.keys[0], revoked: true }] }, () => 1_150)).reason, "revoked-signing-key");
  assert.equal((await verifyEntitlementStatus(sign(claims, header, otherKey.privateKey), config, () => 1_150)).reason, "invalid-signature");
  assert.equal((await verifyEntitlementStatus(sign(), { ...config, keys: [{ ...config.keys[0], validUntilIat: 1_100 }] }, () => 1_150)).reason, "signing-key-not-valid-at-issuance");
});

test("requires exact bindings and a fresh exact challenge", async () => {
  for (const field of ["iss", "aud", "sub", "installation_id", "installation_key_id"]) {
    assert.equal((await verifyEntitlementStatus(sign({ ...claims, [field]: "wrong" }), config, () => 1_150)).reason, "binding-mismatch");
  }
  for (const changed of [
    { challenge: Buffer.alloc(32, 8).toString("base64url") },
    { challenge_issued_at: 999 },
    { challenge_expires_at: 1_299 },
  ]) assert.equal((await verifyEntitlementStatus(sign({ ...claims, ...changed }), config, () => 1_150)).reason, "wrong-challenge");
  assert.equal((await verifyEntitlementStatus(sign(), config, () => 999)).reason, "challenge-not-yet-valid");
  assert.equal((await verifyEntitlementStatus(sign(), config, () => 1_300)).reason, "challenge-expired");
  assert.equal((await verifyEntitlementStatus(sign(), { ...config, expectedChallenge: { ...config.expectedChallenge, expiresAt: 1_301 } }, () => 1_150)).reason, "invalid-challenge");
});

test("rejects stale epochs and never permits lease reinstatement", async () => {
  assert.equal((await verifyEntitlementStatus(sign({ ...claims, policy_epoch: 3 }), config, () => 1_150)).reason, "stale-policy-epoch");
  assert.equal((await verifyEntitlementStatus(sign({ ...claims, operation: "revoke_license", policy_epoch: 4, lease_id: undefined }), config, () => 1_150)).reason, "verified");
  assert.equal((await verifyEntitlementStatus(sign({ ...claims, operation: "reinstate_license", policy_epoch: 4, lease_id: undefined }), config, () => 1_150)).reason, "stale-policy-epoch");
  assert.equal((await verifyEntitlementStatus(sign({ ...claims, operation: "reinstate_lease" }), config, () => 1_150)).reason, "invalid-claims");
});

test("rejects malformed clocks, strict claims, duplicates, size, and ambiguity", async () => {
  assert.equal((await verifyEntitlementStatus(sign({ ...claims, extra: true }), config, () => 1_150)).reason, "invalid-claims");
  assert.equal((await verifyEntitlementStatus(sign({ ...claims, operation: "revoke_license" }), config, () => 1_150)).reason, "invalid-claims");
  const duplicate = JSON.stringify(claims).replace('"v":1', '"v":1,"\\u0076":1');
  assert.equal((await verifyEntitlementStatus(signRaw(duplicate), config, () => 1_150)).reason, "malformed-token");
  assert.equal((await verifyEntitlementStatus("a".repeat(16 * 1024 + 1), config, () => 1_150)).reason, "token-too-large");
  assert.equal((await verifyEntitlementStatus(sign(), { ...config, keys: [config.keys[0], config.keys[0]] }, () => 1_150)).reason, "invalid-signing-key");
  assert.equal((await verifyEntitlementStatus(sign(), config, () => Number.NaN)).reason, "invalid-timing");
  assert.equal((await verifyEntitlementStatus(sign({ ...claims, iat: 1_151 }), config, () => 1_150)).reason, "invalid-timing");
});

test("snapshots trusted input before signature verification awaits", async () => {
  const mutable = { ...config, expectedChallenge: { ...config.expectedChallenge }, keys: [...config.keys] };
  const promise = verifyEntitlementStatus(sign(), mutable, () => 1_150);
  mutable.issuer = "changed";
  mutable.expectedChallenge.value = Buffer.alloc(32, 9).toString("base64url");
  mutable.keys.length = 0;
  assert.equal((await promise).reason, "verified");
});
