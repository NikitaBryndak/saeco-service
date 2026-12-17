# Saeco Service — backend & back-office design

Status: proposal. Nothing here is implemented. Assumptions are marked **[A]**; things to verify with the business or law are marked **[V]**.

## 1. Scope

**[A] The three business functions** are the ones the site already sells:

| # | Function | Today on the site |
|---|----------|-------------------|
| 1 | **Repair & service** (urgent repair, diagnostics, repair) | `Services` cards |
| 2 | **Retail** (used machines, coffee/tea, care products) | `Goods` cards |
| 3 | **Rental** (machines for offices/cafés/events) | `Services` card 4 |

**Roles** (four requested + one technical):

| Role | Who | Core job |
|------|-----|----------|
| `client` | Customer (person or business) | Request, approve quotes, pay, track |
| `manager` | Front-store manager | Intake, quotes, sales, rental handover, client comms |
| `master` | Service technician | Diagnose, repair, report parts/labour |
| `accountant` | Accountant | Invoices, payments, ledger, payroll, reports, period close. **Decided:** no separate person at launch; the owner (`admin`) holds this scope and the role stays defined for later |
| `admin` | Owner / technical (**[A]** extra, not requested) | Users, roles, catalogue settings, audit |

Out of scope for v1: multi-branch, delivery couriers, marketplace sync, 1C two-way sync (CSV export only).

## 2. Architecture

