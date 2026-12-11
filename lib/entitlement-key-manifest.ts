import { createHash, createPublicKey, type KeyObject } from "node:crypto";
import { z } from "zod";
import { decodeCanonicalJson, isCanonicalBase64url, verifyEd25519CompactJws } from "./entitlement-jws.ts";
import type { LeaseVerificationKey } from "./entitlement-lease.ts";

const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_KEYS = 64;
const safeSeconds = z.number().int().nonnegative().safe();
const headerSchema = z.object({
  alg: z.literal("Ed25519"),
  kid: z.string().min(1),
  typ: z.literal("pk-entitlement-keys+jwt"),
}).strict();
const keySchema = z.object({
  kid: z.string().min(1),
  kty: z.literal("OKP"),
  crv: z.literal("Ed25519"),
  x: z.string().min(1),
  use: z.enum(["lease", "status"]),
  valid_from: safeSeconds,
  valid_until: safeSeconds,
  revoked: z.boolean(),
}).strict();
const manifestSchema = z.object({
  v: z.literal(1),
  iss: z.string().min(1),
  aud: z.string().min(1),
  version: z.number().int().positive().safe(),
  iat: safeSeconds,
  keys: z.array(keySchema).min(1).max(MAX_KEYS),
}).strict();

export type EntitlementKeyManifestReason =
  | "valid" | "token-too-large" | "malformed-token" | "invalid-header"
  | "invalid-root-key" | "invalid-signature" | "invalid-manifest" | "binding-mismatch"
  | "invalid-key" | "duplicate-key-id" | "duplicate-key-material" | "root-key-reuse"
  | "invalid-checkpoint" | "version-rollback" | "version-conflict";

export interface EntitlementManifestCheckpoint { readonly version: number; readonly digest: string }
export interface EntitlementManifestConfiguration {
  readonly issuer: string;
  readonly audience: string;
  readonly root: { readonly kid: string; readonly publicKey: KeyObject };
  readonly checkpoint?: EntitlementManifestCheckpoint;
}
export type StatusVerificationKey = Omit<LeaseVerificationKey, "use"> & { readonly use: "status" };

export interface EntitlementManifestVerification {
  readonly valid: boolean;
  readonly reason: EntitlementKeyManifestReason;
  readonly checkpoint?: EntitlementManifestCheckpoint;
  readonly issuedAt?: number;
  readonly leaseKeys: readonly LeaseVerificationKey[];
  readonly statusKeys: readonly StatusVerificationKey[];
}

const failure = (reason: EntitlementKeyManifestReason): EntitlementManifestVerification =>
  ({ valid: false, reason, leaseKeys: [], statusKeys: [] });

function rootPublicX(root: KeyObject): string | undefined {
  if (root.type !== "public" || root.asymmetricKeyType !== "ed25519") return undefined;
  try {
    const jwk = root.export({ format: "jwk" });
    return jwk.kty === "OKP" && jwk.crv === "Ed25519" && typeof jwk.x === "string" ? jwk.x : undefined;
  } catch {
    return undefined;
  }
}

export async function verifyEntitlementKeyManifest(
  token: string,
  configuration: EntitlementManifestConfiguration,
): Promise<EntitlementManifestVerification> {
  if (Buffer.byteLength(token, "utf8") > MAX_MANIFEST_BYTES) return failure("token-too-large");
  const segments = token.split(".");
  if (segments.length !== 3 || !isCanonicalBase64url(segments[2])) return failure("malformed-token");
  const decodedHeader = decodeCanonicalJson(segments[0]);
  if (decodedHeader === undefined) return failure("malformed-token");
  const header = headerSchema.safeParse(decodedHeader);
  if (!header.success || header.data.kid !== configuration.root.kid) return failure("invalid-header");
  const rootX = rootPublicX(configuration.root.publicKey);
  if (!rootX) return failure("invalid-root-key");
  if (!await verifyEd25519CompactJws(token, configuration.root.publicKey)) return failure("invalid-signature");
  const decodedPayload = decodeCanonicalJson(segments[1]);
  if (decodedPayload === undefined) return failure("malformed-token");
  const parsed = manifestSchema.safeParse(decodedPayload);
  if (!parsed.success) return failure("invalid-manifest");
  const manifest = parsed.data;
  if (manifest.iss !== configuration.issuer || manifest.aud !== configuration.audience) return failure("binding-mismatch");

  const ids = new Set<string>();
  const material = new Set<string>();
  const leaseKeys: LeaseVerificationKey[] = [];
  const statusKeys: StatusVerificationKey[] = [];
  for (const entry of manifest.keys) {
    if (ids.has(entry.kid)) return failure("duplicate-key-id");
    ids.add(entry.kid);
    if (!isCanonicalBase64url(entry.x) || Buffer.from(entry.x, "base64url").length !== 32 || entry.valid_from >= entry.valid_until) {
      return failure("invalid-key");
    }
    if (material.has(entry.x)) return failure("duplicate-key-material");
    material.add(entry.x);
    if (entry.kid === configuration.root.kid || entry.x === rootX) return failure("root-key-reuse");
    let publicKey: KeyObject;
    try {
      publicKey = createPublicKey({ key: { kty: entry.kty, crv: entry.crv, x: entry.x }, format: "jwk" });
    } catch {
      return failure("invalid-key");
    }
    const projected = {
      kid: entry.kid, publicKey, validFromIat: entry.valid_from,
      validUntilIat: entry.valid_until, revoked: entry.revoked,
    };
    if (entry.use === "lease") leaseKeys.push({ ...projected, use: "lease" });
    else statusKeys.push({ ...projected, use: "status" });
  }

  const checkpoint = { version: manifest.version, digest: createHash("sha256").update(token, "utf8").digest("base64url") };
  const trusted = configuration.checkpoint;
  if (trusted) {
    if (!Number.isSafeInteger(trusted.version) || trusted.version <= 0
      || !isCanonicalBase64url(trusted.digest) || Buffer.from(trusted.digest, "base64url").length !== 32) {
      return failure("invalid-checkpoint");
    }
    if (manifest.version < trusted.version) return failure("version-rollback");
    if (manifest.version === trusted.version && checkpoint.digest !== trusted.digest) return failure("version-conflict");
  }
  return { valid: true, reason: "valid", checkpoint, issuedAt: manifest.iat, leaseKeys, statusKeys };
}
