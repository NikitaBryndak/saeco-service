# Implementation status

What exists in the code today, how it was verified, and what is deliberately not built yet. Design: [`backend-design.md`](backend-design.md). Plan: [`implementation-plan.md`](implementation-plan.md).

## Built

**Phase 0 — foundation**

| Area | Where | Notes |
|---|---|---|
| Mongo connection, env routing, transactions | `src/lib/mongodb.ts` | Bare URI → `dev_saeco` outside Vercel production. Connects lazily (the build never needs a DB). Transactions need a replica set |
| Roles and access | `src/config/access.ts`, `src/lib/role-*.ts`, `src/models/role.ts` | Page catalog + dynamic roles with group grants and per-page overrides. `adminOnly` pages cannot be delegated. System roles: client, manager, master, admin |
| Auth | `src/lib/auth.ts`, `src/app/api/auth/*` | next-auth credentials (phone + password); SMS OTP registration and password reset; magic-link activation for accounts created by staff |
| Route gate | `src/proxy.ts` | Next 16 "proxy": session token only, no DB hit; API guards re-check every call |
| API guard | `src/lib/guards.ts` | Session → active account → scope → same-origin on writes → per-user rate limit |
| Rate limiting, audit, SMS | `src/lib/rate-limit.ts`, `audit.ts`, `sms.ts` | DB-backed limiter (atomic), append-only audit log, Kyivstar adapter with mock mode |
| Admin | `src/app/api/admin/*`, `/dashboard/admin/*` | Create users (pending + SMS link), change role, deactivate; audit-log viewer. Cannot demote/deactivate yourself or the last admin |

**Phase 1 — repair core**

| Area | Where | Notes |
|---|---|---|
| State machine | `src/lib/repair/rules.ts` | Pure functions. One table says who may do what from which status; API and UI both use it |
| Service layer | `src/lib/repair/service.ts` | Compare-and-set on `(status, version)` inside a transaction with the event insert; audit and notifications after commit |
| Models | `src/models/serviceJob.ts`, `jobEvent.ts`, `notification.ts` | Quote versions embedded in the job; timeline is append-only |
| API | `src/app/api/jobs/*`, `public/*`, `notifications/*`, `masters` | Public request form, public tracking + quote decision by secret link, manager walk-in, role-scoped list/detail/actions |
| UI | `/request`, `/track/[token]`, `/login`, `/register`, `/activate`, `/dashboard/*` | Client cabinet, manager board, workshop queue, admin pages, notification bell |
| Money helpers | `src/shared/money.ts` | Integer kopiyky everywhere |

Repair flow: request → manager registers device → master claims or is assigned → findings → manager issues quote (discount cap 10%, admin may exceed) → client approves via link, cabinet, or manager records a phone approval → repair (with parts-waiting loop) → QA accept/reject → ready. Cancellation is a flag that freezes the status; only an admin can undo it.

## Verified

- `npm test`: 20 files, 1907 tests (in-memory MongoDB replica set). Includes a 1600-case matrix of every actor × action × status, concurrency tests (parallel claims, double approval, racing decisions, OTP guessing, rate-limit bursts), atomicity (event write fails → job unchanged), data-leak checks on the client and public views, and an HTTP-level role × endpoint matrix.
- Mutation spot-check: 22 deliberate bugs (dropped ownership check, dropped compare-and-set, leaked fields, off-by-one limits, skipped OTP check, …) were applied one at a time; the suite failed for every one.
- `tsc --noEmit` and `eslint` clean. `next build --webpack` passes.
- Browser walkthrough (local DB): public request → manager → master → quote → client approves on the tracking page → repair → QA → ready; client cabinet; admin pages; role redirects; open-redirect attempt; 390px layout.
- The walkthrough found one leak the tests had missed (the client's job **list** showed the master's name). Fixed, with a regression test that fails against the old code.

## Cabinet overhaul (design, usability, task distribution, data, storage)

