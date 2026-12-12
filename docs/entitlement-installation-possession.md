# Installation possession diagnostic

`reportEntitlementInstallationPossession` snapshots a verified lease binding, creates a fresh random challenge bound to the installation ID and expected Ed25519 key thumbprint, and asks the operator-configured provider to sign it. Providers should return promptly and perform slow operations asynchronously so the report can enforce its deadline. [Entitlement security ADR](adr/0001-entitlement-security.md) · [RFC 7638](https://www.rfc-editor.org/rfc/rfc7638.html)

The helper checks the public key's canonical OKP thumbprint and verifies the 64-byte Ed25519 signature over the original challenge with that same key. The report contains a boolean and a stable reason code.

This is a point-in-time, report-only diagnostic. A future enforcement path must repeat the proof at the boundaries defined in the ADR and combine it with independently verified entitlement and authorization state.
