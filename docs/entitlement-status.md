# Entitlement status wire profile

This proposed version 1 profile is a standalone, report-only verifier for a signed revocation or reinstatement response. Verification does not apply state, clear a revocation, extend a lease, or grant any right.

The wire value is a compact JWS no larger than 16 KiB. Its protected header contains exactly `alg: Ed25519`, a 1–256 character `kid`, and `typ: pk-entitlement-status+jwt`. Only an explicitly supplied manifest-projected `StatusVerificationKey` with `use: status` may verify it. Remote key lookup and lease keys are forbidden. The verifier enforces key revocation and the inclusive `validFromIat` / exclusive `validUntilIat` issuance window.

The payload is strict JSON with no duplicate decoded property names. All compact-JWS segments use canonical base64url. Every identifier is 1–256 characters, integer times are nonnegative safe UTC epoch seconds, and `policy_epoch` is a positive safe integer. The common fields are exactly:

| Field | Meaning |
| --- | --- |
| `v` | Literal `1`. |
| `iss`, `aud` | Exact configured status issuer and audience. |
| `sub` | Exact license ID. |
| `installation_id`, `installation_key_id` | Exact installation and enrolled-key thumbprint. |
| `challenge` | Canonical base64url, decoding to 16–64 random bytes. |
| `challenge_issued_at`, `challenge_expires_at` | Exact caller-held challenge bounds. The interval is positive, at most five minutes, inclusive at issue and exclusive at expiry. |
| `iat` | Issuer time, within the challenge interval and not after the post-signature local clock sample. |
| `policy_epoch` | Issuer policy revision. |
| `operation` | One operation below. |

`operation: revoke_lease` additionally requires exactly one `lease_id`; it permanently adds that lease ID to the durable revoked-ID set. `revoke_license` and `revoke_installation` have no additional fields. `reinstate_license` and `reinstate_installation` are explicit and accepted only above the caller's current policy epoch. There is deliberately no lease reinstatement operation. Revocations below the current epoch are stale; same-epoch revocations may be verified for idempotent replay.

The caller must generate challenges cryptographically, persist them durably, and consume them exactly once. Applying a verified operation, advancing the policy epoch, recording revoked lease IDs, and consuming the challenge must eventually occur atomically under the installation lock. That persistence/application integration is deferred; this module only returns a bounded typed diagnostic and cannot authorize application behavior.
