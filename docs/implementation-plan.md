# Saeco Service — implementation plan (Restal patterns)

Companion to [`backend-design.md`](backend-design.md) (domain, workflows, permission matrix). This file says **how I would build it**, reusing what already works in the sibling `restal` project. Nothing here is implemented. **[V]** = needs verification or a business decision.

## 1. What I read in Restal and what I take from it

Restal: Next 15 App Router, MongoDB Atlas + Mongoose (one connection), next-auth v4 credentials, Twilio SMS OTP, GCS signed uploads, Telegram bot, external cron (cron-job.org), vitest. It already solves most of what Saeco needs: staff roles, a lead pool, a payment confirmation step, a ledger, an accountant's sheet, notifications, audit.

| Restal pattern | Where in Restal | Saeco use |
|---|---|---|
| **Page-access catalog + dynamic roles.** Roles grant *groups* of pages, with per-page overrides; `adminOnly` pages cannot be delegated; the flattened `allowedPages` rides in the session token so middleware needs no DB hit | `config/access.ts`, `models/role.ts`, `lib/role-eval.ts`, `lib/role-access.ts`, `middleware.ts` | Same mechanism. The four roles become system roles seeded from the catalog; the owner can later create a custom role (e.g. "senior master") without a deploy |
| **One guard per API area**: `requireSessionAccess(scopes, roles?)`, wrapped by area guards that add same-origin (CSRF) on writes and a per-user rate limit | `lib/role-access.ts`, `lib/accounting-guard.ts` | `requireRepairAccess`, `requireStockAccess`, `requireBooksAccess` built the same way |
| **Atomic pool claim.** A request enters `pool`; the first manager to take it wins via `findOneAndUpdate({status:"pool"})`; an optional cron auto-assigns after 15 min | `lib/lead-assignment.ts`, `config/lead.ts` | Repair/sale/rental enquiries enter a manager pool. The diagnosis queue becomes a master pool with a "take job" button |
| **Live Telegram cards.** One card per item per chat, edited in place on every transition; inline buttons | `telegram/lead-messages.ts`, `telegram/interactive.ts` | Master gets a job card with `Взяти` / `Готово`; manager gets quote-approved / part-arrived cards |
| **Single message registry**; call sites pass data, never text; every send logged in `MessageLog` | `config/message-templates.ts`, `telegram/message-log.ts` | `config/message-templates.ts` in Ukrainian. SMS only for OTP and activation links, sent through a `lib/sms.ts` provider adapter with a Kyivstar implementation (mock mode when credentials are absent, as in Restal) |
| **`createNotification`** = in-app bell + opt-in Telegram; client Telegram held outside 10:00–19:00 Kyiv | `lib/notifications.ts`, `models/deferred-telegram-message.ts` | Same, same send window |
| **Cron runner.** `defineCronJob({key, paramsSchema, defaults, run})` owns auth, DB connect, params, `JobRun` record, HTTP result. Params editable in an admin page. Scheduler is external | `lib/cron/runner.ts`, `config/cron-jobs.ts`, `lib/cron-job-org.ts` | Copy the runner. Jobs listed in §6 |
| **Payment confirmation.** Staff records a payment (`confirmed: false`); an accountant queue confirms it; only then does it count | `models/payment.ts`, `lib/payment-queue.ts` | **Not copied.** Decision: payments are recorded only by the books user, never through the website. So no queue and no `confirmed` flag: a payment is created already final, by someone with the `books` scope. Managers and clients only see paid / unpaid |
| **Ledger with fixed kinds**; payout rows are created *only* by the payout flow, never typed by hand; reconciliation per account | `lib/accounting-ledger.ts`, `accounting-payout-history.ts`, `accounting-reconciliation.ts` | Accounts: cash, bank, terminal, online; kinds incl. `master_payout`. Same "payouts only via flow" rule |
| **Deal sheet**: one row per deal; all formulas in one pure module; a glossary doc with the accountant's own abbreviations; a **worked example pinned by a test**; "no fallback" (a figure stays empty until its inputs are fixed) | `lib/accounting-sheet.ts`, `docs/accounting-glossary.md`, `tests/lib/accounting-sheet.test.ts` | Repair/sale/rental deal sheet (price, parts cost, labour, master bonus, income). Formulas come from the accountant **[V]**, not from me |
| **Serialised money writes**: transactions plus a `paymentRevision` counter bumped inside each | `lib/payment-ledger.ts`, `models/serviceOrder.ts` | Same for payments, stock reservation, rental deposit |
| **Annulment is a flag, not a status**: `cancellation` sub-document, status frozen where it happened, staged (debt → refund pending → awaiting document → closed), admin-only undo that refuses when it can't be reversed | `lib/trip-cancellation*.ts`, `docs/trip-status-lifecycle.md` | "Client declined", "not economical", "returned unrepaired" and sale returns use the same shape |
| **Status is derived, not set**: managers cannot set trip status directly; events and crons move it; admin override is audited | `docs/trip-status-lifecycle.md`, `auto-status` cron | Repair status moves only through the transition table in §5 |
| **Order items with snapshots** (`typeSnapshot`, `labelSnapshot`, `unitAmount`) and `billingMode: "trip_balance" \| "separate"` | `models/serviceOrder.ts`, `serviceCatalog.ts` | Parts, products and care items on a job: `billingMode: "job_balance" \| "separate"`; prices never change after the fact |
| **Append-only document history** | `models/documentEvent.ts` | `JobEvent` timeline (status, photos, notes, labour minutes) |
| **Audit log** with `eventId`, `requestId`, fire-and-forget, never throws | `lib/audit.ts` | Same, more entity types |
| **DB rate limiter with TTL** (works across serverless instances) | `lib/rate-limit.ts` | Public request form, OTP, tracking page |
| **Magic-link activation**: staff creates the client, SMS link sets the password; `pendingActivation` blocks everything else | `lib/activation.ts`, `middleware.ts` | Manager registers a walk-in client by phone; client activates later and sees history |
| **Direct-to-storage uploads** (signed PUT, `init`/`commit`) because Vercel caps bodies at ~4.5 MB | `lib/file-upload.ts`, `lib/client-upload.ts` | Device photos, acts, warranty cards |
| **Public pages with an allowlist** of fields | shared-trip pages | `/track/[token]` repair status page |
| **Nonce CSP on logged-in pages**, static CSP on public | `lib/csp.ts`, `middleware.ts` | Same for `/dashboard` |
| **`data-map` generated doc + test** that every model is catalogued | `lib/data-map.ts`, `scripts/generate-data-map.ts` | Adopt from the first model |
| **Env-routed DB**: bare URI → `dev_restal` off-prod; prod read-only unless authorised | `lib/mongodb.ts`, `runtime-and-safety.md` | `dev_saeco` locally/preview, prod DB untouched by dev |
| **Pinned-formula tests, in-memory Mongo, injectable clock** | `tests/lib/*` | Same test style |

