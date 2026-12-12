# Offline entitlement report

`reportEntitlementOffline` is an internal, report-only coordinator for a cached compact lease and the installation's operator-configured possession key. It does not authorize an operation.

The helper snapshots the trusted issuer, audience, license and installation bindings plus lease-key metadata before its first asynchronous boundary. It verifies the lease with `verifyEntitlementLease` before requesting possession. A Restricted lease is returned with the verifier's stable reason, and no possession provider is called. Current and Grace leases must then pass a fresh `reportEntitlementInstallationPossession` challenge for that snapshotted installation ID and key thumbprint. Every possession failure becomes the sanitized stable reason `possession-failed`; provider errors and credentials are never returned.

After proof, the helper samples the injected UTC-seconds clock at the post-proof verification boundary and verifies the original lease again. Therefore proof crossing `refresh_after` returns Grace at that exact inclusive boundary, and proof crossing `exp` returns Restricted because expiry is exclusive. Thrown, negative, non-integer, or unsafe clock results return `invalid-timing`. A backward jump of at most 300 seconds uses the earlier verified time as a floor; a larger jump returns `clock-rollback`, as required by [ADR 0001](adr/0001-entitlement-security.md). The floor exists only for that invocation. It is not persisted and makes no durable rollback-detection claim.

Reports contain only state, stable reason, and the lease verifier's safe numeric timing on accepted results. They contain no installation or license identity, raw lease, proof, key, credential, or provider error message.

This helper deliberately adds no application wiring, persistence, migration, issuer or network interaction, production configuration, or authorization decision. Durable trusted-time anchoring, restore/clone handling, lease ordering and revocation remain the responsibility of later ledger and enforcement work described by the ADR.
