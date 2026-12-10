import type { KeyObject } from "node:crypto";
import { compactVerify } from "jose";
import { z } from "zod";

const MAX_TOKEN_BYTES = 16 * 1024;
const FUTURE_SKEW_SECONDS = 300;
const MAX_RENEWAL_SECONDS = 24 * 60 * 60;
const MAX_GRACE_SECONDS = 7 * 24 * 60 * 60;

const headerSchema = z.object({
  alg: z.literal("Ed25519"),
  kid: z.string().min(1),
  typ: z.literal("pk-entitlement+jwt"),
}).strict();

const safeSeconds = z.number().int().nonnegative().safe();
const claimsSchema = z.object({
  v: z.literal(1),
  iss: z.string().min(1),
  aud: z.string().min(1),
  sub: z.string().min(1),
  installation_id: z.string().min(1),
  installation_key_id: z.string().min(1),
  jti: z.string().min(1),
  sequence: z.number().int().nonnegative().safe(),
  policy_epoch: z.number().int().nonnegative().safe(),
  edition: z.literal("community"),
  human_seat_limit: z.literal(4),
  // ADR 0001 names no Community v1 feature grants. An empty allowlist is
  // deliberate: adding a grant requires an accepted policy change first.
  capabilities: z.array(z.never()).max(0),
  iat: safeSeconds,
  nbf: safeSeconds,
  refresh_after: safeSeconds,
  exp: safeSeconds,
}).strict();

export type EntitlementLeaseState = "Current" | "Grace" | "Restricted";
export type EntitlementLeaseReason =
  | "current"
  | "renewal-due"
  | "missing-token"
  | "token-too-large"
  | "malformed-token"
  | "invalid-header"
  | "unknown-signing-key"
  | "invalid-signing-key"
  | "revoked-signing-key"
  | "signing-key-not-valid-at-issuance"
  | "invalid-signature"
  | "invalid-claims"
  | "binding-mismatch"
  | "invalid-timing"
  | "not-yet-valid"
  | "expired";

export interface LeaseVerificationKey {
  readonly kid: string;
  readonly publicKey: KeyObject | CryptoKey;
  readonly validFromIat?: number;
  readonly validUntilIat?: number;
  readonly revoked?: boolean;
}

export interface EntitlementLeaseConfiguration {
  readonly issuer: string;
  readonly audience: string;
  readonly licenseId: string;
  readonly installationId: string;
  readonly installationKeyThumbprint: string;
  readonly keys: readonly LeaseVerificationKey[];
}

export interface EntitlementLeaseTiming {
  readonly now: number;
  readonly issuedAt: number;
  readonly notBefore: number;
  readonly refreshAfter: number;
  readonly expiresAt: number;
}

export interface EntitlementLeaseReport {
  readonly state: EntitlementLeaseState;
  readonly reason: EntitlementLeaseReason;
  readonly timing?: EntitlementLeaseTiming;
}

function restricted(reason: EntitlementLeaseReason, timing?: EntitlementLeaseTiming): EntitlementLeaseReport {
  return timing ? { state: "Restricted", reason, timing } : { state: "Restricted", reason };
}

function decodeCanonicalJson(segment: string): { value: unknown; text: string } | undefined {
  if (!segment || !/^[A-Za-z0-9_-]+$/.test(segment)) return undefined;
  const bytes = Buffer.from(segment, "base64url");
  if (bytes.toString("base64url") !== segment) return undefined;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
  try {
    return { value: JSON.parse(text), text };
  } catch {
    return undefined;
  }
}

// These schemas contain only flat objects and one scalar array. Scanning JSON
// string tokens followed by ':' therefore covers every property name while
// JSON.parse supplies the escape decoding (including \u escapes).
function hasDuplicateProperties(text: string): boolean {
  const seen = new Set<string>();
  for (let index = 0; index < text.length;) {
    if (text[index] !== '"') {
      index += 1;
      continue;
    }
    const start = index++;
    let escaped = false;
    while (index < text.length) {
      const character = text[index++];
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') break;
    }
    if (text[index - 1] !== '"') return true;
    let following = index;
    while (/\s/.test(text[following] ?? "")) following += 1;
    if (text[following] !== ":") continue;
    let property: string;
    try {
      property = JSON.parse(text.slice(start, index));
    } catch {
      return true;
    }
    if (seen.has(property)) return true;
    seen.add(property);
  }
  return false;
}