## 2. Where I deliberately differ

| Topic | Restal | Saeco | Why |
|---|---|---|---|
| Database | Mongo | **Mongo + Mongoose** (follows Restal; reverses the Postgres choice in the earlier draft) | One stack you already run, reusable code, same Atlas cluster. Cost: weaker relational guarantees for stock and money, so §4 leans on transactions, unique indexes, `*Revision` counters and append-only collections. Atlas runs a replica set, so transactions work. If stock/accounting later outgrows this, the module boundaries allow moving it |
| Money | `Number` rounded by a helper | **Integer kopiyky** | Removes rounding drift; one `shared/money.ts` for format/parse |
| Dates | `DD/MM/YYYY` strings | **`Date` (UTC) + Europe/Kyiv formatting** | String dates make range queries and SLA timers awkward |
| Accounting access | `admin` only | **`books` page group.** Held by `admin` (the owner) at launch; an `accountant` system role is seeded with the same group but unassigned | Decision: no separate accountant login for now. Because roles are dynamic, adding one later is a user assignment, not a code change |
| Auth lib | next-auth v4 | next-auth v4 (`4.24.15` lists `next ^16` as a peer) | Reuse. **[V]** Next 16 renames `middleware.ts` → `proxy.ts`; confirm `next-auth/middleware` works there in a Phase 0 spike, else move the gate into a proxy that reads the JWT |
| Source dir | repo root | `src/` (existing) | Keep the current `@/` alias → `src/` |

## 3. Target layout (inside `src/`)

