# Installation possession diagnostic

`reportEntitlementInstallationPossession` implements the local, offline proof-of-possession prerequisite described by ADR 0001. It snapshots a verified lease binding, creates a fresh random challenge bound to the installation ID and expected RFC 7638 Ed25519 thumbprint, and asks an optional operator-configured provider to sign it. The provider wait is bounded.

The helper independently checks the returned public key, its canonical OKP thumbprint, the 64-byte Ed25519 signature, and the signature over the original challenge. Its report contains only `verified` and a stable reason; it never returns challenge, key, signature, binding, or provider error text.

This is a point-in-time, report-only diagnostic. Success is not persisted authority and must not grant access. The module does not enroll, issue or renew leases; provision or store keys; cache proof; contact a service; or implement production provider configuration. A future enforcement path must repeat proof at the ADR-defined boundaries and combine it with independently verified entitlement and authorization state.
