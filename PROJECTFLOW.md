# ProjectFlow

Team project management with persistent workspace data and hosted ChatGPT sign-in. The public landing page links to dedicated login and sign-up screens; `/app` requires sign-in. First sign-in creates a personal profile; users explicitly create or join workspaces. Each workspace has separate projects, tasks, activity and team roles.

## Available features

- Workspace overview and personal assigned-work dashboard.
- Projects with Kanban drag and drop, list, date-based timeline and monthly calendar views.
- Tasks with descriptions, priorities, status, one assignee, labels, start/due dates, a blocking dependency, comments and persistent checklists. Version-checked task duplication copies saved work into a fresh task with an unchecked checklist.
- Team workload summaries and drilldowns based on open tasks, plus profile preferences.
- Light, dark and system appearance with a device-local preference shared across the landing, authentication screens and app. Workspace records remain server-persisted.
- Blue visual design with larger cards and self-hosted Plus Jakarta Sans typography. The font's open license is included in `public/fonts/OFL.txt`.
- Top-right account dropdown for Preferences, home and Log out, with keyboard navigation and outside-click dismissal. The sidebar project area scrolls independently and keeps the workspace switcher and account footer reachable on short screens.
- Owner, admin, member and viewer permissions, enforced by the server at commit time. Optimistic task versions reject conflicting edits. Cyclic dependencies are rejected.
- Email-bound invitations with hashed, expiring, single-use tokens. Invitation links are generated for manual sharing; no email is sent. Signing in with the invitation email and explicitly accepting the invitation grants app membership.
- Personal assignment/comment notifications, read state, and workspace activity.
- Server-sent change events approximately every three seconds, with a fifteen-second browser refresh fallback. This synchronizes records; it does not provide shared-text editing, live cursors or presence indicators.
- Linear and ClickUp CSV/JSON snapshot imports with editable column/status mapping, validation, preview and external-ID deduplication. Up to 200 tasks and 2 MB per file. Members must already exist. Comments and dependencies are not imported. There is no live account sync.
- Workspace JSON export. Optional, clearly marked sample project, created only by an explicit selection.
- Responsive desktop and mobile interface, keyboard navigation, native modal focus management, reduced-motion support.

## AI planning setup pending

The planner screen is explicitly disabled until a model connection is available. `/api/plan` authenticates and validates the caller and returns a clear 503 setup message. It does not call a provider or manufacture an AI response. Enable OpenAI Developers in the build conversation and follow its API-key skill approval to provision a server secret and finish the provider integration. Never put credentials in the browser, source or hosting manifest.

## Storage and operation

`.openai/hosting.json` declares the hosted `DB` D1 binding. The Sites deployment provisions storage and applies the migration under `drizzle/`. Runtime handlers never create or alter tables. Projects are bounded to 100 per workspace and tasks to 1,000 per workspace; one account can create up to 20 workspaces.

Authentication is owned by Sites. Production sign-in/sign-out endpoints are normal top-level navigations, and every data API checks signed-in identity and workspace membership. Site sharing and app membership are separate access checks.

## Development and verification

Use Node 22.13 or newer. Install the locked dependencies, then:

```text
npm run db:generate
node --test tests/flow.test.mjs tests/import-parser.test.mjs
node node_modules/typescript/bin/tsc --noEmit
npm run build
```

The generated SQL and Drizzle snapshot/journal must be committed together. For local preview only, after the first build apply each pending migration once:

```text
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_kind_iron_lad.sql
npm run dev
```

Portable development uses the starter's loopback-only mock sign-in. It is excluded from production. Production and local databases are separate; local QA records are not deployed. Follow the Sites skill source helper and deployment tools to publish the built artifact.

Validation performed: 26 backend tests and 9 parser tests, TypeScript, production Worker build, and local Chrome checks for onboarding, create/edit persistence, timeline/list rendering, Linear CSV import/reload, mobile layout/navigation and two-tab server-sent updates. This expansion additionally checked anonymous landing/API boundaries, login and invitation routing, unsafe return URLs, checklists, duplication, calendar/workload, mobile entry pages, and light/dark/system theme persistence. Multi-user access and concurrency were exercised with separate backend test identities; a hosted two-user session has not been exercised.

Import format references: [Linear exports](https://linear.app/docs/exporting-data), [ClickUp exports](https://help.clickup.com/hc/en-us/articles/6310174308631-Export-List-and-Table-views).