function timingFor(now: number, claims: z.infer<typeof claimsSchema>): EntitlementLeaseTiming {
  return {
    now,
    issuedAt: claims.iat,
    notBefore: claims.nbf,
    refreshAfter: claims.refresh_after,
    expiresAt: claims.exp,
  };
}

export async function verifyEntitlementLease(
  token: string | null | undefined,
  configuration: EntitlementLeaseConfiguration,
  clock: () => number,
): Promise<EntitlementLeaseReport> {
  if (!token) return restricted("missing-token");
  if (Buffer.byteLength(token, "utf8") > MAX_TOKEN_BYTES) return restricted("token-too-large");

  const segments = token.split(".");
  if (segments.length !== 3 || !/^[A-Za-z0-9_-]+$/.test(segments[2]) || Buffer.from(segments[2], "base64url").toString("base64url") !== segments[2]) {
    return restricted("malformed-token");
  }
  const decodedHeader = decodeCanonicalJson(segments[0]);
  if (!decodedHeader || hasDuplicateProperties(decodedHeader.text)) return restricted("malformed-token");
  const header = headerSchema.safeParse(decodedHeader.value);
  if (!header.success) return restricted("invalid-header");

  const keys = configuration.keys.filter(candidate => candidate.kid === header.data.kid);
  const [key] = keys;
  if (!key) return restricted("unknown-signing-key");
  if (keys.length !== 1 || key.publicKey.type !== "public") return restricted("invalid-signing-key");
  if (key.revoked) return restricted("revoked-signing-key");

  try {
    await compactVerify(token, key.publicKey, { algorithms: ["Ed25519"] });
  } catch {
    return restricted("invalid-signature");
  }

  const decodedPayload = decodeCanonicalJson(segments[1]);
  if (!decodedPayload || hasDuplicateProperties(decodedPayload.text)) return restricted("malformed-token");
  const parsedClaims = claimsSchema.safeParse(decodedPayload.value);
  if (!parsedClaims.success) return restricted("invalid-claims");
  const claims = parsedClaims.data;
  let now: number;
  try {
    now = clock();
  } catch {
    return restricted("invalid-timing");
  }
  if (!Number.isSafeInteger(now) || now < 0) return restricted("invalid-timing");
  const timing = timingFor(now, claims);
  if ((key.validFromIat !== undefined && !safeSeconds.safeParse(key.validFromIat).success)
    || (key.validUntilIat !== undefined && !safeSeconds.safeParse(key.validUntilIat).success)) {
    return restricted("invalid-signing-key");
  }
  if ((key.validFromIat !== undefined && claims.iat < key.validFromIat)
    || (key.validUntilIat !== undefined && claims.iat >= key.validUntilIat)) {
    return restricted("signing-key-not-valid-at-issuance", timing);
  }
  if (claims.iss !== configuration.issuer
    || claims.aud !== configuration.audience
    || claims.sub !== configuration.licenseId
    || claims.installation_id !== configuration.installationId
    || claims.installation_key_id !== configuration.installationKeyThumbprint) {
    return restricted("binding-mismatch", timing);
  }
  if (!(claims.iat <= claims.nbf
    && claims.nbf < claims.refresh_after
    && claims.refresh_after < claims.exp)
    || claims.refresh_after - claims.iat > MAX_RENEWAL_SECONDS
    || claims.exp - claims.refresh_after > MAX_GRACE_SECONDS
    || claims.iat > now + FUTURE_SKEW_SECONDS
    || claims.nbf > now + FUTURE_SKEW_SECONDS) {
    return restricted("invalid-timing", timing);
  }
  // Future skew bounds the clock diagnostic. A lease only becomes Current at nbf.
  if (now < claims.nbf) return restricted("not-yet-valid", timing);
  if (now >= claims.exp) return restricted("expired", timing);
  if (now >= claims.refresh_after) return { state: "Grace", reason: "renewal-due", timing };
  return { state: "Current", reason: "current", timing };
}
