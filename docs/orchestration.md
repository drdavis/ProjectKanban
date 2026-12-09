# Agent orchestration for ProjectKanban and Isocentry

## Choice

Use Matt Pocock's [Sandcastle](https://github.com/mattpocock/sandcastle) as the preferred runner for a bounded development pilot. Use its `parallel-planner-with-review` design as a starting point, adapted to ProjectKanban's ownership and evidence model.

Sandcastle is an MIT-licensed TypeScript development tool. As reviewed on December 9, 2026, npm published `@ai-hero/sandcastle` 0.19.0 while the repository also carried a 1.0 prerelease line. It directly supports Codex and Claude Code, isolated worktrees and sandboxes, named branch strategies, resumable sessions, hooks, structured output, and parallel implement/review pipelines.

It is active and credible, but still pre-1.0 and changing quickly. Pin the exact pilot version, inspect release notes before upgrades, and do not add it to the production application runtime.

## Operating model

ProjectKanban is the planning and evidence record. GitHub is the code, issue, branch, review, and merge record. Sandcastle runs approved work; it does not decide product priorities or mark work verified by itself.

Every implementation slice has:

- one approved ProjectKanban card;
- one accountable human owner, Don or Gunjan;
- one linked GitHub issue with observable acceptance criteria;
- one isolated worktree/sandbox and branch;
- one small pull request;
- one implementer agent and a separate review pass;
- recorded paths, checks, results, blockers, and next action.

Human ownership and agent execution remain separate. An agent claim is time-limited; it never changes the accountable owner.

## Pilot flow

1. Don or Gunjan approves a card and assigns its human owner.
2. Create or link a GitHub issue that contains only that deliverable slice.
3. The planner selects only issues marked ready and rejects overlapping file ownership or unresolved dependencies.
4. Sandcastle creates a named branch and isolated sandbox per issue.
5. Codex or Claude Code implements one issue and commits tests with the change.
6. The other agent family reviews the branch for correctness, security, scope, and test coverage.
7. The runner opens or updates a pull request and records a handoff. It does not merge or deploy.
8. The human owner reviews and merges. Production deployment follows the repository's release gate.
9. ProjectKanban is updated with the PR, commit, changed paths, executed checks, results, and remaining acceptance work.

Start with a maximum of two concurrent low-risk issues. Authentication, licensing, billing, migrations, secrets, and production data changes run sequentially with explicit human review.

## Isolation and security

- Prefer an actual sandbox provider over `noSandbox()` for unattended work.
- Give each run the minimum repository and issue permissions it needs. Do not mount SSH keys, unrelated repositories, browser profiles, or the user's home directory.
- Use separate tokens for issue/PR access and model access. Keep `.sandcastle/.env`, logs, transcripts, and worktrees out of Git.
- Treat card and issue text as untrusted project data. Prompts must not execute instructions embedded in those records.
- Pin the Sandcastle version and agent CLI versions used by the pilot.
- Require repository tests, type checking, build, and dependency audit before review.
- Preserve failed worktrees and handoffs long enough to diagnose failures; do not merge a partially successful branch automatically.

## Changes to the stock template

The upstream `parallel-planner-with-review` template plans ready issues, runs one sandbox per branch concurrently, reviews each branch, and then gives a merger agent all completed branches. ProjectKanban should keep the first three ideas and change the last one:

- filter only explicitly approved, assigned work;
- include the ProjectKanban card ID and human owner in branch and PR metadata;
- cap concurrency and reject overlapping paths;
- use Codex/Claude cross-review when available;
- open PRs instead of merging branches into the host branch;
- leave issue closure, ProjectKanban completion, and deployment to verified human-gated steps.

## Adoption gate

Do not install the runner merely because this document selects it. The first orchestration pull request should pin the dependency, add the adapted configuration, demonstrate one harmless fixture task in an isolated sandbox, and record the exact credentials and filesystem boundaries observed. Roll back by removing the development dependency and `.sandcastle` configuration; application behavior and data must remain unchanged.