Design follows the RestAL cabinet ("Panels"): a left rail with grouped navigation and a drawer on phones, a sticky top bar with breadcrumb and bell, a photo header band per page, layered dark surfaces with a single red accent, status colours only on data, KPI strips, skeletons, empty states and toasts. Tokens and components live in `src/app/cabinet.css` (everything under `.cab`); the display face is Unbounded, body stays Sofia Sans. The public request/tracking/sign-in pages use the same system.

| Area | What changed |
|---|---|
| Usability | Overview per role (manager, master, client, admin). Jobs board with tabs ("needs your action", open, unassigned, urgent, overdue, waiting for client, archive) with live counts, list and kanban views, sorting, search, URL-addressable state (`?tab=&view=&job=`), a slide-over with tabs (overview, photos, history with internal notes, client and machine history), `/` focuses search, Esc closes the drawer |
| Task distribution | "Whose move is it" is defined once (`src/lib/repair/flow.ts`: `ballWith`, `nextStep`) and mirrored by MongoDB filters (`filters.ts`); a test runs both over every status combination. Manager sees each master's load and assigns from the card; masters press "take next" (urgent first, then earliest deadline, then oldest; race-safe) and are capped at 8 self-claimed jobs; follow-up flag when a quote waits for the client more than 24 h; SLA overdue flag |
| Data | Structured intake: fault category, accessories left with the machine, canonical brand names (Cyrillic and alternate spellings map to one brand), normalised serial numbers, machine history by serial, client history by phone, internal notes outside the state machine (no version conflicts), statistics (counts by status and by ball, pipeline value, 7-day throughput, average time to ready, oldest waiting) in one aggregation |
| Storage | Photos in MongoDB GridFS (no new vendor): types decided by magic bytes, 4 MB and 12-per-job caps, per-photo "visible to client" flag, no orphaned bytes if saving metadata fails. The browser downsizes photos before upload (a 5.6 MB photo became 0.7 MB in the walkthrough). New indexes: `device.serial`, `urgency + updatedAt`, `closedAt` |

New endpoints: `GET /api/jobs/stats`, `GET /api/jobs/workload`, `POST /api/jobs/claim-next`, `GET /api/jobs/[id]/related`, `POST /api/jobs/[id]/notes`, `GET|POST /api/jobs/[id]/attachments`, `GET|PATCH|DELETE /api/jobs/[id]/attachments/[aid]`; the list accepts `focus`, `sort`, `scope=archive`.

Verification: 2,032 tests in 25 files (added: ball/filter consistency, distribution under concurrency, WIP limit, notes, history, attachments incl. type spoofing and visibility, formatting helpers); a second round of 12 deliberate bugs (filters, WIP limit, claim order, notes permission, photo visibility, type sniffing, cross-job access, orphaned bytes, search and stats scoping) all caught; browser pass as manager, master and client at 1365 px and 390 px (no horizontal overflow). Not covered by automated tests: the React screens themselves (checked in the browser), and `downscaleImage` (browser-only).

Known limits: kanban loads at most 100 open jobs; a master can only attach photos to jobs assigned to them; the client sees staff-approved photos in their drawer but they are not shown on the public tracking page; no drag-and-drop between kanban columns (state changes go through the action buttons by design).

## Clients

- The "Клієнти" menu block (`/dashboard/clients`) is open to whoever has the store pages (manager, director, admin). Staff search by phone, surname or first name, and can add a client (first name, last name, phone) only from that search. The client card lists their repairs and starts a new one.
- Every repair and loaner agreement belongs to a registered client. Intake and loaner checkout start with the client search, and the API refuses a phone that is not registered. The public request form asks for first name, last name and phone, and registers an unknown sender.
- A client record is a user account keyed by phone. A phone already on record keeps its stored name. There is no screen to correct a client's name or phone yet. Repairs sent through the web form before this change have no record until the client is added with the same phone.