```
app/
  (existing public site)
  track/[token]/            public repair status (allowlist)
  login/ activate/
  dashboard/
    page.tsx                role-aware landing
    orders/                 client: my repairs / purchases / rentals
    front/                  manager: intake, pool, repairs, sales, rentals, clients, quotes
    workshop/               master: my queue, job screen (phone-first), part requests
    stock/                  products, stock, movements, reservations, low-stock
    books/                  payment confirmation queue, ledger, deal sheet, payouts, reconciliation, reports
    admin/                  users, roles, prices & labour rates, audit-log, cron, telegram, data-map
  api/
    public/requests  public/track/[token]
    me/…  front/…  workshop/…  stock/…  books/…  admin/…
    cron/<key>  telegram/webhook  upload/{init,commit}
config/   access.ts constants.ts message-templates.ts cron-jobs.ts repair.ts sales.ts rental.ts ledger.ts
lib/      mongodb auth role-eval role-access guards/{repair,stock,books} audit rate-limit csp
          notifications activation file-upload client-upload cron/{runner,config-store}
          repair-status repair-quote repair-cancellation stock-ledger sale-flow rental-flow
          payment-ledger payment-channel deal-sheet master-accrual reconciliation data-map
models/   user role client machine order serviceJob quote jobEvent product stockMovement
          sale rentalAsset rentalContract payment ledgerEntry account dealSheetRow
          masterAccrual notification messageLog deferredTelegramMessage
          auditLog jobRun cronJobConfig rateLimit counter appSettings
shared/   money.ts dates.ts
telegram/ client handler interactive job-messages sale-messages registry message-log
tests/    lib/ api/ models/ fixtures/
scripts/  seed-system-roles.ts seed-catalog.ts generate-data-map.ts sync-indexes.ts
```

Rule from Restal that I keep: `config/*` and pure `lib/*` modules import no Mongoose, so client components can import them.

## 4. Data & integrity rules

- Phone number is the identity key (as in Restal); unique index, normalised by `lib/phone.ts` (port).
- `Order` is a base with `kind` and per-kind detail collection (`serviceJob`, `sale`, `rentalContract`) as in the design doc. Each carries `paymentRevision` and `version`.
- **Stock** = sum of `stockMovements` (append-only). Reservation, consumption and receipt run in a transaction with a guard (`$expr` / conditional update) that rejects negative on-hand.
- **Ledger** entries are append-only; a correction is a reversing entry. Period lock: entries dated in a closed period are rejected.
- **Payments** are written only through the books-scope guard, as final records, and bump the order's `paymentRevision` inside a transaction. `paidAmount` is the sum of payments; there is no online or provider path, so no webhook or idempotency key for money.
- **Idempotency** on Telegram updates and the public request form (stored key with a unique index).
- **Master pay is fixed**: a rate card (`jobRate`: job type → fixed fee, edited by admin) and a `masterAccrual` row created when the job reaches `closed`, using the rate in force at that moment (snapshotted). **[V]** I read "fixed" as a fixed fee per job type; if it means a fixed monthly salary, accruals and payout sheet are dropped.
- Every mutation: policy check → transaction → `logAudit` (+ `outbox` equivalent: `createNotification` after commit, never inside the transaction).

## 5. Repair status: derived, with a named actor per transition

Manager cannot jump statuses (Restal rule). Each transition is a function in `lib/repair-status.ts` with a pure guard and a test.

| From → to | Triggered by | Guard |
|---|---|---|
| (new) → `pool` | public form / manager / bot | rate limit, captcha |
| `pool` → `received` | manager (takes enquiry, registers device) | machine record linked |
| `received` → `diagnosing` | master takes job (atomic claim) | master has `workshop` scope |
| `diagnosing` → `quoted` | master submits findings, manager issues quote | quote has ≥1 line; prices within manager discount cap |
| `quoted` → `approved` | client (portal/Telegram) or manager recording a phone approval | approval channel stored |
| `approved` → `in_repair` | system (parts reserved) or master | reservation succeeded |
| `in_repair` ↔ `waiting_parts` | master (part request) / stock receipt event | |
| `in_repair` → `qa` → `ready` | master / manager | labour minutes recorded |
| `ready` → `paid` | books user records payment(s) | sum of payments ≥ total |
| `paid` → `closed` | manager hands over, act uploaded | document present |
| any → annulled | manager registers `cancellation` | staged flow per Restal; admin undo |

Urgent jobs get an SLA timestamp; the `sla-watch` cron alerts the manager.

## 6. Cron jobs (registry in `config/cron-jobs.ts`, scheduler external)

| Key | Cadence | Does |
|---|---|---|
| `job-autoassign` | every 15 min (off by default, like `lead-autoassign`) | Assign stale pool jobs to least-loaded master |
| `sla-watch` | hourly | Urgent job past SLA → manager card |
| `quote-reminders` | daily | Nudge clients with unanswered quotes (24 h, 3 d) |
| `ready-reminders` | daily | Pickup reminders; storage notice after N days **[V]** |
| `stock-low` | daily | Digest of products below minimum |
| `rental-due` | daily | Due/overdue returns; generate recurring rental invoices |
| `unpaid-ready` | hourly | Digest to the books user: `ready` orders with no or insufficient payment recorded |
| `master-accrual-close` | monthly | Freeze accruals for the payout sheet (fixed fees) |

## 7. Telegram

