#!/usr/bin/env node

import { execFile } from "node:child_process";
import { createPublicKey } from "node:crypto";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { verifyEntitlementLease } from "../lib/entitlement-lease.ts";

const execFileAsync = promisify(execFile);
const GOOGLE_KMS_ORIGIN = "https://cloudkms.googleapis.com";
const KEY_VERSION_PATTERN = /^projects\/([a-z][a-z0-9-]{4,28}[a-z0-9])\/locations\/([a-z0-9-]+)\/keyRings\/([A-Za-z0-9_-]{1,63})\/cryptoKeys\/([A-Za-z0-9_-]{1,63})\/cryptoKeyVersions\/([1-9][0-9]*)$/;
const NON_PRODUCTION_MARKER = /(?:^|[-_])(dev|development|test|testing|staging|sandbox)(?:[-_]|$)/i;
const PRODUCTION_MARKER = /(?:^|[-_])(prod|production)(?:[-_]|$)/i;
const TIMES = Object.freeze({ iat: 1_700_000_000, nbf: 1_700_000_000, refresh_after: 1_700_000_060, exp: 1_700_000_120 });
const BINDING = Object.freeze({
  issuer: "https://issuer.report-only.test.invalid",
  audience: "https://audience.report-only.test.invalid",
  licenseId: "community-report-only-test.invalid",
  installationId: "installation.report-only.test.invalid",
  installationKeyThumbprint: "installation-key.report-only.test.invalid",
});

export function validateTestKeyVersion(value) {
  if (typeof value !== "string") throw new Error("invalid-test-key");
  const match = KEY_VERSION_PATTERN.exec(value);
  if (!match) throw new Error("invalid-test-key");
  const environmentNames = match.slice(1, 5);
  if (environmentNames.some(name => PRODUCTION_MARKER.test(name)) || !environmentNames.some(name => NON_PRODUCTION_MARKER.test(name))) {
    throw new Error("test-key-must-be-non-production");
  }
  return value;
}

export function kmsUrls(keyVersion) {
  validateTestKeyVersion(keyVersion);
  return {
    publicKey: `${GOOGLE_KMS_ORIGIN}/v1/${keyVersion}/publicKey`,
    asymmetricSign: `${GOOGLE_KMS_ORIGIN}/v1/${keyVersion}:asymmetricSign`,
  };
}

export async function getGcloudAccessToken() {
  try {
    const { stdout } = await execFileAsync("gcloud", ["--quiet", "auth", "print-access-token"], {
      encoding: "utf8",
      maxBuffer: 16 * 1024,
      timeout: 15_000,
      windowsHide: true,
    });
    const token = stdout.trim();
    if (!token || /\s/.test(token)) throw new Error("invalid token output");
    return token;
  } catch {
    throw new Error("gcloud-auth-failed");
  }
}

function decodeBase64(value) {
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return undefined;
  const decoded = Buffer.from(value, "base64");
  return decoded.toString("base64") === value ? decoded : undefined;
}

async function readJson(response, expectedStatus = 200) {
  if (!response || response.status !== expectedStatus) throw new Error("kms-response-rejected");
  const contentType = response.headers?.get?.("content-type") ?? "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) throw new Error("kms-response-rejected");
  try {
    return await response.json();
  } catch {
    throw new Error("kms-response-rejected");
  }
}