## Workshop workflow

- Intake distinguishes an appliance accepted on site from a phone enquiry. Cabinet staff can add a photo immediately after saving the job. The board distinguishes the repair queue, director review and appliances awaiting collection; age starts at physical intake.
- Technicians submit actual work and parts. The director can correct, return or approve the report. An increase above an already approved quote requires renewed client consent. The client sees the final amount when ready without seeing the internal report.
- Accountants log contact, appointments, cash and pending transfers. An administrator verifies bank receipts and confirms physical handover. Only then does the repair move to the archive. Reports separate cash and bank, record expenses and show repair totals.
- Ready SMS is explicit, with manual calling available. Local SMS uses the existing mock transport unless provider credentials are configured. The status shows operator submission, not delivery.
- «Рекомендовано до замовлення» is its own menu page with the same need and replenishment lines as the parts ordering list, without the order history.
- The «Фінанси» menu block (accountant, admin): «Касові операції» (cash register with its full journal, manual cash income, expenses, collections), «Розрахунки та облік», «Послуги» (price list by type: repair, replacement, rental, other), «Запчастини» (grouped by coffee machine brand), «Складські товари» (goods and parts by category), «Дебітори», «Орендарі» and «Рухи».
- Stock is one catalog shared with the resources workspace. Each item has a total and the pieces standing in the shop and the workshop; the warehouse holds the rest. Receipts go to the warehouse; transfers, write-offs and inventory counts name the place. Repairs use up workshop pieces first.
- Tenants are charged one or more sums every month. Changing a sum or ending a lease applies from a chosen month and never rewrites earlier ones. Payments go to the cash register, or to the bank when an administrator records them. The office list is loaded with `npx tsx --env-file=.env.local scripts/seed-tenants.mts <database>`.
- Debtors are ready repairs not yet paid for and rent left unpaid for past months. A repaired appliance is still not handed over before payment.
- The resources workspace tracks part movements and loaner checkout/return. Repair suggestions use reviewed completed work and do not modify the worksheet or inventory.

## Not built yet

| Item | Why / when |
|---|---|
| Invoices and master payouts | Not part of checkout and ledger |
| Sales and deferred product orders | Outside the repair workflow; «Дебітори» marks deferred orders as work in progress |
| Products (Магазин → Продукція) | Menu item and a "work in progress" page only |
| Telegram bot and cards | Not started |
| Documents (intake receipt, act, warranty card) | Not started; photos are done (see above) |
| Role-editing API and UI | The model and evaluation are complete and tested; there is no screen to create custom roles yet |
| Password-reset screen | The API (`/api/auth/send-otp` + `reset-password`) works and is tested; there is no page for it |
| CSP with nonces, `.env` secrets management | Not started |
| Holiday calendar for SLA | SLA skips weekends only |

## Deviations from the design docs

- No `orders` base collection yet: the repair job is its own aggregate (`ServiceJob`). A base will be introduced when the second kind (sale) arrives.
- Quotes are embedded in the job (versioned), not a separate collection.
- No `machines` collection: the device is a snapshot on the job; history is queried by serial number.
- The "Roles and access" admin page was removed from the catalog until it exists.

## Operational notes

- **Windows + Turbopack:** `next build` (Turbopack) fails locally with "create symlink … mongoose" because Windows needs symlink privilege (Developer Mode). `next build --webpack` and `next dev --webpack` work. Linux builds (Vercel) are not affected **[INFERENCE: not tested here]**.
- **Before the first deploy:** set `MONGODB_URI` (Atlas), `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, and the Kyivstar variables; run `npm run seed` with `SEED_ADMIN_PHONE` / `SEED_ADMIN_PASSWORD`. Without Kyivstar credentials production refuses to send SMS (by design), so registration and activation links will fail until they are set.
- Kyivstar: sender name (alpha name) registration and the sandbox → production switch are still to be checked **[V]**.
