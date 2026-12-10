# ProjectKanban decision log

Decisions are append-only. A later decision may supersede an earlier one, but it does not erase it.

## Round 10 — December 9, 2026

### R10-01 — Source-available community and commercial licensing

Status: Approved

New releases will use a source-available Community License with an allowance of four active human users per deployment. Use beyond that allowance and OEM or redistribution rights require a separate commercial agreement. Existing MIT grants remain intact. Final legal text must be reviewed before changing `LICENSE` or public claims.

Reason: Preserve source access and small-team adoption while funding continued product development and protecting commercial/OEM value.

### R10-02 — Three paid price points

Status: Approved

Paid tiers use the $15, $49, and $99 price points. Names, billing cadence, included seats, and included AI credits remain open product details and may not be inferred by code.

Reason: Keep the initial offer legible while leaving entitlement packaging measurable and reversible.

### R10-03 — Gross-margin guardrails

Status: Approved

Target gross margin is 55–60%; 40% is the hard floor. Pricing and AI-credit configuration must use current attributable cost data and refuse a configuration below the floor without an explicit new decision.

Reason: AI and delivery costs vary. A margin rule is safer than a fixed token markup that can become stale.

### R10-04 — Human seat definition

Status: Approved

Count distinct active human accounts, including the owner. Do not count agents, service accounts, webhook actors, or MCP credentials.

Reason: Human collaboration is the licensed value. Counting automation would punish the workflow ProjectKanban is designed to enable.

### R10-05 — Signed entitlements with offline operation

Status: Approved

License rights are represented by signed entitlements that are periodically validated. A bounded offline grace period permits continued operation after a successful validation. Expiry or validation failure preserves read and export access. Exact cryptography, cadence, grace duration, and revocation design require security review.

Reason: This supports self-hosting and intermittent connectivity without relying on an easily modified local boolean or creating destructive lockout behavior.

### R10-06 — Durable product records

Status: Approved

The PRD, decision log, and roadmap live in Git and are readable from the product. Documentation is not implementation evidence; status must remain explicit.

Reason: Product intent must survive chats, agent sessions, and tool changes.

### R10-07 — Preserve the current stack

Status: Approved

Keep the current stack unless an audited ADR demonstrates a concrete reason to change it and includes migration and rollback evidence.

Reason: The current stack already passes its local verification suite. A rewrite would delay reliability and entitlement work without an approved benefit.

### R10-08 — Sandcastle pilot for agent orchestration

Status: Approved for a bounded pilot

Use Matt Pocock's Sandcastle as the preferred development-runner pattern for Codex and Claude Code. Pin an exact pre-1.0 version, run agents in isolated worktrees/sandboxes, keep tasks and pull requests small, and require human review before merge or deployment. ProjectKanban cards remain the planning/evidence record; GitHub issues and pull requests are the execution record.

Reason: Sandcastle already supplies agent adapters, isolation, branch strategies, parallel planning, review phases, and commit handoff. Its pre-1.0 maturity and rapid change rate argue for a pinned pilot rather than embedding it in the application runtime.

Primary sources reviewed December 9, 2026:

- Repository and MIT license: https://github.com/mattpocock/sandcastle
- Documentation: https://www.aihero.dev/sandcastle
- Codex guide: https://github.com/mattpocock/sandcastle/blob/main/docs/guide/guide-codex.md
- Claude Code guide: https://github.com/mattpocock/sandcastle/blob/main/docs/guide/guide-claude-code.md
- Parallel planner with review template: https://github.com/mattpocock/sandcastle/tree/main/src/templates/parallel-planner-with-review

## Phase 22 — December 9, 2026

Don Davis accepted [ADR 0001](../docs/adr/0001-entitlement-security.md) and approved starting typed principal classification. The Community limit covers four distinct verified humans with enabled application access per installation, including the owner. Agents, service accounts, and pending invitations consume zero seats. The ADR specifies signed Ed25519 leases, a 24-hour renewal target followed by up to seven additional days of offline grace, signed revocation, and Restricted mode with authorized reads and exports.

Enforcement requires the ADR's verification evidence, including signer interoperability, trust-root custody, and emergency rebind. Final Community and commercial/OEM license terms still require separate review.

## Open decisions

- Final Community License and commercial/OEM agreement text.
- Plan names, billing cadence, included seats, and included AI credits for the $15/$49/$99 tiers.
- Entitlement signer integration, production key custody, and operational recovery procedures.
- Billing provider and tax handling.
- Sandcastle sandbox provider for the pilot and whether the first runner uses Codex or Claude Code as implementer.
