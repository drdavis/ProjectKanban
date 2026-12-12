import { z } from "zod";
import { decodeCanonicalJson, isCanonicalBase64url, verifyEd25519CompactJws } from "./entitlement-jws.ts";
import type { StatusVerificationKey } from "./entitlement-key-manifest.ts";

const MAX_TOKEN_BYTES = 16 * 1024;
const MAX_IDENTIFIER_LENGTH = 256;
const MIN_CHALLENGE_BYTES = 16;
const MAX_CHALLENGE_BYTES = 64;
const MAX_CHALLENGE_LIFETIME_SECONDS = 5 * 60;

const boundedIdentifier = z.string().min(1).max(MAX_IDENTIFIER_LENGTH);
const safeSeconds = z.number().int().nonnegative().safe();
const challengeValue = z.string().min(1).max(128).refine(value =>
  isCanonicalBase64url(value)
  && Buffer.from(value, "base64url").length >= MIN_CHALLENGE_BYTES
  && Buffer.from(value, "base64url").length <= MAX_CHALLENGE_BYTES,
);

const headerSchema = z.object({
  alg: z.literal("Ed25519"),
  kid: boundedIdentifier,
  typ: z.literal("pk-entitlement-status+jwt"),
}).strict();

const commonClaims = {
  v: z.literal(1),
  iss: boundedIdentifier,
  aud: boundedIdentifier,
  sub: boundedIdentifier,
  installation_id: boundedIdentifier,
  installation_key_id: boundedIdentifier,
  challenge: challengeValue,
  challenge_issued_at: safeSeconds,
  challenge_expires_at: safeSeconds,
  iat: safeSeconds,
  policy_epoch: safeSeconds,
};

const claimsSchema = z.discriminatedUnion("operation", [
  z.object({ ...commonClaims, operation: z.literal("revoke_lease"), lease_id: boundedIdentifier }).strict(),
  z.object({ ...commonClaims, operation: z.literal("revoke_license") }).strict(),
  z.object({ ...commonClaims, operation: z.literal("revoke_installation") }).strict(),
  z.object({ ...commonClaims, operation: z.literal("reinstate_license") }).strict(),
  z.object({ ...commonClaims, operation: z.literal("reinstate_installation") }).strict(),
]);

export interface EntitlementStatusChallenge {
  readonly value: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
}

export interface EntitlementStatusConfiguration {
  readonly issuer: string;
  readonly audience: string;
  readonly licenseId: string;
  readonly installationId: string;
  readonly installationKeyThumbprint: string;
  readonly currentPolicyEpoch: number;
  readonly expectedChallenge: EntitlementStatusChallenge;
  readonly keys: readonly StatusVerificationKey[];
}

export type EntitlementStatusOperation =
  | { readonly type: "revoke-lease"; readonly leaseId: string }
  | { readonly type: "revoke-license" }
  | { readonly type: "revoke-installation" }
  | { readonly type: "reinstate-license" }
  | { readonly type: "reinstate-installation" };

export type EntitlementStatusReason =
  | "verified" | "missing-token" | "token-too-large" | "malformed-token" | "invalid-header"
  | "unknown-signing-key" | "invalid-signing-key" | "revoked-signing-key"
  | "invalid-signature" | "invalid-claims" | "binding-mismatch" | "wrong-challenge"
  | "invalid-challenge" | "challenge-not-yet-valid" | "challenge-expired"
  | "invalid-timing" | "signing-key-not-valid-at-issuance" | "stale-policy-epoch";

export type EntitlementStatusReport =
  | { readonly valid: false; readonly reason: Exclude<EntitlementStatusReason, "verified"> }
  | {
    readonly valid: true;
    readonly reason: "verified";
    readonly policyEpoch: number;
    readonly issuedAt: number;
    readonly operation: EntitlementStatusOperation;
  };

const failure = (reason: Exclude<EntitlementStatusReason, "verified">): EntitlementStatusReport =>
  ({ valid: false, reason });

function operationFor(claims: z.infer<typeof claimsSchema>): EntitlementStatusOperation {
  switch (claims.operation) {
    case "revoke_lease": return { type: "revoke-lease", leaseId: claims.lease_id };
    case "revoke_license": return { type: "revoke-license" };
    case "revoke_installation": return { type: "revoke-installation" };
    case "reinstate_license": return { type: "reinstate-license" };
    case "reinstate_installation": return { type: "reinstate-installation" };
  }
}

