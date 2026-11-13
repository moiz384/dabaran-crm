# Dabaran · Project Intelligence CRM

Initial development milestone based on the approved [Dabaran CRM Figma designs](https://www.figma.com/design/XpgypfkGmexT9oDXrwZppK/Dabaran-Project-Intelligence-Portal-UX-Wireframes).

**Status:** frontend, backend API and core business rules implemented and tested; database migration prepared, not applied. Demo mode runs locally with no database. **Not production ready or deployed.** All seed company names, people, budgets, and email addresses are illustrative.

## How it fits together

```
 Browser ──► frontend (Next.js, :3000) ──/api/*──► backend (Express API, :4000) ──► Supabase Postgres
                 UI only                              business rules, data access       RLS + triggers
                      └──────────── both import ──► shared (types, rules, API contract)
```

- **frontend/** draws the screens. It never talks to the database; every read and write is an HTTP call to `/api/...`, which Next.js forwards to the backend.
- **backend/** is the only thing that touches data. It checks who is calling, validates input with the shared business rules, and reads/writes the database.
- **shared/** holds the code both sides must agree on: data types, business rules (`domain.ts`) and the API contract (`api.ts`).

## Stack

| Part     | Technology                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------ |
| frontend | Next.js 16 (App Router), React 19, TypeScript, CSS Modules, Lucide icons                         |
| backend  | Node.js 22+, Express 5, TypeScript (run with `tsx`, bundled with `tsup`)                         |
| shared   | Plain TypeScript, no dependencies                                                                |
| data     | Supabase: Auth (Google sign-in), PostgreSQL, Row Level Security, `assign_pending_project_pm` RPC |
| tooling  | npm workspaces, Node's built-in test runner, Prettier                                            |

## Run the demo locally

Prerequisites: Node.js 22 or newer and npm.

```bash
cd dabaran-crm
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
npm install
npm run dev
```

`npm run dev` starts both servers: the API on **http://localhost:4000** and the web app on **http://localhost:3000** (open this one). In the header profile menu, switch between **Admin, Senior PM, Project Manager, and Production** personas. Demo data lives in the API server's memory: it is shared by every browser and resets when the backend restarts, or when you click **Reset demo**.

Run one side only with `npm run dev:backend` or `npm run dev:frontend`.

## Commands (from the repository root)

| Command             | What it does                                                      |
| ------------------- | ----------------------------------------------------------------- |
| `npm run dev`       | Backend + frontend in watch mode                                  |
| `npm test`          | Business-rule tests (shared) and HTTP API tests (backend)         |
| `npm run typecheck` | TypeScript check of all three packages                            |
| `npm run build`     | `backend/dist/server.js` + Next.js production build               |
| `npm run format`    | Prettier for the whole repository (`format:check` to verify only) |

Production start after a build: `npm start -w @dabaran/backend` and `npm start -w @dabaran/frontend`.

### What the tests cover

`shared/tests/domain.test.ts` — business rules:

1. Everyone can create projects; Production cannot select a PM on creation.
2. Production-created project alerts reach all Senior PMs.
3. The first PM assignment resolves the shared alert; a second reviewer sees the existing assignment.
4. Production cannot complete the PM assignment itself.
5. Tasks preserve requester/purpose and activity; duplicate suggestions work without checklists.
6. Payment IDs are deduplicated and recurring payments link to existing projects; dates and budgets are validated.
7. Clients require a legal name.

`backend/tests/api.test.ts` — the real Express app over HTTP: health check, per-user workspace and notifications, unknown users rejected, the full Production → Senior PM handoff, task status/activity, input validation errors, mark-all-read, the disabled payment webhook, 404s, and live-mode authentication (no token → 401, no Supabase config → 503).

## API

All endpoints are under `/api` and use JSON; errors are `{ "error": "message" }`. The full contract with request/response types is in [shared/src/api.ts](shared/src/api.ts).

| Method | Path                                 | Purpose                                               |
| ------ | ------------------------------------ | ----------------------------------------------------- |
| GET    | `/api/health`                        | Liveness + mode (`demo` / `live`), no sign-in         |
| GET    | `/api/workspace`                     | Everything the signed-in member can see               |
| POST   | `/api/projects`                      | Create a project                                      |
| POST   | `/api/projects/:projectId/assign-pm` | Admin / Senior PM assign a PM (first one wins)        |
| POST   | `/api/tasks`                         | Create and assign a task                              |
| POST   | `/api/tasks/:taskId/activity`        | Comment and/or change status                          |
| POST   | `/api/clients`                       | Add a client                                          |
| POST   | `/api/notifications/read-all`        | Mark own notifications read                           |
| PUT    | `/api/me/avatar`                     | Upload own profile photo (raw JPEG/PNG/WebP, ≤ 2 MB)  |
| DELETE | `/api/me/avatar`                     | Remove own profile photo                              |
| POST   | `/api/demo/reset`                    | Restore demo data (demo mode only)                    |
| POST   | `/api/payment-portal/webhook`        | Returns **501** until the portal contract is verified |

**Who is calling:** in live mode the frontend sends `Authorization: Bearer <Supabase access token>`; the backend verifies it and queries the database _as that user_, so Row Level Security still applies. In demo mode the `X-Demo-User` header picks a seeded member (ignored in live mode).

## Connect Supabase (next milestone)

1. Create a Supabase project and configure Google OAuth on the Auth provider page.
2. Run the migrations in `backend/supabase/migrations/` **in order** in the Supabase SQL Editor: `0001_crm_core.sql` (tables, roles, permissions), then `0002_profile_avatars.sql` (profile photos: `avatar_url` column, public `avatars` storage bucket where each user may only write their own folder, `set_my_avatar` function), then `0003_staff_departments.sql` (fixed department list; nobody can change their own role from the app). New accounts start with their Google photo when it has one. Admins set each person's role and department in **Settings → Staff**.
3. Create the first Admin in Supabase Auth, then assign the Admin role from the SQL editor using a **verified Auth user UUID**. New accounts default to Production; nobody can promote themselves via the UI.
4. Switch both sides to live mode:

```env
# backend/.env
DEMO_MODE=false
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_PUBLISHABLE_KEY=your-publishable-key

# frontend/.env.local
NEXT_PUBLIC_DEMO_MODE=false
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
API_URL=http://localhost:4000   # where the backend runs
```

5. Configure the Auth redirect callback (`https://your-host/auth/callback`) and validate role and RLS behavior with real test accounts before deployment.

### Zoho sign-in

Zoho is connected to Supabase as a **custom OIDC provider**, so it uses the same Supabase session, callback and backend checks as Google; no extra server code is involved.

1. In Supabase → Authentication → Sign In / Providers → **Custom Providers** → New provider → _Auto-discovery (OIDC)_:
   - Identifier: `custom:zoho`
   - Issuer: `https://accounts.zoho.com` (use your Zoho data centre: `.eu`, `.in`, `.com.au`, …)
   - Scopes: `openid email profile`
   - Copy the read-only **Callback URL** the form shows.
2. In the [Zoho API Console](https://api-console.zoho.com/) create a server-based client with that Callback URL as the redirect URI. Paste its Client ID and Client Secret back into the Supabase form and save.
3. Set `NEXT_PUBLIC_ZOHO_PROVIDER_ID=custom:zoho` for the frontend and rebuild. Until it is set, the Zoho button says Zoho sign-in is not available yet.

Notes: Zoho returns a verified email, so a person who signs in with Google and with Zoho under the same address is linked to one account (check this with a test account). Users whose Zoho account lives in a **different data centre** from the issuer above may not be able to sign in, because Supabase exchanges the code at the configured issuer only. Keep everyone on one data centre, or test cross-region accounts before rollout.

## Deploy to Vercel

The repository deploys as **two Vercel projects** from the same GitHub repo. Create the backend first, because the frontend needs its URL.

**1. Backend (API)** — Add New → Project → import the repo:

| Setting          | Value                                                                         |
| ---------------- | ----------------------------------------------------------------------------- |
| Project name     | e.g. `dabaran-crm-api`                                                        |
| Root Directory   | `backend`                                                                     |
| Framework Preset | Other (build settings come from `backend/vercel.json` — leave defaults)       |
| Env variables    | `DEMO_MODE=true` (live: `false` + `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`) |

`npm run build:vercel` bundles the whole API into one self-contained function (`backend/.vercel/output`, Vercel Build Output API), so the deployment does not rely on Vercel compiling TypeScript or resolving workspace packages. Check it at `https://<backend-domain>/api/health`.

**2. Frontend (web app)** — Add New → Project → import the same repo again:

| Setting          | Value                                                                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project name     | e.g. `dabaran-crm`                                                                                                                                                        |
| Root Directory   | `frontend`                                                                                                                                                                |
| Framework Preset | Next.js (auto-detected)                                                                                                                                                   |
| Env variables    | `API_URL=https://<backend-domain>` (no trailing slash), `NEXT_PUBLIC_DEMO_MODE=true` (live: `false` + `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) |

`API_URL` and `NEXT_PUBLIC_*` are read at **build** time — after changing them, redeploy the frontend.

**Demo mode on Vercel:** the API runs as serverless functions, so the in-memory demo data can reset after idle periods or differ between concurrent instances. That is fine for showing the UI; for dependable data connect Supabase (live mode is stateless and suits Vercel). Demo mode has no sign-in, so anyone with the link can view and edit the illustrative data.

Outside Vercel, the backend is a normal Node server: `npm run build -w @dabaran/backend && npm start -w @dabaran/backend`.

**Security:** `SUPABASE_SERVICE_ROLE_KEY` and `PAYMENT_PORTAL_WEBHOOK_SECRET` belong only in `backend/.env` — never in `frontend/` or any `NEXT_PUBLIC_` variable. The backend uses the user's own token for CRM data, so database policies keep enforcing shared visibility and role-limited writes. Do not grant public registrations Admin automatically. The `assign_pending_project_pm` SQL function locks the target row so two Senior PMs cannot overwrite one another's initial assignment.

### Project and task rules already represented

- **Admin, Senior PM, PM, Production:** may create projects and tasks; every authenticated team member can view project names, statuses, and budgets.
- **Production project creation:** Project Manager selector disabled (and ignored by the API). All Senior PMs receive actionable notifications; the first assignment resolves the alerts.
- **Project creation:** searchable client typeahead, department, optional USD budget, planned start, due date, similar-project review.
- **Task creation:** project, assignee, requested-by, optional purpose, description, planned start and due date. No mandatory checklist.
- **Task detail:** requester, created-by, assignee, received date, actual start, due date, status, and chronological activity/comments.
- **Dashboard:** PM roster selection, current PM projects, next action, due dates, and blockers—not arbitrary percentage progress.
- **Status:** `planning`, `in_progress`, `on_hold`, `completed` for projects; tasks `todo`, `in_progress`, `blocked`, `completed`. An overdue indicator is derived from due date rather than stored as progress.

## Connected-service status

| Integration           | Included now                                                   | Needs to become live                                                                                          |
| --------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Google sign-in        | Sign-in UI, Supabase OAuth callback and session/proxy scaffold | Configure Supabase provider, test real accounts                                                               |
| Zoho sign-in          | Sign-in button wired to a Supabase custom OIDC provider        | Create the provider in Supabase + Zoho API Console, set `NEXT_PUBLIC_ZOHO_PROVIDER_ID`, test real accounts    |
| `payment.dabaran.com` | Database schema, idempotency business logic, disabled webhook  | Confirm portal API/webhook signing format, verify event authenticity, handle retry/renewal and reconciliation |
| Gmail/Zoho mail       | Shared inbox UI, mailbox/permission tables                     | OAuth, safe token storage, mail sync, authorized read/reply and manual project matching                       |
| Fathom                | Integration placeholder only                                   | API credentials, allowed source fields, meeting/project linking                                               |

**Payment endpoint intentionally returns HTTP 501** until the real payment portal's signing/API contract is known. This prevents unverified requests from masquerading as successful payments. The demo does not send email or claim that a payment was received.

## Project structure

```
dabaran-crm/
├── package.json                 npm workspaces + root scripts (dev, test, build, typecheck, format)
│
├── shared/                      @dabaran/shared — used by BOTH sides
│   ├── src/domain.ts            Data types and business rules (permissions, create/assign logic)
│   ├── src/api.ts               HTTP contract: endpoints, request and response types
│   └── tests/domain.test.ts     Business-rule tests
│
├── backend/                     @dabaran/backend — Express API server
│   ├── src/server.ts            Local entry point: loads .env, starts listening
│   ├── src/createApp.ts         Builds the app: public routes → authenticate → CRM routes → errors
│   ├── src/vercel.ts            Vercel entry (no listen); bundled by scripts/build-vercel.mjs
│   ├── src/config.ts            Environment variables
│   ├── src/http/                auth.ts (who is calling), body.ts (input parsing), errors.ts
│   ├── src/routes/              workspace, projects, tasks, clients, paymentPortal
│   ├── src/repositories/        CRMRepository interface + DemoRepository (in-memory) and
│   │                            SupabaseRepository (live database)
│   ├── src/data/seed.ts         Illustrative demo data
│   ├── supabase/migrations/     PostgreSQL schema, RLS policies and PM-assignment RPC
│   ├── tests/api.test.ts        HTTP API tests
│   └── .env.example
│
└── frontend/                    @dabaran/frontend — Next.js web app
    ├── src/app/                 Routes: / (CRM), /login, /auth/callback (Supabase sign-in)
    ├── src/components/
    │   ├── CRMApp.tsx           App shell: loads data, lays out sidebar/header, picks page + modal
    │   ├── app/                 Navigation state (page, selected record, open modal)
    │   ├── layout/              Sidebar, Header, NotificationBell, AccountMenu, GlobalSearch, banners
    │   ├── pages/               One folder per screen (dashboard, projects, tasks, clients, inbox,
    │   │                        notifications, assignments, settings)
    │   ├── forms/               Modals: ProjectForm, TaskForm, ClientForm, AssignPMModal + helpers
    │   └── ui/                  Small reusable pieces: Card, Pill, Stat, Modal, Button, Avatar…
    ├── src/lib/
    │   ├── api.ts               Typed client for the backend API
    │   ├── useCRM.ts            Data hook: loads the workspace, one action per user operation
    │   ├── config.ts            Demo-mode flag
    │   ├── selectors.ts         Read-only lookups and display labels
    │   ├── format.ts, options.ts  Formatting helpers and <select> option lists
    │   └── supabase/            Supabase clients — used ONLY for sign-in and the session cookie
    ├── src/styles/CRM.module.css  All UI styles, split into labelled sections
    ├── src/proxy.ts             Sends signed-out visitors to /login (skips /api)
    ├── next.config.ts           Forwards /api/* to the backend (API_URL)
    └── .env.example
```

**Where to start reading:**

- A screen: `frontend/src/components/CRMApp.tsx` → its folder in `frontend/src/components/pages/`.
- An endpoint: `backend/src/routes/` → `backend/src/repositories/` → the rule in `shared/src/domain.ts`.

**Adding a feature end to end:** add the request/response type to `shared/src/api.ts` → add the rule to `shared/src/domain.ts` (with a test) → add the method to `CRMRepository` and both repositories → add the route → add the call in `frontend/src/lib/api.ts` and an action in `useCRM.ts` → use it from a component.

## Next development steps

1. Compare the rendered app with the Figma source screen by screen (including responsive layouts) and build the missing Admin screens (People & Roles, Invite, Role Capabilities, Audit Log).
2. Create the real Supabase project, apply the migration, run role-by-role authorization tests against the API, and replace illustrative sample data.
3. Build secure payment webhook processing **only after** confirming payment portal specifications.
4. Connect authorized Google/Zoho shared mailboxes for reading, linking, and sending email.
5. Add Fathom sync, realtime notification delivery, deployment, and release hardening.

This is milestone 1, **not a finished, production-ready CRM**.
