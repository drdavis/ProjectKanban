# Entitlement key manifest profile

This report-only verifier accepts a compact JWS of at most 64 KiB, signed by one explicitly configured local public Ed25519 root. The protected header is exactly `alg: Ed25519`, that root's nonempty `kid`, and `typ: pk-entitlement-keys+jwt`; no other header fields are allowed. Remote key discovery is not supported.

The payload has exactly `v`, `iss`, `aud`, `version`, `iat`, and `keys`. Version 1 requires `v: 1`, exact configured issuer and audience, a positive safe-integer manifest version, and a nonnegative safe-integer issuance epoch second. JSON must be canonical-base64url encoded valid UTF-8 and contain no duplicate decoded property names in any object, including escaped aliases.

`keys` contains 1–64 strict public JWK records: `kid`, `kty: OKP`, `crv: Ed25519`, canonical 32-byte `x`, exactly one `use` (`lease` or `status`), inclusive `valid_from`, exclusive `valid_until`, and `revoked`. IDs are nonempty and unique. Key identifiers and key material cannot be reused from the root. Material is unique, and each entry must have `valid_from < valid_until`. Unknown fields and values are rejected.

On success, the caller receives separate lease and status arrays with issuance bounds and revocation preserved. Each entry carries its use into verification. The lease verifier rejects status keys.

## Checkpoint contract

The returned checkpoint is the positive manifest `version` plus the canonical base64url SHA-256 digest of the complete compact JWS bytes. The standalone verifier may receive a caller-managed checkpoint: lower versions are rejected; the same version is accepted only when its digest is identical (idempotent replay); a different compact JWS at that version conflicts.

Internal installation uses the durable checkpoint entry point instead. Its trusted configuration cannot contain a caller-supplied checkpoint. It verifies the compact manifest's signature, root, issuer, and audience before any database mutation, then atomically installs only a higher version. Checkpoints are keyed by the exact `(installation_id, issuer, audience)` tuple, not root `kid`, so an explicitly configured root rotation retains rollback protection. An exact replay returns its keys without rewriting the row. A lower version or same-version digest conflict returns no keys and changes no row.

The checkpoint table stores only the positive safe-integer version and canonical SHA-256 base64url digest. It does not store the compact JWS, root key material, verification keys, or personal data. This remains report-only trust state: accepting a manifest does not issue status, activate a lease, or authorize application behavior.
