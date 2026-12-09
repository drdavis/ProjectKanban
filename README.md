# ProjectKanban

**One shared development plan for you and your AI coding tools.**

ProjectKanban is an open-source workspace for people building products with Codex, Claude Code, and other MCP-compatible tools. Keep roadmaps, development tasks, bugs, and verification evidence in one place—across chats, accounts, and computers.

[Watch the ProjectKanban walkthrough on Loom](https://www.loom.com/share/72ddde6749d94bf09854d43970681600)

![ProjectKanban's own development board, with phase colors and work moving through In Progress, Review, and Done](docs/images/projectkanban-board.jpg)

*Real development work in ProjectKanban, captured November 21, 2026.*

## The problem it solves

You plan a feature in one chat, build it in another, and find a bug on a different computer. Soon, the current plan is scattered across conversations. You have to reconstruct what was agreed, tell the next tool where to start, and work out whether “done” means implemented or actually tested.

ProjectKanban gives that work a persistent home. You and your connected coding tools can read the same product roadmap, update the same cards, and record what happened. The next session can pick up from the saved work instead of relying on a copied conversation summary.

It is built for solo builders and small teams managing several products, especially when work moves between AI coding tools.

## What you can do

- **Keep each product organized.** Give every product its own roadmap, Development board, Bug Fixes board, and activity history.
- **Turn ideas into clear work.** Record the problem, intended outcome, scope, acceptance criteria, and implementation plan on a card.
- **Connect your coding tools.** Use MCP—the connection that lets an AI tool read and update the board—to work from different accounts and computers.
- **Make handoffs explicit.** Track owners, dependencies, phases, milestones, and releases so the next session can see what comes next.
- **Separate implementation from verification.** Keep test plans and evidence alongside the work, with readiness and completion checks.
- **Keep supporting context close.** Attach screenshots and documents, link GitHub issues or pull requests, and review roadmap changes over time.

## A practical handoff

1. Define a feature and its acceptance criteria in ProjectKanban.
2. Ask Codex to read the card, implement the agreed work, and update its status and evidence.
3. On another computer, ask Claude Code to read that card and continue the review or testing.
4. Record any bug on the same product's Bug Fixes board. Close the work when its verification requirements are satisfied.

Each tool needs its own configured access. The shared record is the saved roadmap and cards; chat transcripts and local code changes are not automatically synchronized. Git remains the home for source code. ProjectKanban does not start or supervise background coding agents.

## See it in use

![Magic Diagram development board showing an active product's backlog, implementation work, and review queue](docs/images/magic-diagram-board.jpg)

*Magic Diagram is another real product tracked in the same installation. These screenshots show work in progress, including items still awaiting review and verification.*

## Start here

- **Review product direction:** [Version-controlled product requirements, decisions, and roadmap](.planning/PRD.md) and the in-app **Product docs** page.
- **Host it for your tools:** [Central deployment and multi-computer setup](docs/central-deployment.md).
- **Connect Codex or Claude Code:** [MCP setup and troubleshooting](docs/mcp.md).
- **Define how agents should work:** [Planning, handoffs, and verification](docs/agent-workflow.md).
- **Share the project:** [Public introduction, launch copy, and image captions](docs/launch-copy.md).

ProjectKanban is under active development. Check the [recorded verification results and remaining checks](docs/release-verification.md) before adopting it for your workflow. The in-app AI planner is optional and requires provider configuration; external coding tools can use MCP independently of that planner.

## Run one shared installation

**[Central deployment and multi-computer setup](docs/central-deployment.md)** covers Vercel + Neon, cost comparisons, two Codex and two Claude Code installations, separate credentials, concurrent work, and private data in a public-source project. Use one hosted database and one stable MCP URL; accounts and computers can differ. Connections authorize an explicit set of products; every workspace MCP operation names its target product.

This project is MIT licensed. Anyone can self-host their own installation; access to an operator's existing deployment is not included.

## Connect your coding tool

Open a product’s **MCP access** panel for step-by-step setup with copy buttons. Use `/api/mcp/workspace` for one connection across explicitly selected products. Existing single-product tokens and `/api/mcp` remain supported.

**[Complete MCP setup and troubleshooting guide](docs/mcp.md)** — Codex Desktop, exact header fields, multiple products, connection verification, and the separate optional OAuth setup.

## Import existing tasks

Use **Configure → Import CSV** to migrate an Airtable export. Preview the mapping, filter completed work, preserve historical Done records without inventing verification, and skip exact duplicate source rows. See the [CSV import guide](docs/csv-import.md).

## Run locally

1. Install dependencies with `npm ci` using Node.js 24.
2. Copy `.env.example` to `.env.local`. Create a Neon PostgreSQL database and enable Neon Auth with Better Auth on its branch. Set NEON_AUTH_BASE_URL to the branch auth endpoint and generate NEON_AUTH_COOKIE_SECRET with openssl rand -base64 32. Use the pooled URL for `DATABASE_URL` and the direct URL for `DATABASE_URL_UNPOOLED`. Configure an AI provider if you want to use the planner. For internal use, restrict account registration through Neon Auth.
3. Apply the database schema with `node --env-file=.env.local node_modules/drizzle-kit/bin.cjs migrate`.
4. Set `AUTH_ALLOWED_EMAILS` to the first owner's email and verify that email in Neon Auth. Existing product owners and explicitly assigned product members retain application access. Public signup and social sign-in routes are blocked; an unexpired invitation permits signup for its exact email; a provider account alone does not grant workspace access. Configure Neon Auth email verification before inviting new collaborators.
5. Start the app with `npm run dev` and sign in at http://localhost:3000.

Set the same variables in Vercel before deploying. Use separate credentials and databases for production and development. Apply the migration to the target database before the first deployment.

## Workflow

1. Add sample products or create your own.
2. Record a product's roadmap and primary repository.
3. Add cards, move them with drag-and-drop, or edit their status and board from the detail panel.
4. Ask the AI planner for a set of changes. Review the field changes and apply or dismiss the proposal.
5. Inspect Activity to see updates and their source.

The first release uses private product catalogs per Neon Auth user. The application checks product ownership or explicit membership on every API operation. Product revisions catch stale manual edits and AI plans, and PostgreSQL transactions commit card changes and activity together. Signed GitHub and Vercel webhooks can attach PR, CI, and deployment evidence; configure them under Configure. The product catalog, data model, and planner scope support 20 or more products in one database.

## Verification after setup

- Create two products and confirm each has independent cards and roadmap.
- Sign in as a second user and confirm access to the first user's product returns 404.
- Move a card within a column and across columns, then reload.
- Move a bug to Closed after recording verification evidence.
- Generate an AI proposal, edit a card, and confirm the proposal can no longer apply. Generate a fresh proposal and check the card and activity updates after approval.

## Public source and private data

Use one public source repository. Keep live products, bugs, roadmaps, and history in your private Postgres instance. Store keys in deployment environment variables. Keep real exports and seed data outside the Git checkout. Review tracked files and Git history before publishing. Anyone running this app supplies their own Neon Auth, database, and optional AI provider configuration. AI planning sends the selected product roadmap and card context to the configured model provider.

## AI planner privacy

External planning starts off for every product. Enable it in the product's Roadmap settings. For each request, choose whether to include the current roadmap and which cards to include. The preview shows the destination, prompt, product name, and selected context. The server checks the product revision and rejects a request if the displayed AI connection has changed. OpenRouter requests require zero-data-retention routing with data collection denied. Direct OpenAI requests set response storage off. For OpenAI and Anthropic, remaining retention behavior depends on the provider and your account terms. Test with fictional products before adding real projects.

For an installation default, set `PLANNER_AI_PROVIDER` to `openrouter`, `openai`, or `anthropic`, then set the matching API key and optional model from `.env.example`. Anyone with planner access in that installation can use the server key. Leave the server key unset when you want each user to supply their own.

To enable personal keys, generate a 32-byte hex secret with `openssl rand -hex 32` and set `AI_CREDENTIAL_ENCRYPTION_KEY` on the server. Keep it stable across deployments. A lost or changed secret requires users to replace their saved provider keys. In the sidebar, open **AI Provider**, select a provider, enter a model identifier and key, and save. Use **Test connection** to send a short prompt without board data. The connection test uses the active account's API credits. Remove the personal key to revert to the installation default, if one exists.

## Contributing with agent skills

Repo-local workflows live in `skills/`. Use `projectkanban-design` for UI work, `projectkanban-design-review` for review, `projectkanban-planning` for specs and tickets, and `projectkanban-architecture` for domain and backend design. See the [design and planning guide](docs/design-and-planning.md) for conventions and upstream references.

## Agent workflow

Connect a product, then copy the opt-in workflow from **MCP access → Add agent workflow guidance** into the coding project’s instructions. [Workflow, structured cards and bug reporting](docs/agent-workflow.md) explains activation, quality checks and MCP updates. Connecting MCP alone does not install skills or run background work.

For isolated multi-agent development, see the [Sandcastle orchestration pilot](docs/orchestration.md). ProjectKanban remains the planning and evidence record; GitHub remains the code and pull-request record.

## Planning and tracking work

Use **Configure** to create releases and compare saved roadmap versions. Assign release, phase, milestone, owner, and topic tags in card details. Use **Plan product** to work through a draft and publish the reviewed roadmap and backlog cards together. Saved views persist to your account. Planning drafts have explicit account Save/Load actions plus local autosave. Readiness flags blocked cards, serious bugs, and fixes awaiting verification.

Run `node --test tests/*.test.mjs` and `npm run typecheck` before a release. Use the fictional samples to verify the authenticated workflow after applying migrations.


### Vercel AI Gateway

A Vercel deployment with OIDC enabled can use AI Gateway as the planner default. A deployment can also set `PLANNER_AI_PROVIDER=vercel` explicitly. Set `AI_GATEWAY_API_KEY` as a server-side secret for environments without Vercel OIDC. Override the default model with `AI_GATEWAY_MODEL`. Saved personal connections still take precedence.

## Attachments and quality controls

Save a card, then use **Attachments** to paste screenshots, drop files or choose a file. PNG, JPEG, WebP, PDF and UTF-8 text/Markdown/CSV/JSON files are supported. Images have inline previews; documents download. Each file is limited to 2 MB, and a product to 50 MB. Files are stored privately in PostgreSQL; no public object URL or additional storage service is required. Attachment bytes are excluded from board history and MCP responses. These limits bound database storage cost; base64 storage adds about one third to the raw size. Owners and editors can add/remove files, and all members can download them. Use sanitized files; uploads are format-checked, not malware-scanned.

**Roadmap → Quality policy** lets the owner choose structured readiness requirements and enable explicit, audited readiness exceptions. Exceptions apply to one transition. Dependencies, failed tests and missing completion evidence remain protected.

**Plan product** supports editable AI drafts, real release/phase/milestone assignments and per-card test plans. Publishing commits the roadmap, release and cards together. Retry keys reject changed content and prevent duplicate cards.

Run `npm test` for local checks. For end-to-end MCP checks, use a dedicated test product and set `PROJECTKANBAN_MCP_URL`, `PROJECTKANBAN_MCP_TOKEN` and `PROJECTKANBAN_TEST_PRODUCT_ID`, then run `npm run test:mcp`. This creates one audit-visible test card, verifies retries/conflicts/gates, and closes that test card only after the checks pass. Never commit tokens.

Source code is available under the MIT license. Deployments, user data and credentials are not part of the source license.

## Release verification

See [the recorded acceptance results](docs/release-verification.md) for executed checks and remaining sign-in/browser checks. `npm run test:http` runs public HTTP access-boundary checks against production, or against `PROJECTKANBAN_BASE_URL`.

The lockfile fixes the tested dependency graph. Security overrides keep Neon Auth’s pinned Better Auth and Zod dependencies on patched versions. Review these overrides when upgrading Neon Auth; do not remove them without rerunning the audit and authentication checks.

### Human task boards

Choose a per-product human-task card style for operations work, with Name, Notes, Assignee, Status, Attachments, and Attachment Summary. SaaS products retain their software verification workflow. See [human tasks and board access](docs/human-tasks.md).

## Collaboration roadmap delivery

See [implemented features, activation steps, and acceptance limits](docs/roadmap-delivery.md). My Work, invitations, recurring tasks, agent claims/handoffs, integration event retries, outcomes, cycles, and release review extend the existing boards.
