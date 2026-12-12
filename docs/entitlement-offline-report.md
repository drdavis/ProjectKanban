# Offline entitlement report

`reportEntitlementOffline` combines verification of a cached compact lease with fresh proof from the installation's operator-configured key.

The helper takes a snapshot of the trusted binding and lease-key metadata before starting verification. If the lease is Restricted, the report returns the lease verifier's reason immediately. For a Current or Grace lease, the installation provider must pass a fresh challenge bound to the verified installation ID and key thumbprint. The report uses `possession-failed` for provider and proof failures.

The helper reads the clock in UTC seconds during final lease verification, after possession and signature checks. Grace starts at `refresh_after`. At `exp`, the report returns Restricted. Clock errors and invalid values return `invalid-timing`. A backwards jump of up to 300 seconds uses the earlier time as a floor for this check. Larger jumps return `clock-rollback`. [Entitlement security ADR](adr/0001-entitlement-security.md)

The report returns state and a stable reason code. Current and Grace reports also include the lease timing. Application enforcement, durable clock tracking, and revocation remain separate rollout steps.