/** Verify and describe a status record. This function never applies it or grants rights. */
export async function verifyEntitlementStatus(
  token: string | null | undefined,
  configuration: EntitlementStatusConfiguration,
  clock: () => number,
): Promise<EntitlementStatusReport> {
  if (!token) return failure("missing-token");
  if (Buffer.byteLength(token, "utf8") > MAX_TOKEN_BYTES) return failure("token-too-large");

  // Copy every caller-controlled trust value before the signature-verification await.
  const trusted = {
    issuer: configuration.issuer,
    audience: configuration.audience,
    licenseId: configuration.licenseId,
    installationId: configuration.installationId,
    installationKeyThumbprint: configuration.installationKeyThumbprint,
    currentPolicyEpoch: configuration.currentPolicyEpoch,
    challenge: {
      value: configuration.expectedChallenge.value,
      issuedAt: configuration.expectedChallenge.issuedAt,
      expiresAt: configuration.expectedChallenge.expiresAt,
    },
    keys: Array.from(configuration.keys, key => ({
      kid: key.kid,
      use: key.use,
      publicKey: key.publicKey,
      validFromIat: key.validFromIat,
      validUntilIat: key.validUntilIat,
      revoked: key.revoked,
    })),
  } as const;

  const segments = token.split(".");
  if (segments.length !== 3 || !isCanonicalBase64url(segments[2])) return failure("malformed-token");
  const decodedHeader = decodeCanonicalJson(segments[0]);
  if (decodedHeader === undefined) return failure("malformed-token");
  const header = headerSchema.safeParse(decodedHeader);
  if (!header.success) return failure("invalid-header");

  const matchingKeys = trusted.keys.filter(candidate => candidate.kid === header.data.kid);
  const [key] = matchingKeys;
  if (!key) return failure("unknown-signing-key");
  if (matchingKeys.length !== 1 || key.use !== "status" || key.publicKey.type !== "public") {
    return failure("invalid-signing-key");
  }
  if (key.revoked) return failure("revoked-signing-key");
  if (!await verifyEd25519CompactJws(token, key.publicKey)) return failure("invalid-signature");

  const decodedPayload = decodeCanonicalJson(segments[1]);
  if (decodedPayload === undefined) return failure("malformed-token");
  const parsed = claimsSchema.safeParse(decodedPayload);
  if (!parsed.success) return failure("invalid-claims");
  const claims = parsed.data;

  // The report clock is deliberately sampled only after authenticity is established.
  let now: number;
  try {
    now = clock();
  } catch {
    return failure("invalid-timing");
  }
  if (!safeSeconds.safeParse(now).success) return failure("invalid-timing");
  if (!safeSeconds.safeParse(trusted.currentPolicyEpoch).success) return failure("invalid-timing");
  if (!challengeValue.safeParse(trusted.challenge.value).success
    || !safeSeconds.safeParse(trusted.challenge.issuedAt).success
    || !safeSeconds.safeParse(trusted.challenge.expiresAt).success
    || trusted.challenge.expiresAt <= trusted.challenge.issuedAt
    || trusted.challenge.expiresAt - trusted.challenge.issuedAt > MAX_CHALLENGE_LIFETIME_SECONDS) {
    return failure("invalid-challenge");
  }
  if ((key.validFromIat !== undefined && !safeSeconds.safeParse(key.validFromIat).success)
    || (key.validUntilIat !== undefined && !safeSeconds.safeParse(key.validUntilIat).success)
    || (key.validFromIat !== undefined && key.validUntilIat !== undefined && key.validFromIat >= key.validUntilIat)) {
    return failure("invalid-signing-key");
  }
  if ((key.validFromIat !== undefined && claims.iat < key.validFromIat)
    || (key.validUntilIat !== undefined && claims.iat >= key.validUntilIat)) {
    return failure("signing-key-not-valid-at-issuance");
  }
  if (claims.iss !== trusted.issuer || claims.aud !== trusted.audience || claims.sub !== trusted.licenseId
    || claims.installation_id !== trusted.installationId
    || claims.installation_key_id !== trusted.installationKeyThumbprint) return failure("binding-mismatch");
  if (claims.challenge !== trusted.challenge.value
    || claims.challenge_issued_at !== trusted.challenge.issuedAt
    || claims.challenge_expires_at !== trusted.challenge.expiresAt) return failure("wrong-challenge");
  if (now < trusted.challenge.issuedAt) return failure("challenge-not-yet-valid");
  if (now >= trusted.challenge.expiresAt) return failure("challenge-expired");
  if (claims.iat < trusted.challenge.issuedAt || claims.iat >= trusted.challenge.expiresAt || claims.iat > now) {
    return failure("invalid-timing");
  }
  if (claims.policy_epoch < trusted.currentPolicyEpoch
    || (claims.operation.startsWith("reinstate_") && claims.policy_epoch <= trusted.currentPolicyEpoch)) {
    return failure("stale-policy-epoch");
  }

  return {
    valid: true,
    reason: "verified",
    policyEpoch: claims.policy_epoch,
    issuedAt: claims.iat,
    operation: operationFor(claims),
  };
}
