# Commercial launch initiative

Status: assignments created December 16, 2026; execution and acceptance pending.
Target: private beta January 6, 2027; public paid beta January 15, 2027, conditional on release gates. General availability January 29 is a planning target, not a commitment.

## Workstream owners (agent roles, not running processes)

| Role | GitHub issue |
| --- | --- |
| Orchestrator | #49 |
| Core engineering | #50 |
| Self-service onboarding | #51 |
| Billing and subscriptions | #52 |
| Entitlements and AI economics | #53 |
| Website and growth | #54 |
| Security and compliance | #55 |
| Independent QA | #56 |

Existing issues #30, #33, #34, #35, #38, #41, #42, #43 and #44 remain authoritative for their implementation slices. Do not recreate them. Link to ProjectKanban cards when authenticated MCP access is available. Assign a human owner before implementation.

## Operating cadence

1. Orchestrator reads current main, PRD, decisions, roadmap and issue status; decomposes workstreams into small independently testable issues.
2. Complete #34 before parallel live code-writing. Use pinned Sandcastle and isolated disposable clones, maximum two concurrent low-risk workers, explicit non-overlapping path ownership and least-privilege credentials.
3. Begin with core lifecycle verification (#43) and public marketing design (#54) in separate scopes after isolation checks. In parallel, prepare read-only architecture contracts for onboarding, billing and entitlements.
4. Integrate onboarding, trial, billing and entitlement interfaces sequentially with human review of auth, migrations, billing, production data, and licensing. No automatic merge/deploy.
5. Cross-review where possible using Codex and Claude Code. Record PR, changed paths, executed tests, evidence, unresolved defects, owner, and handoff. Independent QA verifies rather than relying on worker claims.

## Commercial product contract

Retain the existing stack unless evidence justifies a change. Previously approved: $15/$49/$99 pricing; four-human community allowance; include active owners, exclude agent identities; target gross margin 55–60%, floor 40%; separate commercial/OEM terms. Proposed for validation: Stripe, 14-day no-card hosted trial, monthly billing, plan names and allowance packaging. Preserve prior MIT release history; obtain legal review before relicensing. Do not confuse self-hosted community usage with hosted trial.

## Release gates (all pending independent verification)

- Public product and pricing pages with trial CTA, help/support and accurate terms.
- Verified signup, tenant isolation, account provisioning, guided onboarding and MCP connection.
- Test-mode checkout, trial start/expiry, recurring billing, webhook verification, replay safety, upgrades/downgrades, cancellation and payment recovery.
- Signed entitlements, human seat limits, transactional AI credits, spend limits and margin validation.
- Security checks, rate limits, backups and recovery, monitoring, privacy and legal review.
- Independent end-to-end customer journey, accessibility and regression testing.
- Human release approval before production registration/payment activation. No live charges during testing.

The launch checklist supplements the existing approved roadmap and does not supersede the PRD or entitlement security ADR. This charter does not indicate that worker processes have been started or tests have passed.
