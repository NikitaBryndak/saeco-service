# Director operations API — R2B queue slice

`GET /api/director/operations` is a read-only, uncached queue observation. It requires an explicit `director-ops` page override or the `director` group (unless overridden off). No system-role seed, including admin, grants it. It does not grant permissions to existing repair APIs or add reviews, mutations, attachments, or settlement. `/dashboard/director` is a guarded placeholder: connect the S09/S10 interface separately. Workload and drawer/detail APIs are not part of this slice.

## Request and response

- `page`: 1–100, default 1. `limit`: 1–50, default 25. Canonical positive integers only; an empty page is valid and does not change totals. Do not offer navigation past page 100.
- `view`: `all` (default), `in_work`, `written_up`, `archive`, or `verify`. `bucket` is optional and intersects with the selected view; use `view=all&bucket=…` to drill into any bucket. Unknown or repeated parameters are 400.
- Response is `DirectorOperations` in `src/lib/repair/operations.ts`. `total` counts the view/bucket intersection, before pagination. `counts.total`, `knownOnSite`, `unresolved`, `byBucket` and `byView` are global and unaffected by pagination or filters. Bucket counts partition the total and include explicit zeroes. View counts can overlap with `all`; they are not a partition.
- Known on-site items sort first by receipt ascending then `_id` ascending. Every other lane sorts by `_id` ascending; uncertain receipt dates do not affect ordering. Records and totals within one response share one Mongo snapshot and the same classifier. `asOf` is the Mongo command's observation clock (`$$NOW`), returned even when no rows match. The same clock governs milestone validation and Kyiv intake age. It is not a database commit timestamp and does not correct clock skew between servers. Independent requests/page transitions can legitimately differ as the shop works.
- Rows contain internal id, ticket, canonical device brand, a nullable model field, stage (`status`), urgency, bucket, custody classification, assignment presence, milestone timestamps and intake age. `brand` is a value from `KNOWN_BRANDS` on a whole-label, case-insensitive match after trimming a stored string of at most 64 characters, otherwise `null`. `model` is always `null` pending a trusted model dictionary; the queue does not read or return the stored model. No assignee name or id, customer details, tokens, serial, notes, price, quote, labor data, or actions are returned. `paid` and `ready` use the same pickup bucket, with distinct `status` values.

## Interpretation

| View | Buckets |
| --- | --- |
| `all` | every bucket (includes `enquiry` and `pending_pickup`) |
| `in_work` | `awaiting_assignment`, `awaiting_bench`, `needs_assignment`, `bench_not_recorded`, `bench_recorded`, `waiting_quote`, `waiting_client`, `waiting_repair_start`, `repair`, `blocked` |
| `written_up` | `qa` (current repair QA only, not director approval) |
| `archive` | `archive_handover`, `archive_legacy`, `archive_enquiry` |
| `verify` | `verify_intake`, `custody_unresolved` |

- Known on-site = `in_work` + `written_up` + `pending_pickup`; this is based on recorded evidence, not an inventory census. A live job needs valid receipt and a `web` or `walk_in` source. A staff-stamped `phone` receipt is ambiguous; it is not reconciled from the `register` event. A pool enquiry without physical evidence does not count as a machine. Cancellation of a non-pool job (or of a pool job with a receipt marker) leaves custody unresolved, not handed over. A cancelled nonphysical pool enquiry archives as enquiry only.
- Contradictory or invalid recorded milestones are sent to verification. Missing live receipt means verification; missing optional legacy milestones remain null. A noncontradictory `closed` job with a credible `closedAt` records handover; a legacy closure with no marker has unknown handover. Payment does not prove pickup. Intake age is only shown for known on-site jobs: Kyiv calendar days from receipt, amber at 3 and red at 5. It does not pause, replace urgent SLA, or measure stage time.
- `benchStartedAt` is the first recorded confirmation on the job, not evidence of current activity or who started. `assigned` means an assignment is recorded, not that the assignee was checked against today's roster. A missing bench marker is not proof no work occurred.

## Query budget and rollout

One aggregate per observation: projected facts, one classifier, a bounded top-K page (at most 5,000 sort candidates retained) and fixed-cardinality bucket counts; the application receives at most 50 rows. Exact global counts still require a collection scan; execution has `maxTimeMS: 3000` and no disk sort spill. A timeout fails the whole request rather than serving partial counts. Verify cost and snapshot-read support on representative nonproduction Mongo before any pilot grant. This slice makes no index, migration, custody, or role changes in a live system.
