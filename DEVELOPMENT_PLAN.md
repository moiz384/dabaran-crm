# Development delivery plan — Dabaran CRM

## Milestone 1 · Core implementation (this package)

- [x] Initial Next.js/TypeScript project structure
- [x] Separate `frontend/` (Next.js), `backend/` (Express API) and `shared/` (rules + API contract) packages
- [x] Responsive shared application shell inspired by the approved Figma design
- [x] PM-first Senior PM/PM dashboard with manager selection
- [x] Project table with Received, Started, Due, Status and next action
- [x] Four-role project/task creation, searchable clients and role-specific PM handoff
- [x] Shared duplicate warning, task requester/purpose and activity comments (without checklists)
- [x] Notification dropdown, full feed, marking read in local demo
- [x] PostgreSQL/Supabase schema with RLS and atomic PM assignment function
- [x] Domain tests (7) and HTTP API tests (11), all passing
- [x] Full production build and browser click-through of every page, modal and role

## Milestone 2 · Live database and authentication

- [x] Supabase project created; Google sign-in limited to dabaran.com and kinetic-flow.com
- [x] Migrations 0001–0012 applied to the live database (each tested first on a scratch Postgres)
- [x] Staff lifecycle from Google Workspace: roles from the `crm-*` groups, job title and department from Google profiles, hourly directory sync with preview (replaces CRM invitations)
- [x] Audit log written by database triggers (roles, departments, access, PM assignments, projects, payments)
- [ ] Tested with real staff in every role
- [ ] Real-time event notifications and end-to-end PM assignment conflict testing
- [ ] Full review of role-specific write permissions and database constraints
- [ ] Regression tests across all four roles and mobile layouts (partly automated today)

## Milestone 3 · Payment intake

- [ ] Access to payment.dabaran.com developer API/webhook docs
- [ ] Verified webhook signing and secret rotation
- [ ] Persist one-time and recurring payments idempotently
- [ ] Notify Admin/Senior PM/PM without duplicate project creation
- [ ] Reconcile renewals to original project, with payment history

## Milestone 4 · Shared communication

- [x] Gmail connection without stored keys (Vercel OIDC → Google workload identity → domain-wide delegation); Zoho dropped
- [x] Each signed-in person's own mailbox imported (last year) and synced every 5 minutes; nobody reads other people's unlinked mail
- [x] Shared inbox: folders (Inbox, Starred, Sent, Spam, Trash, All mail), reply / reply all / new email through Gmail with Cc, Bcc, formatting and attachments (≤ 3 MB sent)
- [x] Actions applied in Gmail: archive, delete to Trash, spam / not spam, star, mark unread
- [x] Manual linking of conversations to projects; each project page shows all its linked emails (read, reply, assign, tag there)
- [x] Email triage: assign a conversation to a staff member (notified; "Assigned to me" folder; they can read it) and shared colored tags with tag folders/filters
- [ ] Choosing who can read and send from shared addresses (projects@…) in the app
- [ ] Attachments over 3 MB; near-instant mail (Gmail push)
- [x] kinetic-flow.com connected: directory sync, Gmail, and linked accounts for people on both Workspaces

## Milestone 5 · Operational readiness

- [x] Staff administration (People & Roles, role capabilities, audit log)
- [x] Task board (Figma S04), Calendar and Reports
- [x] Editing projects (incl. status; PM handover for Admins/Senior PMs), tasks (incl. reassigning) and clients, open to everyone with task history and "last edited by"
- [ ] Fathom meeting imports and deterministic source linking
- [x] Notifications by email: one alert per person in their own Gmail inbox every few minutes (unread only), on/off in Settings
- [ ] Real-time notifications
- [ ] Deployment under the company domain
- [ ] Automated CI, production error monitoring, backups, security testing

## Explicitly excluded from MVP

- AI suggestions, AI-generated project changes, AI task automation ("Analyse email" was tried and removed in favour of linking, assignment and tags)
- Project visibility grants, budget-visibility approvals, restricted budget fields
- Mandatory task checklists or percentage completion bars
- Separate contacts-management module
