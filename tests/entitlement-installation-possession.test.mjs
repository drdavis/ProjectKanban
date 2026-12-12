import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { reportEntitlementInstallationPossession } from "../lib/entitlement-installation-possession.ts";

const installation = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");

function thumbprint(publicKey) {
  const { crv, kty, x } = publicKey.export({ format: "jwk" });
  return createHash("sha256")
    .update(JSON.stringify({ crv, kty, x }), "utf8")
    .digest("base64url");
}

const binding = {
  installationId: "installation-28",
  installationKeyThumbprint: thumbprint(installation.publicKey),
};
const providerFor = (keys = installation) => challenge => ({
  publicKey: keys.publicKey,
  signature: sign(null, challenge, keys.privateKey),
});

test("verifies a fresh proof and returns only a sanitized point-in-time report", async () => {
  const report = await reportEntitlementInstallationPossession(binding, providerFor());
  assert.deepEqual(report, { verified: true, reason: "verified" });
  assert.deepEqual(Object.keys(report).sort(), ["reason", "verified"]);
  assert.equal(JSON.stringify(report).includes(binding.installationId), false);
  assert.equal(JSON.stringify(report).includes(binding.installationKeyThumbprint), false);
});

test("reports missing, rejected, and malformed provider results without provider errors", async () => {
  assert.deepEqual(await reportEntitlementInstallationPossession(binding), {
    verified: false, reason: "provider-missing",
  });
  for (const provider of [
    () => { throw new Error("operator secret text"); },
    async () => { throw new Error("async operator secret text"); },
    () => undefined,
  ]) {
    const report = await reportEntitlementInstallationPossession(binding, provider);
    assert.deepEqual(report, { verified: false, reason: "provider-unavailable" });
    assert.equal(JSON.stringify(report).includes("secret"), false);
  }
});

test("independently rejects the wrong key, non-Ed25519 keys, and private keys", async () => {
  assert.equal((await reportEntitlementInstallationPossession(binding, providerFor(other))).reason, "wrong-thumbprint");

  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const invalidProviders = [
    challenge => ({ publicKey: rsa.publicKey, signature: sign("sha256", challenge, rsa.privateKey) }),
    challenge => ({ publicKey: installation.privateKey, signature: sign(null, challenge, installation.privateKey) }),
    () => ({ publicKey: {}, signature: Buffer.alloc(64) }),
  ];
  for (const provider of invalidProviders) {
    assert.equal((await reportEntitlementInstallationPossession(binding, provider)).reason, "invalid-key");
  }
});

test("rejects malformed and incorrect signatures", async () => {
  for (const signature of [Buffer.alloc(0), Buffer.alloc(63), Buffer.alloc(65), "not-bytes"]) {
    const report = await reportEntitlementInstallationPossession(binding, () => ({
      publicKey: installation.publicKey,
      signature,
    }));
    assert.equal(report.reason, "bad-signature");
  }
  const report = await reportEntitlementInstallationPossession(binding, () => ({
    publicKey: installation.publicKey,
    signature: Buffer.alloc(64),
  }));
  assert.equal(report.reason, "bad-signature");
});

test("verifies the same public bytes it used to compute the thumbprint", async () => {
  const alternate = generateKeyPairSync("ed25519");
  const report = await reportEntitlementInstallationPossession(binding, challenge => {
    // The supplied object exposes the enrolled key's JWK but holds a different native key.
    Object.defineProperty(alternate.publicKey, "export", {
      value: () => installation.publicKey.export({ format: "jwk" }),
    });
    return {
      publicKey: alternate.publicKey,
      signature: sign(null, challenge, alternate.privateKey),
    };
  });
  assert.deepEqual(report, { verified: false, reason: "bad-signature" });
});

test("a proof copied from one invocation cannot satisfy a fresh challenge", async () => {
  let copiedProof;
  assert.equal((await reportEntitlementInstallationPossession(binding, challenge => {
    copiedProof = providerFor()(challenge);
    return copiedProof;
  })).reason, "verified");
  assert.equal((await reportEntitlementInstallationPossession(binding, () => copiedProof)).reason, "bad-signature");
});

test("snapshots the installation binding before awaiting the provider", async () => {
  const mutable = { ...binding };
  const report = await reportEntitlementInstallationPossession(mutable, async challenge => {
    mutable.installationId = "changed-after-call";
    mutable.installationKeyThumbprint = thumbprint(other.publicKey);
    await Promise.resolve();
    return providerFor()(challenge);
  });
  assert.deepEqual(report, { verified: true, reason: "verified" });
});

test("a provider cannot mutate the verifier's original challenge", async () => {
  const report = await reportEntitlementInstallationPossession(binding, challenge => {
    challenge[0] ^= 1;
    return providerFor()(challenge);
  });
  assert.equal(report.reason, "bad-signature");
});

test("validates the exact expected binding and canonical RFC 7638 thumbprint", async () => {
  for (const invalid of [
    { ...binding, installationId: "" },
    { ...binding, installationId: "\uD800" },
    { ...binding, installationKeyThumbprint: "not-a-thumbprint" },
    { ...binding, installationKeyThumbprint: `${binding.installationKeyThumbprint}=` },
  ]) {
    assert.equal((await reportEntitlementInstallationPossession(invalid, providerFor())).reason, "invalid-binding");
  }
  assert.equal((await reportEntitlementInstallationPossession(
    { ...binding, installationKeyThumbprint: thumbprint(other.publicKey) },
    providerFor(),
  )).reason, "wrong-thumbprint");
});

test("bounds provider waits", { timeout: 1_000 }, async () => {
  const report = await reportEntitlementInstallationPossession(
    binding,
    () => new Promise(() => {}),
    { providerTimeoutMs: 20 },
  );
  assert.deepEqual(report, { verified: false, reason: "provider-timeout" });
});
