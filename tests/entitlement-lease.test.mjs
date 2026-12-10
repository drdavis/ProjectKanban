import assert from "node:assert/strict";
import { generateKeyPairSync, sign as signBytes } from "node:crypto";
import { test } from "node:test";
import { verifyEntitlementLease } from "../lib/entitlement-lease.ts";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const config = {
  issuer: "https://license.projectkanban.test",
  audience: "projectkanban-entitlement",
  licenseId: "license-1",
  installationId: "installation-1",
  installationKeyThumbprint: "thumbprint-1",
  keys: [{ kid: "lease-key-1", publicKey }],
};
const baseClaims = {
  v: 1,
  iss: config.issuer,
  aud: config.audience,
  sub: config.licenseId,
  installation_id: config.installationId,
  installation_key_id: config.installationKeyThumbprint,
  jti: "lease-1",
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

const protectedHeader = { alg: "Ed25519", kid: "lease-key-1", typ: "pk-entitlement+jwt" };

function signRaw(payload, header = JSON.stringify(protectedHeader), signingKey = privateKey) {
  const signingInput = [header, payload].map(text => Buffer.from(text).toString("base64url")).join(".");
  return `${signingInput}.${signBytes(null, Buffer.from(signingInput), signingKey).toString("base64url")}`;
}

function sign(claims = baseClaims, header = protectedHeader) {
  return signRaw(JSON.stringify(claims), JSON.stringify(header));
}

test("reports Current, Grace, and the exclusive hard expiry boundary", async () => {
  const token = sign();
  assert.equal((await verifyEntitlementLease(token, config, () => 1_999)).state, "Current");
  assert.deepEqual(await verifyEntitlementLease(token, config, () => 2_000), {
    state: "Grace",
    reason: "renewal-due",
    timing: { now: 2_000, issuedAt: 1_000, notBefore: 1_000, refreshAfter: 2_000, expiresAt: 3_000 },
  });
  assert.equal((await verifyEntitlementLease(token, config, () => 3_000)).reason, "expired");
});

test("fails closed for missing, altered, unknown-key, and revoked-key leases", async () => {
  assert.deepEqual(await verifyEntitlementLease(undefined, config, () => 1_000), { state: "Restricted", reason: "missing-token" });
  const token = sign();
  const [header, payload, rawSignature] = token.split(".");
  const signature = Buffer.from(rawSignature, "base64url");
  signature[0] ^= 1;
  const altered = [header, payload, signature.toString("base64url")].join(".");
  assert.equal((await verifyEntitlementLease(altered, config, () => 1_000)).reason, "invalid-signature");
  assert.equal((await verifyEntitlementLease(sign(baseClaims, { alg: "Ed25519", kid: "other", typ: "pk-entitlement+jwt" }), config, () => 1_000)).reason, "unknown-signing-key");
  assert.equal((await verifyEntitlementLease(token, { ...config, keys: [{ ...config.keys[0], revoked: true }] }, () => 1_000)).reason, "revoked-signing-key");
});

test("pins a plain exact protected header before signature verification", async () => {
  for (const header of [
    { alg: "Ed25519", kid: "lease-key-1", typ: "JWT" },
    { alg: "Ed25519", kid: "lease-key-1", typ: "pk-entitlement+jwt", crit: [] },
    { ...protectedHeader, alg: "EdDSA" },
    { alg: "HS256", kid: "lease-key-1", typ: "pk-entitlement+jwt" },
  ]) assert.equal((await verifyEntitlementLease(sign(baseClaims, header), config, () => 1_000)).reason, "invalid-header");
});

test("requires strict Community v1 claims and every trusted binding", async () => {
  for (const claims of [
    { ...baseClaims, human_seat_limit: 5 },
    { ...baseClaims, capabilities: ["invented-grant"] },
    { ...baseClaims, capabilities: ["x", "x"] },
    { ...baseClaims, extra: true },
    { ...baseClaims, sequence: Number.MAX_SAFE_INTEGER + 1 },
  ]) assert.equal((await verifyEntitlementLease(sign(claims), config, () => 1_000)).reason, "invalid-claims");
  for (const field of ["iss", "aud", "sub", "installation_id", "installation_key_id"]) {
    assert.equal((await verifyEntitlementLease(sign({ ...baseClaims, [field]: "wrong" }), config, () => 1_000)).reason, "binding-mismatch");
  }
});

test("rejects duplicate properties including escaped names", async () => {
  const duplicateHeader = '{"alg":"Ed25519","kid":"lease-key-1","kid":"lease-key-1","typ":"pk-entitlement+jwt"}';
  assert.equal((await verifyEntitlementLease(signRaw(JSON.stringify(baseClaims), duplicateHeader), config, () => 1_000)).reason, "malformed-token");
  const ordinary = JSON.stringify(baseClaims).replace('"v":1', '"v":1,"v":1');
  const escaped = JSON.stringify(baseClaims).replace('"v":1', '"v":1,"\\u0076":1');
  assert.equal((await verifyEntitlementLease(signRaw(ordinary), config, () => 1_000)).reason, "malformed-token");
  assert.equal((await verifyEntitlementLease(signRaw(escaped), config, () => 1_000)).reason, "malformed-token");
});

test("enforces issuance key bounds, ordering, duration, skew, and not-before", async () => {
  const token = sign();
  assert.equal((await verifyEntitlementLease(token, { ...config, keys: [{ ...config.keys[0], validFromIat: 1_001 }] }, () => 1_000)).reason, "signing-key-not-valid-at-issuance");
  assert.equal((await verifyEntitlementLease(token, { ...config, keys: [{ ...config.keys[0], validUntilIat: 1_000 }] }, () => 1_000)).reason, "signing-key-not-valid-at-issuance");
  const invalidTimings = [
    { refresh_after: 1_000 },
    { refresh_after: baseClaims.iat + 86_401, exp: baseClaims.iat + 86_402 },
    { refresh_after: 2_000, exp: 2_000 + 604_801 },
    { iat: 1_301, nbf: 1_301, refresh_after: 2_000 },
  ];
  for (const timing of invalidTimings) {
    assert.equal((await verifyEntitlementLease(sign({ ...baseClaims, ...timing }), config, () => 1_000)).reason, "invalid-timing");
  }
  assert.equal((await verifyEntitlementLease(sign({ ...baseClaims, iat: 1_300, nbf: 1_300 }), config, () => 1_000)).reason, "not-yet-valid");
});

test("caps token size and never returns token text or capabilities", async () => {
  assert.equal((await verifyEntitlementLease("a".repeat(16 * 1024 + 1), config, () => 1_000)).reason, "token-too-large");
  const report = await verifyEntitlementLease(sign(), config, () => 1_000);
  assert.equal(JSON.stringify(report).includes("lease-key-1"), false);
  assert.equal("capabilities" in report, false);
});

test("rejects ambiguous trust configuration and an unavailable report clock", async () => {
  const token = sign();
  const key = config.keys[0];
  const duplicateKey = { ...config, keys: [key, key] };
  const privateKeyOnly = { ...config, keys: [{ ...key, publicKey: privateKey }] };
  for (const invalidConfig of [duplicateKey, privateKeyOnly]) {
    assert.equal((await verifyEntitlementLease(token, invalidConfig, () => 1_000)).reason, "invalid-signing-key");
  }
  assert.deepEqual(await verifyEntitlementLease(token, config, () => { throw Error("clock unavailable"); }), {
    state: "Restricted",
    reason: "invalid-timing",
  });
});
