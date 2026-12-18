# Provision the workshop catalog before enabling traffic

The workshop catalog is staff-only: searches require front-desk or workshop access, and create/update/archive require the literal `admin` role and the `users` capability. The catalog is not inventory, does not modify quotes, and has no live seed prices or codes.

## Database operator, not application startup

1. Use separate migration credentials on the intended database and confirm its name (`db.getName()`). Provision `catalogitems` and its indexes before enabling catalog writes. The first `createIndex` below creates the collection if needed. Prepare the existing `auditlogs` collection and indexes separately under the deployment's normal procedure. Confirm the target supports replica-set transactions.
2. Provision the required code index and the picker sort index. Run `node --import tsx scripts/provision-catalog.mts <expected-database>` with the target `MONGODB_URI` in the environment, or apply the equivalent database commands:

   ```javascript
   db.getCollection("catalogitems").createIndex(
       { type: 1, code: 1 },
       {
           name: "catalog_type_code_unique",
           unique: true,
           partialFilterExpression: { code: { $type: "string" } },
           collation: { locale: "en", strength: 2 },
       },
   );
   db.getCollection("catalogitems").createIndex({ active: 1, name: 1, _id: 1 });
   ```

   The index includes archived rows, which must continue to reserve their codes. If a mismatched index or duplicate values block provisioning, stop and investigate with the database operator; do not auto-drop indexes, delete records, or expose their values in logs.
3. Verify the metadata with the actual application role on the primary before enabling traffic:

   ```javascript
   db.runCommand({ listIndexes: "catalogitems", includeBuildUUIDs: true });
   ```

   Verify the exact name, ordered ascending `type`/`code` keys, `unique: true`, exact partial filter, and case-insensitive English collation with default remaining options (the server also reports an ICU `version`). The matching entry must be finished, not wrapped as a build or marked with `buildUUID`. The application needs `listIndexes` on `catalogitems` plus catalog/audit data privileges. Verify an authorized create/update/archive and audit readback in the target staging environment before rollout.

## Runtime boundary

Every create checks the uncached primary metadata before writing. A missing collection returns 503 without an insert that would implicitly create it. A missing, unfinished or mismatched code index returns 503 for coded creates; uncoded creates can still proceed in an existing collection. Other metadata errors fail before writing and return the generic 500. Pause catalog writes before dropping or replacing the collection or its index: the metadata check is not a lock against concurrent DDL.

Catalog model startup never calls `createCollection` automatically. It retains first-time Mongoose `autoIndex` only for local development and tests outside Vercel (while honoring an explicit `autoIndex: false`); local `createIndexes` may implicitly create the collection. Managed deployments must use normal production mode and provision both indexes out of band. The catalog does not run `syncIndexes`. Existing shared Mongoose startup behavior (including `auditlogs` and other models loaded by auth/guards) is unchanged: `autoIndex` and `autoCreate` are independent. A deployment that forbids runtime DDL across the whole app must review those inherited settings and provision their collections/indexes outside runtime. This change does not introduce global settings or alter shared model behavior.

## Audit attribution and owner follow-up

Create/update/archive commit together with their catalog-only audit snapshots, or roll back together. No customer/account/job data is copied into catalog audit details; use catalog terms only in names, codes and aliases. The shared `Actor` exposes a phone/name but no stable opaque identifier, and the current admin audit UI identifies the actor by `userName` or `userPhone`. For now, the existing literal-admin, `audit-log`-scoped trail retains authorized staff attribution using those protected fields. No actor attribution is returned by the catalog APIs. Moving to opaque attribution requires an owner-approved shared actor/audit change; do not silently hash phone numbers or expand audit access.
