import {
  createHash,
  createPublicKey,
  KeyObject,
  randomBytes,
  verify,
} from "node:crypto";
import type { EntitlementLeaseConfiguration } from "./entitlement-lease.ts";

const CHALLENGE_LABEL = "ProjectKanban\u0000entitlement-installation-possession\u0000v1";
const RANDOM_BYTES = 32;
const DEFAULT_PROVIDER_TIMEOUT_MS = 1_000;
const MAX_PROVIDER_TIMEOUT_MS = 10_000;

export type InstallationPossessionBinding = Pick<
  EntitlementLeaseConfiguration,
  "installationId" | "installationKeyThumbprint"
>;

export interface InstallationPossessionProof {
  readonly publicKey: KeyObject;
  readonly signature: Uint8Array;
}

export type InstallationPossessionProvider = (
  challenge: Uint8Array,
) => InstallationPossessionProof | Promise<InstallationPossessionProof>;

export type InstallationPossessionReason =
  | "verified"
  | "provider-missing"
  | "provider-unavailable"
  | "provider-timeout"
  | "invalid-binding"
  | "invalid-key"
  | "wrong-thumbprint"
  | "bad-signature";

export interface InstallationPossessionReport {
  readonly verified: boolean;
  readonly reason: InstallationPossessionReason;
}

export interface InstallationPossessionOptions {
  readonly providerTimeoutMs?: number;
}

const failure = (reason: Exclude<InstallationPossessionReason, "verified">): InstallationPossessionReport =>
  ({ verified: false, reason });

function isCanonicalSha256(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value)
    && Buffer.from(value, "base64url").toString("base64url") === value;
}

function field(value: string | Uint8Array): Buffer {
  const bytes = typeof value === "string" ? Buffer.from(value, "utf8") : Buffer.from(value);
  const length = Buffer.allocUnsafe(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
}

function challengeFor(installationId: string, thumbprint: string): Buffer {
  // Each variable field is byte-length-prefixed; the fixed label versions and
  // separates this proof from every other signature made by the provider.
  return Buffer.concat([
    field(CHALLENGE_LABEL),
    field(installationId),
    field(thumbprint),
    field(randomBytes(RANDOM_BYTES)),
  ]);
}

function publicEd25519Jwk(key: KeyObject): { crv: "Ed25519"; kty: "OKP"; x: string } | undefined {
  try {
    if (!(key instanceof KeyObject) || key.type !== "public" || key.asymmetricKeyType !== "ed25519") return undefined;
    const jwk = key.export({ format: "jwk" });
    if (jwk.crv !== "Ed25519" || jwk.kty !== "OKP" || typeof jwk.x !== "string"
      || !isCanonicalSha256(jwk.x)) return undefined;
    return { crv: "Ed25519", kty: "OKP", x: jwk.x };
  } catch {
    return undefined;
  }
}

function thumbprintFor(jwk: { crv: "Ed25519"; kty: "OKP"; x: string }): string {
  // RFC 7638 requires the lexicographic member order crv, kty, x.
  const canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x });
  return createHash("sha256").update(canonical, "utf8").digest("base64url");
}

async function waitForProvider(
  provider: InstallationPossessionProvider,
  challenge: Buffer,
  timeoutMs: number,
): Promise<InstallationPossessionProof | "timeout" | undefined> {
  const stopAt = performance.now() + timeoutMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">(resolve => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  // The copy prevents the provider changing the verifier's challenge.
  const pending = Promise.resolve().then(() => provider(Buffer.from(challenge))).catch(() => undefined);
  try {
    const proof = await Promise.race([pending, timeout]);
    return performance.now() >= stopAt ? "timeout" : proof;
  } finally {
    clearTimeout(timer);
  }
}

/** Performs a point-in-time, report-only proof check. It grants no access. */
export async function reportEntitlementInstallationPossession(
  binding: InstallationPossessionBinding,
  provider?: InstallationPossessionProvider,
  options: InstallationPossessionOptions = {},
): Promise<InstallationPossessionReport> {
  // Snapshot all trusted binding data before the first await.
  const installationId = binding?.installationId;
  const expectedThumbprint = binding?.installationKeyThumbprint;
  if (typeof installationId !== "string" || installationId.length === 0 || !installationId.isWellFormed()
    || Buffer.byteLength(installationId, "utf8") > 4_096
    || typeof expectedThumbprint !== "string" || !isCanonicalSha256(expectedThumbprint)) {
    return failure("invalid-binding");
  }
  if (!provider) return failure("provider-missing");

  const requestedTimeout = options.providerTimeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  if (!Number.isFinite(requestedTimeout) || requestedTimeout <= 0) return failure("provider-unavailable");
  const timeoutMs = Math.min(Math.ceil(requestedTimeout), MAX_PROVIDER_TIMEOUT_MS);
  const challenge = challengeFor(installationId, expectedThumbprint);
  const proof = await waitForProvider(provider, challenge, timeoutMs);
  if (proof === "timeout") return failure("provider-timeout");
  if (!proof || typeof proof !== "object") return failure("provider-unavailable");

  let extracted: InstallationPossessionProof;
  try {
    extracted = { publicKey: proof.publicKey, signature: proof.signature };
  } catch {
    return failure("provider-unavailable");
  }
  const { publicKey, signature } = extracted;
  const jwk = publicEd25519Jwk(publicKey);
  if (!jwk) return failure("invalid-key");
  if (thumbprintFor(jwk) !== expectedThumbprint) return failure("wrong-thumbprint");
  try {
    if (!(signature instanceof Uint8Array) || signature.byteLength !== 64) return failure("bad-signature");
    // Verify with the exact public bytes that produced the accepted thumbprint.
    const verifiedKey = createPublicKey({ key: jwk, format: "jwk" });
    return verify(null, challenge, verifiedKey, Buffer.from(signature))
      ? { verified: true, reason: "verified" }
      : failure("bad-signature");
  } catch {
    return failure("bad-signature");
  }
}
