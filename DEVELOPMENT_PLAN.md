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

- [ ] Supabase project created and Auth providers configured
- [ ] Migration reviewed, applied, and tested with real role accounts
- [ ] Admin onboarding/invitations, role assignments and user lifecycle
- [ ] Real-time event notifications and end-to-end PM assignment conflict testing
- [ ] Audit integrity, role-specific write permissions and database constraints reviewed
- [ ] Regression tests across all four roles and mobile layouts

## Milestone 3 · Payment intake

- [ ] Access to payment.dabaran.com developer API/webhook docs
- [ ] Verified webhook signing and secret rotation
- [ ] Persist one-time and recurring payments idempotently
- [ ] Notify Admin/Senior PM/PM without duplicate project creation
- [ ] Reconcile renewals to original project, with payment history

## Milestone 4 · Shared communication

- [ ] Gmail and Zoho OAuth / mailbox permission model
- [ ] Sync thread metadata and messages to client/project records
- [ ] Shared inbox and authorized replying without leaving the CRM
- [ ] Unassigned inbox and manual matching
- [ ] Safe retries, attachment handling, audit history

## Milestone 5 · Operational readiness

- [ ] Fathom meeting imports and deterministic source linking
- [ ] Task activity dashboard, timeline, staff admin and notifications
- [ ] Deployment under the company domain
- [ ] Automated CI, production error monitoring, backups, security testing

## Explicitly excluded from MVP

- AI suggestions, AI-generated project changes, AI task automation
- Project visibility grants, budget-visibility approvals, restricted budget fields
- Mandatory task checklists or percentage completion bars
- Separate contacts-management module