> **Superseded in part:** the stack choices in the table below (Postgres, Drizzle, outbox) were my first draft. [`implementation-plan.md`](implementation-plan.md) replaces them with the Restal stack (MongoDB/Mongoose, next-auth, Restal's cron runner and notification patterns). Read "table" as "collection". Domain model, workflows and the permission matrix still apply.

Modular monolith inside the existing Next.js 16 app. One deployable, one database, hard module boundaries. A second service is only justified by a measured need.

```mermaid
flowchart LR
  subgraph Clients
    W[Public site] --- P[Client portal]
    S[Staff app: manager / master / accountant]
  end
  W & P & S --> N[Next.js: route handlers + server actions]
  N --> AUTH[auth + policy layer]
  AUTH --> M1[repair] & M2[retail] & M3[rental] & M4[billing/ledger] & M5[inventory] & M6[crm]
  M1 & M2 & M3 & M4 & M5 & M6 --> DB[(Postgres)]
  M1 & M2 & M3 & M4 --> OUT[(outbox table)]
  OUT --> JOB[worker: cron / queue]
  JOB --> TG[Telegram / Viber / SMS]
  N --> BLOB[(Object storage: photos, acts, PDFs)]
```

| Concern | Choice | Why |
|---------|--------|-----|
| DB | Postgres (Neon or Supabase) | Transactions and constraints are required for money and stock |
| ORM / migrations | Drizzle (or Prisma) | Typed, SQL-visible migrations |
| Auth | Auth.js or Better Auth, DB sessions | Server-side session revocation |
| Client login | Phone + SMS OTP (Kyivstar gateway), optional Telegram login | Customers already contact via phone/Telegram/Viber; no passwords |
| Staff login | Email + password + TOTP | Staff touch money |
| Files | Vercel Blob / S3-compatible | Device photos, acts, invoices |
| Async | Transactional **outbox** table + cron/queue worker (Inngest or Vercel Cron) | No lost notifications, idempotent retries, no long request handlers |
| Payments | None online. Recorded by hand by the accountant (cash / card terminal / bank transfer) | **Decided**: nothing is paid through the website |
| Fiscal receipts | No integration; handled outside the system by the accountant | **[V]** confirm acceptable for the business's tax group |
| Observability | Structured logs + Sentry; `audit_log` table | Who changed what |

**Rules that hold everywhere**
- Money is `bigint` kopiyky + currency code. Never floats.
- Every state change goes through a service function that checks the policy, writes the row, appends an `audit_log` row and (if needed) an `outbox` row **in one transaction**.
- Ledger and stock movements are append-only. Corrections are reversing entries, never edits.
- Webhooks and public forms are idempotent (idempotency key) and rate-limited.
- Authorisation is enforced in the service layer, not in UI. Clients get an extra Postgres RLS policy as defence in depth.

## 3. Domain model

One **order** supertype ties the three functions to one billing path; each kind has its own detail table.

```mermaid
erDiagram
  USER ||--o{ USER_ROLE : has
  USER ||--o| CLIENT_PROFILE : is
  CLIENT_PROFILE ||--o{ MACHINE : owns
  CLIENT_PROFILE ||--o{ ORDER : places
  ORDER ||--o| SERVICE_JOB : "kind=repair"
  ORDER ||--o| SALE : "kind=sale"
  ORDER ||--o| RENTAL_CONTRACT : "kind=rental"
  ORDER ||--o{ ORDER_LINE : contains
  ORDER ||--o{ INVOICE : billed_by
  INVOICE ||--o{ PAYMENT : settled_by
  SERVICE_JOB ||--o{ QUOTE : has
  SERVICE_JOB ||--o{ JOB_EVENT : logs
  SERVICE_JOB ||--o{ PART_USAGE : consumes
  PART_USAGE }o--|| STOCK_ITEM : draws
  PRODUCT ||--o{ STOCK_ITEM : stocked_as
  STOCK_ITEM ||--o{ STOCK_MOVEMENT : moves
  RENTAL_CONTRACT }o--|| RENTAL_ASSET : rents
  RENTAL_ASSET }o--o| MACHINE : is
  PAYMENT ||--o{ LEDGER_ENTRY : posts
  INVOICE ||--o{ LEDGER_ENTRY : posts
  SERVICE_JOB ||--o{ MASTER_ACCRUAL : earns
```

Key tables (columns abbreviated):

| Table | Notes |
|-------|-------|
| `users`, `user_roles` | A user can hold several roles (e.g. manager + master in a small shop). `phone` unique for clients, `email` unique for staff |
| `client_profiles` | Person or company (`kind`, tax id optional), preferred channel (telegram/viber/sms), consent flags |
| `machines` | Client-owned device: brand, model, serial, purchase date, warranty. History of all jobs hangs off it |
| `orders` | `id`, `kind` (`repair`/`sale`/`rental`), `client_id`, `status`, `total_kop`, `created_by`, `public_token` (status page), `parent_order_id` + `link_kind` (`replacement`/`warranty`/`refurb`) |
| `service_jobs` | `order_id`, `machine_id`, `urgency` (urgent = 1 working day), `complaint`, `assigned_master_id`, `diagnosis`, `warranty_until` |
| `quotes` | Versioned; `lines`, `valid_until`, `approved_by_client_at`, `approval_channel` |
| `job_events` | Append-only timeline: status changes, notes, photos, labour minutes |
| `products`, `stock_items`, `stock_movements` | Product types: `machine_used`, `coffee`, `tea`, `care`, `spare_part`, `consumable`. Quantity is the sum of movements; negative stock rejected by constraint |
| `sales` | Pickup/delivery, reservation expiry |
| `rental_assets`, `rental_contracts` | Asset condition, daily/monthly rate, deposit, start/end, delivery address, insurance/damage clause |
| `invoices`, `invoice_lines` | Numbered per series; immutable once `issued`; credit note to reverse |
| `payments` | Method (cash/card terminal/transfer), amount, date, `recorded_by` (books scope only), note. No provider or fiscal fields |
| `ledger_accounts`, `ledger_entries` | Double-entry; every entry has `debit_account`, `credit_account`, `amount_kop`, `source_type/id` |
| `master_accruals` | Per job: fixed fee from the job-type rate card, snapshotted when the job closes; paid out by accountant |
| `documents` | Intake receipt, work-completion act, warranty card, rental contract PDF |
| `outbox`, `notifications` | Pending/sent messages with channel, template, retries |
| `audit_log` | actor, action, entity, before/after JSON, ip |

## 4. Workflows (state machines)

### 4.1 Repair

```mermaid
stateDiagram-v2
  [*] --> requested: client form / phone
  requested --> received: manager registers device
  received --> diagnosing: manager assigns master
  diagnosing --> quoted: master submits findings, manager prices
  quoted --> approved: client approves (portal / Telegram)
  quoted --> declined: client declines
  declined --> ready: diagnostics fee only
  quoted --> replaced: repair uneconomical, client buys a machine (sale order linked)
  replaced --> ready: diagnostics fee credited against the sale
  approved --> in_repair
  in_repair --> waiting_parts: part out of stock
  waiting_parts --> in_repair: part received
  in_repair --> qa: master done
  qa --> in_repair: manager rejects
  qa --> ready: manager accepts
  ready --> paid: payment received
  paid --> closed: device handed over, act signed
  closed --> in_repair: warranty return
```

| Transition | Who | Side effects |
|------------|-----|--------------|
| `requested → received` | manager | Intake receipt PDF; machine record created/linked; client notified |
| `diagnosing → quoted` | master proposes, manager issues | Quote v+1; client gets approval link |
| `quoted → approved` | client (or manager recording a phone approval — logged with channel) | Parts reserved from stock; job moves to master queue |
| `in_repair → qa` | master | Labour minutes and parts finalised; `master_accrual` drafted |
| `qa → ready` | manager | Final invoice drafted for accountant; client "ready for pickup" message |
| `ready → paid` | accountant records the payment | Payment + ledger entries |
| `paid → closed` | manager | Act + warranty card; accrual becomes payable |

Urgent jobs (`urgency=urgent`) get an SLA timer: breach after one working day raises an alert to manager.

### 4.2 Retail
`cart → reserved → invoiced → paid → fulfilled (picked up / shipped) → closed`, with `cancelled` and `returned` branches. Stock is reserved at `reserved`, decremented at `fulfilled`. Used machines are `machine_used` products that must pass a **refurbishment job** (a `service_job` with no client) before they become sellable.

### 4.3 Rental
`enquiry → contract_draft → deposit_paid → handed_over → active → return_inspection → (damage_billed) → deposit_settled → closed`.
On `return_inspection` the manager records condition; if the machine needs work, the system opens a service job on that asset automatically. Recurring rent produces scheduled invoices.

## 5. How the roles interact

| Interaction | From → To | Mechanism |
|-------------|-----------|-----------|
| Client submits repair/rental/purchase request | client → manager | Order in `requested`; Telegram/portal notification to manager queue |
| Manager hands diagnosis to master | manager → master | Assignment; master sees only own queue |
| Master requests a part | master → manager | `part_request`; manager orders / reserves; job → `waiting_parts` |
| Master reports findings and labour | master → manager | `job_events`; manager turns it into a client quote |
| Client approves quote | client → manager, master | Approval row + status change |
| Ready for pickup / payment | manager → client, accountant | Invoice drafted; client message |
| Payment received | accountant records → manager, client see "paid" | `payments` + ledger posting |
| Master earnings | master ↔ accountant | `master_accruals` visible read-only to master; accountant pays and marks paid |
| Rental return damaged | manager → master, accountant | Auto service job on the asset; damage invoice against deposit |
| Stock low / part consumed | master/manager → accountant | `stock_movements` valued; COGS posted on fulfilment |
| Period close | accountant → all | Entries in a closed period are locked; corrections go into the open period |
| Repair uneconomical | master → manager → client | Master flags `not_economical`; manager offers a used/new machine from stock; a `sale` order is linked to the job and the diagnostics fee is credited |
| Sold machine fails in warranty | client → manager → master | Sale line carries `warranty_until`; a warranty job is opened with labour/parts booked to a warranty-cost account, not billed to the client |
| Over-the-counter parts/care sale | manager → accountant | Retail `sale` with no job; same stock and ledger; accountant records the payment |

Cross-function links worth building into the data model, not bolting on later:
- Repair jobs consume the same `stock_items` that retail sells (parts and care products), so one stock truth.
- A service job can propose care-product upsells; they appear as extra lines on the same invoice.
- Rental assets and used machines are `machines`, so one device history spans repair, sale and rental.
- A repair job can be **linked to a sale** in both directions: replacement sale after a failed quote, and warranty job after a sale. Both reuse `orders.parent_order_id` plus a `link_kind` (`replacement`, `warranty`, `refurb`).
- Repair and sale are the two core functions and are built first; rental (the third, **[A]**) reuses both.

## 6. Permission matrix

`C` create · `R` read · `U` update · `D` delete/cancel · `A` approve/transition · `own` only own records · `—` none

| Resource | client | manager | master | accountant | admin |
|----------|--------|---------|--------|------------|-------|
| Own profile, machines | C R U own | R U | R (assigned) | R | R |
| Repair order | C R own, A own quote | C R U A | R U own assigned (limited transitions) | R | R |
| Quote | R A own | C R U | propose (draft lines) | R | R |
| Job events / photos | R own (client-visible only) | C R | C R own | R | R |
| Parts usage | R own (invoice-level) | C R | C R own | R | R |
| Sale order | C R own | C R U D | — | R | R |
| Rental contract | R own | C R U A | R (asset condition) | R | R |
| Stock / products | R (public catalogue) | C R U | R | R (valuation) | C R U |
| Invoice | R own | C (draft) R | — | C R A (issue/credit) | R |
| Payment | R own (status, paid amount) | R (status only) | — | C R A (record, reconcile) | C R A |
| Ledger, periods | — | — | — | C R A (close) | R |
| Master accruals | — | R | R own | C R A (pay) | C R A |
| Prices, labour rates | R | R U within limits | — | R | C R U |
| Users, roles, settings | — | — | — | — | C R U D |
| Audit log | — | — | — | R | R |

Field-level rules that RBAC alone does not express:
- Client never sees internal notes, cost price, margin or master pay.
- Master never sees client phone/address unless the job needs it for return delivery; sees device and complaint only.
- Manager discount cap (e.g. 10%); above that needs `admin`/`accountant` approval.
- A user cannot approve their own refund or period correction (four-eyes).

## 7. API surface (route handlers, JSON; server actions for the staff UI)

Public (no auth, rate-limited, captcha):
- `POST /api/public/requests` — repair/rental/purchase enquiry → `orders` in `requested`
- `GET /api/public/track/:token` — job status page (status, ETA, no personal data)
- `POST /api/webhooks/telegram` — signed, idempotent

Client (`/api/me/...`): `GET orders`, `GET orders/:id`, `POST orders/:id/quote/approve|decline`, `GET documents/:id`, `GET/POST machines`. No payment endpoint.

Staff (`/api/staff/...`) by module:
- `orders`, `service-jobs` (assign, status, events, parts, photos, quote), `sales`, `rentals` (contract, handover, return)
- `inventory` (products, stock, movements, reservations, part-requests)
- `billing` (invoices issue/credit, payments recorded by books scope, reconciliation)
- `ledger` (accounts, entries read, period close, export CSV/1C-compatible)
- `payroll` (accruals, payout batches)
- `admin` (users, roles, settings, rates)
- `reports` (revenue by function, margin, master throughput, SLA breaches, stock valuation, receivables)

Conventions: `Idempotency-Key` header on all `POST`s that create money or stock effects; optimistic locking via `version` column on orders and invoices; every list endpoint paginated.

## 8. Notifications

Triggers: request received, device received, quote ready, quote reminder (24h), part arrived, ready for pickup, payment confirmed, rental due/overdue, SLA breach (internal), low stock (internal).
Channel order per client preference: Telegram → Viber → SMS fallback. Templates in Ukrainian. Each message is an `outbox` row; worker retries with backoff and records delivery status.

## 9. Security & compliance

- Staff: TOTP mandatory; session revocation; role changes audit-logged and admin-only.
- Client OTP: rate limit per phone and IP, 5-minute expiry, lockout.
- Personal data (phone, address): collect on consent, retention policy, export/delete on request **[V]** under Ukrainian personal-data law.
- Backups: Atlas continuous backup / point-in-time restore; restore tested; blobs versioned.
- Secrets only in env; webhook signatures verified; PII never logged.
- Tax/fiscal: no receipts are issued by the system; the accountant handles them outside it. Act of work completed for B2B **[V]** with the accountant.

## 10. Delivery plan

| Phase | Deliverable | Roles active |
|-------|-------------|--------------|
| 0 | MongoDB connection, auth (client OTP + staff), roles/policy layer, audit log, CI | admin |
| 1 | **Repair**: public request form → intake → diagnose → quote → approve → repair → ready; tracking page; Telegram notifications | client, manager, master |
| 2 | Billing (manual only): invoices, accountant-recorded payments, ledger, fixed-fee master accruals | admin (books scope) |
| 3 | Inventory + **Retail**: catalogue from DB (replaces hard-coded `Goods`), reservations, fulfilment, refurb jobs | manager, client |
| 4 | **Rental**: contracts, deposits, recurring invoices, return inspection → auto service job | all |
| 5 | Reports, period close, 1C/CSV export, SLA alerts | accountant, admin |

Each phase ships behind its own role gate and leaves the public site working.

## 11. Open questions

Answered: three functions = repair, sale, rental; database = MongoDB; no separate accountant login; master pay fixed; SMS = Kyivstar; no online payments. See [`implementation-plan.md` §10](implementation-plan.md).

Still open:

1. One shop location (Подільська, 171/1) or several?
2. Fiscal setup: ФОП group or ТОВ, VAT status. Is it acceptable that no receipts come from the system?
3. Is "fixed" master pay a fee per job type, or a fixed salary?
4. Do clients log in at all in v1, or is the token tracking link enough?
