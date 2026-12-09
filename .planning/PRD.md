# ProjectKanban product requirements

Status: Approved product direction with implementation gaps  
Decision round: Round 10  
Decision date: December 9, 2026  
Last reviewed: December 9, 2026

## Product outcome

ProjectKanban gives a small software team and its coding agents one durable, auditable place to plan work, assign human ownership, execute through isolated branches, and retain verification evidence. The product must remain useful without the built-in AI planner and must not require customers to surrender source code or credentials to ProjectKanban.

## Intended customers

- Solo founders and small product teams using Codex, Claude Code, or another MCP-compatible coding tool.
- Agencies coordinating human owners and coding agents across several products.
- Commercial and OEM customers that need more than the community allowance, redistribution, embedding, white-labeling, or negotiated support.

## Approved commercial model

### Licensing

- New releases will use a source-available Community License.
- One community deployment may have no more than four active human users.
- The owner counts as an active human user.
- Agents, bot identities, service accounts, and MCP credentials do not count as human users and must never consume a human seat merely by acting on a card.
- Use beyond the community allowance and OEM, redistribution, embedding, white-label, resale, or hosted-service rights require a separate commercial agreement.
- Previously published MIT-licensed versions remain available under the license that accompanied those versions. A future license change cannot revoke those grants.
- Final license text and commercial terms require legal review before the repository's `LICENSE` file or public product claims change.

### Pricing and unit economics

- Paid product tiers use the approved $15, $49, and $99 price points.
- The plan names, billing cadence, taxes, included human seats, and included AI-credit amounts remain product-detail decisions; they must not be invented in implementation.
- Target gross margin is 55–60%.
- The hard gross-margin floor is 40%. A plan or credit pack that falls below the floor must be blocked from sale or explicitly re-approved with current cost evidence.
- AI credits are a metered add-on or included allowance whose price covers model, gateway, payment, and directly attributable delivery cost.
- At a 55% margin, price must be at least cost / 0.45. At 60%, price must be at least cost / 0.40. The 40% floor requires price of at least cost / 0.60.
- Provider/model costs and realized credit margins must be versioned and auditable. Stale cost data may not silently authorize a price.

## Entitlement requirements

- The server issues a signed entitlement document for a deployment or account. Validation uses a public verification key; no license-signing secret ships with the application.
- An entitlement identifies the license edition, customer or deployment, human-seat allowance, enabled capabilities, issued time, validation deadline, offline-grace deadline, and a unique identifier suitable for revocation checks.
- The application periodically refreshes entitlements while online and continues within a bounded offline grace period when the last signed entitlement remains valid.
- Validation failure or grace expiry must preserve read/export access and audit history. It may block new human activation and paid-only mutations, but it must not destroy customer data.
- Clock rollback, signature failure, issuer mismatch, deployment mismatch, expired grace, and revoked entitlement are explicit failure states with tests and user-facing recovery guidance.
- Seat enforcement counts distinct active human accounts, including the owner. Agent claims, MCP tokens, webhook actors, and service identities are excluded by typed identity classification rather than name matching.
- Exact validation cadence, grace duration, signing algorithm, revocation transport, and recovery policy require a security review before implementation is released.

## Documentation requirements

- The PRD, decision log, and implementation roadmap are version-controlled under `.planning/`.
- The application exposes the current copies in a read-only Product docs page built from those files.
- Changes to an approved decision require a dated decision-log entry. History is preserved in Git.
- The in-product copy must identify its source revision or build and must not claim a requirement is implemented merely because it is documented.

## Reliability requirements

- The signed-out homepage and invitation page load without requiring a valid session.
- Sign-in, recovery, verification, session expiry, and sign-out have distinct, safe feedback.
- Valid card moves persist after reload. The board shows a saving state, does not misleadingly snap back during a successful move, and restores the prior position with a clear reason when the server rejects a move.
- MCP tools advertise valid object-root JSON Schemas. `collaborate` works in clients that enforce the MCP input-schema contract.
- Card create, edit, reorder, transition, duplicate handling, claims, and verification gates remain product-scoped, revision-protected, and covered by database-level tests.

## Technical constraints

- Retain the current Next.js, React, TypeScript, Neon/Postgres, Drizzle, Neon Auth, MCP, Vercel, and AI SDK stack unless an audited engineering decision demonstrates a security, reliability, cost, or maintainability reason to change it.
- A stack change requires an ADR with migration cost, rollback, data compatibility, operational impact, and acceptance evidence.
- Billing, licensing, and orchestration must be additive modules. They may not weaken existing product isolation, revision checks, quality gates, or audit history.

## Orchestration requirements

- ProjectKanban remains the planning and evidence system of record. GitHub remains the source and pull-request system of record.
- Each implementation slice has one human owner, one ProjectKanban card, one isolated branch/worktree, and one small pull request.
- Agent execution ownership is separate from human accountability. Claims expire and handoffs record branch, paths, tests, results, blockers, and next action.
- Codex and Claude Code may both implement or review, but they must not edit the same files concurrently.
- Automated agents may not merge, deploy, change production data, publish license terms, or activate spend without the applicable human gate.

## Release gates

- All repository tests, type checking, production build, and dependency audit pass.
- Signed-in browser acceptance covers sign-in continuity, valid and rejected drag/drop moves, card operations, and reload persistence.
- Entitlement signature, seat counting, offline grace, revocation, and read/export preservation have automated and deployment acceptance evidence.
- Pricing configuration proves the target margin and rejects configurations below the 40% floor.
- Legal review approves the Community License and commercial/OEM agreement before license claims change.

## Out of scope for the first Round 10 delivery

- Automatic merge or production deployment by Sandcastle or another agent runner.
- A custom payment processor, identity provider, database, or frontend rewrite.
- Treating agents as billable human seats.
- Silent data deletion, lockout without export, or retrospective relicensing of MIT releases.
