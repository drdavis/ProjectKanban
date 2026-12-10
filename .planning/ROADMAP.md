# ProjectKanban implementation roadmap

Status date: December 9, 2026

## Verified baseline

| Capability | Status | Evidence or gap |
| --- | --- | --- |
| Public app loading and access boundaries | Complete | Production homepage, preview, invitation page, and 32 unauthenticated boundary checks pass. |
| Repository verification | Complete | Live `main` passes 74 tests, TypeScript, production build, and the production dependency audit. |
| Sign-in and recovery | Partial | Error handling and session routing exist; a current valid-account browser journey is still required. |
| Card operations | Partial | Database mutation, revision, authorization, claim, duplicate, and completion tests pass; signed-in browser acceptance remains open. |
| Drag and drop | Defective | Persistence exists, but successful moves do not render optimistically and visibly return to the old position while saving; rejected transitions require clearer rollback feedback. |
| MCP `collaborate` schema | Complete in source | Commit `f639d8e` adds the object-root schema and a regression test. On December 9, the refreshed connection resolved to ProjectKanban, card reads succeeded, and `collaborate` recorded PR evidence on the board. |
| Round 10 licensing, pricing, margins, and entitlements | Missing before this roadmap | Requirements are approved; production enforcement and legal text do not exist. |
| Version-controlled product records | Partial | Existing delivery documentation exists; the Round 10 PRD, decision log, roadmap, and in-product view are the first delivery slice. |

## Delivery sequence

### Phase 20 — Stabilize the production workflow

Outcome: A signed-in user can load the app, move and edit cards, and understand every rejected action.

1. Reproduce valid and rejected moves with an authenticated owner/editor account.
2. Add optimistic drag state and deterministic rollback with an error message.
3. Verify card create, edit, reorder, transition, reopen, duplicate, and reload behavior in production.
4. Use the verified ProjectKanban MCP connection to run the remaining live card-operation and client compatibility checks.

Acceptance:

- A valid cross-column and same-column move stays visually in place while saving and after reload.
- A rejected move restores the prior location and states the unmet gate.
- Owner, editor, viewer, and expired-session behavior is verified.
- The live MCP connection identifies ProjectKanban and the `collaborate` input schema is accepted by Codex and Claude Code.

### Phase 21 — Product contract and readable documentation

Outcome: Approved requirements are durable and visible without reading a chat transcript.

1. Add `.planning/PRD.md`, `.planning/DECISIONS.md`, and `.planning/ROADMAP.md`.
2. Add a read-only Product docs route generated from those files.
3. Link the route from sign-in and the authenticated workspace.
4. Add tests that fail when the required Round 10 contract disappears.

Acceptance:

- Repository and production build include the three current records.
- The app displays their exact checked-in content without executing embedded HTML.
- A visible document revision identifies the checked-in content rendered in that build.
- The page identifies documentation as requirements, not completed implementation.

### Phase 22 — Entitlement foundation

Outcome: The application can verify a signed entitlement and count community usage correctly without contacting a billing provider.

1. Approved on December 9, 2026. See the [entitlement security ADR](../docs/adr/0001-entitlement-security.md) for key handling, signature algorithm, validation cadence, grace, revocation, and recovery.
2. Introduce typed human, agent, service, webhook, and MCP actor classifications.
3. Implement entitlement parsing, signature verification, deployment binding, expiry/grace state, and safe failure modes.
4. Implement active-human counting with owner inclusion and agent exclusion.
5. Add owner-visible entitlement and seat diagnostics.

Acceptance:

- Tampering, wrong issuer/deployment, expiry, rollback, revocation, and grace boundaries have deterministic tests.
- Four active humans are allowed by the community entitlement; a fifth human activation is blocked.
- Any number of authorized agent identities does not change the human count.
- Failure preserves read/export access and data integrity.

### Phase 23 — Pricing, billing, and AI credits

Outcome: The $15/$49/$99 offers and AI credits cannot be configured below approved economics.

1. Decide plan names, cadence, seat/feature packaging, credit allowances, billing provider, and tax behavior.
2. Add versioned cost inputs and margin calculation.
3. Reject sale configuration below the 40% floor and warn outside the 55–60% target.
4. Meter AI credit consumption idempotently and show balance, cost basis, and usage history.
5. Map successful billing state to signed entitlements; define delinquency and recovery behavior.

Acceptance:

- Margin math is tested at target and floor boundaries.
- Retries cannot double-charge money or credits.
- Model-price changes do not retroactively corrupt prior usage.
- Paid entitlements are signed, auditable, and recoverable.

### Phase 24 — Community and commercial license release

Outcome: Public distribution matches approved legal and product terms.

1. Complete legal review of the Community License and commercial/OEM agreement.
2. Choose the first release governed by the new license and preserve notices for MIT versions.
3. Update `LICENSE`, README, package metadata, website claims, upgrade notice, and contribution policy together.
4. Publish commercial/OEM contact and evaluation paths.

Acceptance:

- Legal text and product enforcement use the same definitions.
- Existing MIT release history is not misrepresented.
- Fresh installs and upgrades show the applicable license before activation.

### Phase 25 — Sandcastle orchestration pilot

Outcome: Don, Gunjan, Codex, and Claude Code can deliver small non-overlapping changes with traceable ownership.

1. Pin Sandcastle and select an isolated provider after a local threat-model review.
2. Adapt `parallel-planner-with-review` so it reads approved GitHub issues linked to ProjectKanban cards, opens small branches, and never auto-merges or deploys.
3. Pilot at most two concurrent low-risk issues in ProjectKanban.
4. Cross-review Codex work with Claude Code and Claude Code work with Codex.
5. Record branch, PR, changed paths, checks, evidence, and handoff on each card.

Acceptance:

- Each run is isolated and has least-privilege credentials.
- Parallel tasks have non-overlapping ownership or an explicit dependency.
- A failed worker does not merge partial work or erase its handoff.
- Human review remains required for merge, deployment, billing, authentication, licensing, and production data changes.

## Deployment policy

- No deployment from a documentation-only change until tests and the production build pass and the pull request is reviewed.
- No automatic deployment from the orchestration pilot.
- Production database or license changes require a migration/rollback plan and signed-in acceptance evidence.
