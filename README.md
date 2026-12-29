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
2. Run the migrations in `backend/supabase/migrations/` **in order** in the Supabase SQL Editor: `0001_crm_core.sql` (tables, roles, permissions), then `0002_profile_avatars.sql` (profile photos: `avatar_url` column, public `avatars` storage bucket where each user may only write their own folder, `set_my_avatar` function), then `0003_staff_departments.sql` (fixed department list; nobody can change their own role from the app), then `0004_google_workspace_staff.sql` (only `dabaran.com` and `kinetic-flow.com` Google accounts can sign in; `staff_directory` table for the Google Workspace directory sync; email, job title and employee ID on profiles), then `0005_audit_log.sql` (Admin-only `audit_log` table, filled automatically by database triggers on role, department and access changes, PM assignments, new projects and payments), then `0006_email.sql` (shared inbox: Gmail mailboxes, conversations, messages and attachments, filled by the Gmail sync; conversations linked to a project are readable by all staff, unlinked ones only by Admins and that mailbox's readers), then `0007_gmail_sync.sql` (Gmail sync: import progress per mailbox, server-only functions that copy conversations in, remove deleted mail, and store bodies when a conversation is first opened), then `0008_own_mail_only.sql` (each person's own mail only: personal mailboxes are connected once their owner signs in and imported from their own Inbox; nobody, Admins included, reads other people's unlinked mail; removes mail copied for people who haven't signed in), then `0009_send_from_crm.sql` (a reply sent from the CRM joins the conversation it answers, matched by In-Reply-To / References), then `0010_mail_folders.sql` (Inbox / Starred / Sent / Spam / Trash / All mail folders from each person's own Gmail labels; re-imports mailboxes once to bring in Spam and Trash), then `0011_email_analyses.sql` (no longer used; 0012 removes its table), then `0012_email_triage.sql` (assign a conversation to a staff member, who is notified and can then read it; company-wide colored tags such as Urgent and Needs reply; removes the old email analyses), then `0013_notification_emails.sql` (email alerts: notifications remember when they were emailed; each person's on/off switch, on by default), then `0014_task_status_alerts.sql` (when a task's status changes, its assignee, creator and the project's PM are notified, never the person who changed it)), then `0015_mail_import_exclusions.sql` (Admins can keep a person's Gmail out of the CRM in People & Roles, e.g. directors with sensitive mail; works before they sign in, removes copies already imported, and is recorded in the audit log)), then `0016_edit_records.sql` (editing projects, tasks and clients: who may change what, PM handover for Admins and Senior PMs, task edits in the task history, and notifications when a task is reassigned or its due date moves)), then `0017_open_editing.sql` (everyone can edit any project, task or client, with "last edited by" on projects and clients; handing a project to another PM stays with Admins and Senior PMs), then `0018_kinetic_flow_clients.sql` (kinetic-flow.com mailboxes can email clients too), then `0019_linked_accounts.sql` (one person with accounts on both Workspaces: accounts with the same Employee ID are suggested in People & Roles, an Admin links them once, and the person gets one dashboard with both mailboxes in their Inbox; signing in with either account opens it)), then `0020_emails_youre_on.sql` (anyone can read a whole conversation they sent or were on To, Cc or Bcc of, even in a colleague's mailbox; so people whose Gmail is kept out, e.g. directors, still see the conversations they're part of)), then `0021_shared_mailbox_access.sql` (Admins choose who can read, or read and send from, each shared address in Integrations → Gmail mailboxes → Manage, and can remove a shared address; every change is in the audit log)), then `0022_comment_mentions.sql` (a task comment notifies the people on the task — assignee, creator, the project's PM and earlier commenters — and anyone @mentioned gets "mentioned you"; both by bell and email alert)), then `0023_due_reminders.sql` (daily at 9:00 Pakistan time: "Due tomorrow" and "Due today" to the assignee, and "Task overdue" the day after to the assignee and the project's PM; each sent once per task and due date), then `0024_task_review.sql` (task review steps — In review, Changes requested, QA approved, Sent to client — and SEO task types such as Keyword research or Link building → Guest post; on SEO projects Production submit work for review, the project's PM approves it, and approved work goes to the SEO department's Senior PMs to send to the client), then `0025_task_files.sql` (files and links on tasks: files are uploaded into the "Dabaran CRM" shared drive, a folder per project and task; everyone can see them, and adding or removing one is in the task's history), then `0026_upload_then_attach.sql` (uploaded files wait in the task's Drive folder until the person chooses "Add to the task", or discards them). New accounts start with their Google photo when it has one. Until the directory sync is running, Admins set each person's role and department in **People & Roles → Manage**; people the sync manages are edited in Google Admin instead.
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

### Who can sign in

Staff sign in with Google, using an account on one of the company's two Google Workspaces: `dabaran.com` or `kinetic-flow.com` (both can email clients). Someone with an account on both gives both accounts the same **Employee ID** in Google Admin; People & Roles then suggests linking them, and once an Admin approves it they are one person in the CRM (the main account keeps the role and records, the other account's Gmail appears in their Inbox with an account switch, and signing in with it opens the main account's dashboard via a one-time token from `POST /api/session/linked-account`). An Employee ID alone never links accounts: whoever runs one Workspace could set any ID. The list lives in `WORKSPACE_DOMAINS` (`shared/src/domain.ts`) and the `workspace_domains` table, so keep both in step. Every layer refuses other accounts: the database cancels the sign-up, the auth callback and page proxy sign the person out, and the API answers 403. Accounts that are deactivated (suspended in Google, or in no CRM group) are sent back to the sign-in page with a "no access" message.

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

| Integration           | Included now                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Needs to become live                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Google sign-in        | Live; limited to the dabaran.com and kinetic-flow.com Workspaces                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | —                                                                                                             |
| Google directory      | Keyless connection (Vercel OIDC → workload identity → service account with domain-wide delegation). **People & Roles → Sync from Google** previews, then applies roles from the `crm-*` groups and job title/department from Google profiles; an hourly Vercel cron keeps it current                                                                                                                                                                                                                                                                                                                                                                        | —                                                                                                             |
| Notification emails   | Every 5 minutes (Vercel cron), one email per person put straight into their own Gmail inbox (nothing is sent) listing new notifications still unread in the CRM; links open the notification (set `APP_URL` on the backend to the CRM's web address); on/off in Settings                                                                                                                                                                                                                                                                                                                                                                                    | Real-time (instant) alerts                                                                                    |
| `payment.dabaran.com` | Database schema, idempotency business logic, disabled webhook                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Confirm portal API/webhook signing format, verify event authenticity, handle retry/renewal and reconciliation |
| Gmail                 | Each signed-in person's own mailbox (last year) and shared addresses sync every 5 minutes; read, link to project, reply / reply all and new email sent through Gmail (in the sender's Sent folder, threaded), attachments both ways (up to 3 MB per email sent); folders (Inbox, Starred, Sent, Spam, Trash, All mail) and actions (archive, delete to Trash, spam / not spam, star, mark unread) applied in Gmail on your own copies; Cc/Bcc; each project page lists all its linked conversations (read, reply, assign, tag there); assign a conversation to a colleague (notification, "Assigned to me" folder) and shared colored tags with tag folders | Larger attachments (upload via storage), Gmail push notifications for instant mail                            |
| Google Drive          | Task files: **Upload files** (or drag and drop) on a task sends them in 3 MB pieces into the shared drive **Dabaran CRM**, as the dabaran.com admin from `GOOGLE_DIRECTORY_ADMINS`; needs the `https://www.googleapis.com/auth/drive` scope in that Workspace's domain-wide delegation. **Integrations → Test Google connection** checks it                                                                                                                                                                                                                                                                                                                 | —                                                                                                             |
| Fathom                | Integration placeholder only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | API credentials, allowed source fields, meeting/project linking                                               |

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

1. Compare the rendered app with the Figma source screen by screen (including responsive layouts).
2. Create the real Supabase project, apply the migration, run role-by-role authorization tests against the API, and replace illustrative sample data.
3. Build secure payment webhook processing **only after** confirming payment portal specifications.
4. Connect the Google Workspace mailboxes (Gmail sync and sending) behind the shared inbox that is already built.
5. Add Fathom sync, realtime notification delivery, deployment, and release hardening.

This is milestone 1, **not a finished, production-ready CRM**.