async function kmsFetch(fetchImpl, url, token, init = {}) {
  try {
    return await fetchImpl(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error("kms-transport-failed");
  }
}

function claims() {
  return {
    v: 1, iss: BINDING.issuer, aud: BINDING.audience, sub: BINDING.licenseId,
    installation_id: BINDING.installationId, installation_key_id: BINDING.installationKeyThumbprint,
    jti: "lease.report-only.test.invalid", sequence: 1, policy_epoch: 1, edition: "community",
    human_seat_limit: 4, capabilities: [], ...TIMES,
  };
}

export async function runManagedSignerProbe({ keyVersion, testKey, fetchImpl = globalThis.fetch, accessTokenProvider = getGcloudAccessToken } = {}) {
  const checks = { publicKey: false, signature: false, current: false, grace: false, expiry: false };
  let failure;
  try {
    if (testKey !== true) throw new Error("test-key-acknowledgement-required");
    validateTestKeyVersion(keyVersion);
    if (typeof fetchImpl !== "function" || typeof accessTokenProvider !== "function") throw new Error("invalid-probe-configuration");
    const token = await accessTokenProvider();
    if (typeof token !== "string" || !token || /\s/.test(token)) throw new Error("gcloud-auth-failed");
    const urls = kmsUrls(keyVersion);

    const publicPayload = await readJson(await kmsFetch(fetchImpl, urls.publicKey, token, { method: "GET" }));
    if (!publicPayload || typeof publicPayload !== "object" || Array.isArray(publicPayload)
      || publicPayload.algorithm !== "EC_SIGN_ED25519" || typeof publicPayload.pem !== "string"
      || ("name" in publicPayload && publicPayload.name !== keyVersion)) throw new Error("public-key-response-rejected");
    let publicKey;
    try {
      publicKey = createPublicKey(publicPayload.pem);
    } catch {
      throw new Error("public-key-response-rejected");
    }
    if (publicKey.type !== "public" || publicKey.asymmetricKeyType !== "ed25519") throw new Error("public-key-response-rejected");
    checks.publicKey = true;

    const header = Buffer.from(JSON.stringify({ alg: "Ed25519", kid: keyVersion, typ: "pk-entitlement+jwt" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify(claims())).toString("base64url");
    const signingInput = `${header}.${payload}`;
    const signPayload = await readJson(await kmsFetch(fetchImpl, urls.asymmetricSign, token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: Buffer.from(signingInput).toString("base64") }),
    }));
    if (!signPayload || typeof signPayload !== "object" || Array.isArray(signPayload)) throw new Error("signature-response-rejected");
    const signature = decodeBase64(signPayload.signature);
    if (!signature || signature.length !== 64) throw new Error("signature-response-rejected");
    const lease = `${signingInput}.${signature.toString("base64url")}`;
    const configuration = { ...BINDING, keys: [{ kid: keyVersion, publicKey }] };
    const reports = await Promise.all([
      verifyEntitlementLease(lease, configuration, () => TIMES.refresh_after - 1),
      verifyEntitlementLease(lease, configuration, () => TIMES.refresh_after),
      verifyEntitlementLease(lease, configuration, () => TIMES.exp),
    ]);
    checks.signature = reports.every(report => report.reason !== "invalid-signature");
    checks.current = reports[0].state === "Current";
    checks.grace = reports[1].state === "Grace";
    checks.expiry = reports[2].state === "Restricted" && reports[2].reason === "expired";
    if (!Object.values(checks).every(Boolean)) throw new Error("offline-verification-failed");
  } catch (error) {
    const allowed = new Set(["invalid-test-key", "test-key-must-be-non-production", "test-key-acknowledgement-required", "invalid-probe-configuration", "gcloud-auth-failed", "kms-transport-failed", "kms-response-rejected", "public-key-response-rejected", "signature-response-rejected", "offline-verification-failed"]);
    failure = allowed.has(error?.message) ? error.message : "probe-failed";
  }
  return failure ? { ok: false, checks, failure } : { ok: true, checks };
}

function parseCli(argv) {
  if (argv.length !== 2 || argv[0] !== "--test-key") throw new Error("usage");
  return { testKey: true, keyVersion: argv[1] };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  let options;
  try {
    options = parseCli(process.argv.slice(2));
  } catch {
    console.error("Usage: node scripts/verify-managed-signer.mjs --test-key projects/DEV_PROJECT/locations/LOCATION/keyRings/RING/cryptoKeys/KEY/cryptoKeyVersions/VERSION");
    process.exitCode = 2;
  }
  if (options) {
    const result = await runManagedSignerProbe(options);
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 1;
  }
}