Port the bind-code flow from `telegram/handler.ts`: staff bind their chat once; clients bind via a code printed on the intake receipt or SMS link. Cards (edited in place): job in pool, job assigned, quote ready (client, with approve/decline buttons), part requested, ready for pickup, payment awaiting confirmation. Dev uses a dedicated dev bot token, never the production one (Restal rule).

## 8. Phases, with exit criteria

| # | Deliverable | Reused from Restal | Exit check |
|---|---|---|---|
| 0 | Foundation: Mongo connection + env routing, user/role models, `access.ts` catalog with 5 system roles, next-auth credentials + SMS OTP (Kyivstar adapter, mock mode without credentials), middleware/proxy gate, guards, audit, rate limit, CSP, data-map, vitest setup, `AGENTS.md` with the safety rules | `mongodb`, `auth`, `role-*`, `audit`, `rate-limit`, `csp`, `data-map` | Seeded users of each role see only their pages; forbidden API → 403; middleware spike on Next 16 passes |
| 1 | **Repair core**: public request form → pool → intake → master claim → diagnosis → quote → approval → repair → QA → ready; `/track/[token]`; photo uploads; in-app + Telegram notifications; status table of §5 | `lead-assignment`, `notifications`, `documentEvent`, `file-upload`, shared-page allowlist | Scripted walk-through as client, manager and master end to end; status-transition tests; no role can skip a state |
| 2 | **Money (manual only)**: payment recording by the books user, ledger accounts (cash, bank, card terminal), reconciliation, non-fiscal invoices/acts as PDF, fixed-fee master accruals + payout flow. No acquiring, no fiscal integration | `accounting-ledger`, `reconciliation`, `payout-history`, `payment-ledger`, `@react-pdf/renderer` | A recorded payment moves the order to `paid` and posts ledger rows exactly once; managers and clients cannot create one (403); period lock rejects back-dated entries |
| 3 | **Sale + stock**: catalogue in DB (replaces hard-coded `Goods`), reservations, over-the-counter sale, repair→sale replacement and warranty links, refurb jobs for used machines | `serviceOrder` items + snapshots, transaction runner | No negative stock under concurrent reservation (test); replacement sale credits diagnostics fee |
| 4 | **Rental**: contracts, deposit, handover/return inspection, damage invoice, auto service job, recurring invoices | `cancellation-*` shape, cron runner | Deposit settled correctly in damaged and clean returns |
| 5 | **Deal sheet & reports**: pure `deal-sheet.ts`, glossary, pinned worked example, analytics, CSV export, period close | `accounting-sheet*`, `analytics-*`, `docs/accounting-glossary.md` | Accountant signs off the worked example; numbers match manual sheet for a sample month |

Each phase ships behind role gates; the public site stays live. Testing follows Restal: pure modules unit-tested, API routes tested with in-memory Mongo, formulas pinned by worked examples, browser walk-through for each role before a phase is called done.

## 9. Risks

| Risk | Mitigation |
|---|---|
| Mongo for stock/money is easier to corrupt than Postgres | Transactions, `paymentRevision`, unique indexes, append-only collections, reconciliation screen, tests for concurrency |
| `next-auth` v4 + Next 16 `proxy` rename | Phase 0 spike; fallback is Auth.js v5 beta or a custom JWT proxy |
| Accountant formulas unknown | Phase 5 starts with the glossary and a worked example from the accountant; code follows, never the reverse |
| Fiscal/legal rules (ПРРО, personal data) | The system takes no payments and issues no fiscal receipts: the accountant handles them outside. **[V]** confirm that is acceptable for counter cash/card sales; adding a provider later is an adapter, not a rewrite |
| Scope creep | Each phase has one exit check; rental and reports are last |

## 10. Decisions

| # | Question | Answer | Effect on this plan |
|---|---|---|---|
| 1 | Database | MongoDB | As written |
| 2 | Separate accountant login | No. **[A]** I read this as "the owner does the books" | `books` group on `admin`; `accountant` role seeded, unassigned |
| 3 | Master pay | Fixed | Rate card per job type **[V]** (see §4) |
| 4 | Third function | Rental | Phase 4 as written |
| 5 | SMS | Kyivstar | `lib/sms.ts` adapter. **[V]** which Kyivstar product/API, sender name (alpha-name) registration and credentials; the mock mode lets Phase 0 proceed without them |
| 6 | Payments / fiscal | Nothing through the website; only recorded by the accountant | No payment webhook, no pay button, no confirmation queue, no fiscal adapter |

Still open: Is "fixed" a fee per job type or a fixed salary? Is the owner the one who records payments, and should a manager at the counter be able to mark "client says paid" as a note (not a payment) so the books user sees it?
