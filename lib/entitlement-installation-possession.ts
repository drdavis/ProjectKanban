import {
  createHash,
  randomBytes,
  verify,
  type KeyObject,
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

function isCanonicalThumbprint(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value)
    && Buffer.from(value, "base64url").length === 32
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
    if (key.type !== "public" || key.asymmetricKeyType !== "ed25519") return undefined;
    const jwk = key.export({ format: "jwk" });
    if (jwk.crv !== "Ed25519" || jwk.kty !== "OKP" || typeof jwk.x !== "string"
      || !/^[A-Za-z0-9_-]{43}$/.test(jwk.x)
      || Buffer.from(jwk.x, "base64url").length !== 32
      || Buffer.from(jwk.x, "base64url").toString("base64url") !== jwk.x) return undefined;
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

function waitForProvider(
  provider: InstallationPossessionProvider,
  challenge: Buffer,
  timeoutMs: number,
): Promise<InstallationPossessionProof | "timeout" | undefined> {
  return new Promise(resolve => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve("timeout");
      }
    }, timeoutMs);
    // Promise.resolve().then also converts a synchronous provider throw into a
    // provider failure. The copy prevents the provider changing verifier input.
    Promise.resolve().then(() => provider(Buffer.from(challenge))).then(
      proof => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(proof);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(undefined);
        }
      },
    );
  });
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
  if (typeof installationId !== "string" || installationId.length === 0
    || Buffer.byteLength(installationId, "utf8") > 4_096
    || typeof expectedThumbprint !== "string" || !isCanonicalThumbprint(expectedThumbprint)) {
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
  if (!(signature instanceof Uint8Array) || signature.byteLength !== 64) {
    return failure("bad-signature");
  }
  try {
    return verify(null, challenge, publicKey, Buffer.from(signature))
      ? { verified: true, reason: "verified" }
      : failure("bad-signature");
  } catch {
    return failure("bad-signature");
  }
}
