# Entitlement key manifest profile

This report-only verifier accepts a compact JWS of at most 64 KiB, signed by one explicitly configured local public Ed25519 root. The protected header is exactly `alg: Ed25519`, that root's nonempty `kid`, and `typ: pk-entitlement-keys+jwt`; no other header fields are allowed. Remote key discovery is not supported.

The payload has exactly `v`, `iss`, `aud`, `version`, `iat`, and `keys`. Version 1 requires `v: 1`, exact configured issuer and audience, a positive safe-integer manifest version, and a nonnegative safe-integer issuance epoch second. JSON must be canonical-base64url encoded valid UTF-8 and contain no duplicate decoded property names in any object, including escaped aliases.

`keys` contains 1–64 strict public JWK records: `kid`, `kty: OKP`, `crv: Ed25519`, canonical 32-byte `x`, exactly one `use` (`lease` or `status`), inclusive `valid_from`, exclusive `valid_until`, and `revoked`. IDs are nonempty and unique. Key identifiers and key material cannot be reused from the root. Material is unique, and each entry must have `valid_from < valid_until`. Unknown fields and values are rejected.

On success, the caller receives separate lease and status arrays with issuance bounds and revocation preserved. Each entry carries its use into verification. The lease verifier rejects status keys. The caller supplies the local trust root and manages checkpoint persistence.

## Checkpoint contract

The returned checkpoint is the positive manifest `version` plus the canonical base64url SHA-256 digest of the complete compact JWS bytes. A caller may supply its last trusted checkpoint. Lower versions are rejected; the same version is accepted only when its digest is identical (idempotent replay); a different payload or signature at that version conflicts. A higher valid version returns its new checkpoint. Persistence and atomic checkpoint replacement belong to the caller.
