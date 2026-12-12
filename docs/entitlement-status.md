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

## Report-only storage

Migration 0012 follows the credit ledger migration. The status ledger hashes the issuer, audience, license, installation and enrolled key into a binding identifier. Changing a binding starts a distinct history and requires separate enrollment controls.

`beginStatusCheck` reuses one outstanding random challenge per binding until expiry or consumption. `recordSignedStatus` locks that binding, checks the signed response against the stored challenge and consumes it in the same transaction as the policy change. At the same epoch, only an identical revocation can repeat. Lease revocations survive reinstatement of a license or installation.

`readStatusReport` also advances the stored time floor. A backward jump over five minutes latches a clock block and invalidates the challenge. Recovery requires a future online revalidation flow. The report covers recorded events only. A complete policy sync, authenticated recovery, and access enforcement remain rollout prerequisites.

For rollback during report-only rollout, stop the caller and retain the additive tables so time and revocation history survive.
