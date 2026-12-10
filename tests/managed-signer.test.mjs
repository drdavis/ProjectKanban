import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { kmsUrls, runManagedSignerProbe } from "../scripts/verify-managed-signer.mjs";

const keyVersion = "projects/projectkanban-dev/locations/us-central1/keyRings/lease-test/cryptoKeys/community-test/cryptoKeyVersions/1";
const urls = kmsUrls(keyVersion);
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const pem = publicKey.export({ type: "spki", format: "pem" });
const jsonResponse = body => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

function protocolMock({ algorithm = "EC_SIGN_ED25519", alterSignature = false, signingVersion = keyVersion } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url === urls.publicKey) return jsonResponse({ name: keyVersion, algorithm, pem });
    assert.equal(url, urls.asymmetricSign);
    const body = JSON.parse(init.body);
    assert.deepEqual(Object.keys(body), ["data"]);
    const raw = Buffer.from(body.data, "base64");
    assert.equal(raw.toString("base64"), body.data);
    const signature = sign(null, raw, privateKey);
    if (alterSignature) signature[0] ^= 1;
    return jsonResponse({ name: signingVersion, signature: signature.toString("base64") });
  };
  return { calls, fetchImpl };
}

test("uses the fixed provider URL and raw base64 signing input", async () => {
  const mock = protocolMock();
  const result = await runManagedSignerProbe({ keyVersion, testKey: true, fetchImpl: mock.fetchImpl, accessTokenProvider: async () => "fixture-token" });
  assert.deepEqual(result, { ok: true, checks: { publicKey: true, signature: true, current: true, grace: true, expiry: true } });
  assert.deepEqual(mock.calls.map(call => call.url), [
    `https://cloudkms.googleapis.com/v1/${keyVersion}/publicKey`,
    `https://cloudkms.googleapis.com/v1/${keyVersion}:asymmetricSign`,
  ]);
  assert.equal(mock.calls[0].init.redirect, "error");
  assert.equal(mock.calls[1].init.method, "POST");
  assert.equal(mock.calls[1].init.headers.Authorization, "Bearer fixture-token");
  assert.equal("digest" in JSON.parse(mock.calls[1].init.body), false);
  assert.equal(JSON.stringify(result).includes("fixture-token"), false);
  assert.equal(JSON.stringify(result).includes("BEGIN PUBLIC KEY"), false);
});

test("rejects the wrong KMS algorithm", async () => {
  const mock = protocolMock({ algorithm: "EC_SIGN_P256_SHA256" });
  const result = await runManagedSignerProbe({ keyVersion, testKey: true, fetchImpl: mock.fetchImpl, accessTokenProvider: async () => "token" });
  assert.deepEqual(result, { ok: false, checks: { publicKey: false, signature: false, current: false, grace: false, expiry: false }, failure: "public-key-response-rejected" });
});

test("reports an invalid signature without returning lease material", async () => {
  const mock = protocolMock({ alterSignature: true });
  const result = await runManagedSignerProbe({ keyVersion, testKey: true, fetchImpl: mock.fetchImpl, accessTokenProvider: async () => "token" });
  assert.equal(result.ok, false);
  assert.equal(result.failure, "offline-verification-failed");
  assert.equal(result.checks.signature, false);
  assert.deepEqual(Object.keys(result).sort(), ["checks", "failure", "ok"]);
});

test("sanitizes transport failures", async () => {
  const secret = "should-never-escape";
  const result = await runManagedSignerProbe({
    keyVersion, testKey: true, accessTokenProvider: async () => secret,
    fetchImpl: async () => { throw new Error(`network failed with ${secret}`); },
  });
  assert.deepEqual(result, { ok: false, checks: { publicKey: false, signature: false, current: false, grace: false, expiry: false }, failure: "kms-transport-failed" });
  assert.equal(JSON.stringify(result).includes(secret), false);
});

test("requires an explicit key version and a test-key acknowledgement", async () => {
  const fetchImpl = async () => { throw new Error("must not fetch"); };
  assert.equal((await runManagedSignerProbe({ keyVersion, fetchImpl })).failure, "test-key-acknowledgement-required");
  assert.equal((await runManagedSignerProbe({ keyVersion: "projects/guessed", testKey: true, fetchImpl })).failure, "invalid-test-key");
});

test("rejects a signing result from a different key version", async () => {
  const mock = protocolMock({ signingVersion: keyVersion.replace(/1$/, "2") });
  const result = await runManagedSignerProbe({
    keyVersion, testKey: true, fetchImpl: mock.fetchImpl, accessTokenProvider: async () => "fixture-token",
  });
  assert.equal(result.failure, "signature-response-rejected");
  assert.equal(result.checks.signature, false);
});
