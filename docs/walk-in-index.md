# Provision the keyed walk-in index before deploying

Keyed walk-in requests (including replays) require the named unique partial index on `servicejobs`. The app verifies the installed index with `listIndexes` on the primary; it will not create or repair this index. Without the expected index or permission to read its metadata, keyed intake returns the generic server error before writing anything. Unkeyed intake does not use this check.

## Provisioning step (database operator, not application startup)

1. Using `mongosh` and a dedicated migration credential with `createIndex` and `listIndexes` privileges, connect to the same database the target application uses. Select the database explicitly and confirm its name with `db.getName()` before running DDL. For local development, use the local replica set, not a shared or production database.
2. On that database, run:

   ```javascript
   db.getCollection("servicejobs").createIndex(
       { createdBy: 1, "walkInRequest.key": 1 },
       {
           name: "walk_in_actor_key_unique",
           unique: true,
           partialFilterExpression: { "walkInRequest.key": { $type: "string" } },
           collation: { locale: "simple" },
       },
   );
   ```

   An already-installed identical index needs no change. If a conflicting definition or duplicate indexed values prevent the build, stop deployment and investigate with the database operator. Do not automatically drop an index, delete records, or expose keys in logs.
3. Before enabling traffic, connect to the same database with the application credential and verify that this command succeeds:

   ```javascript
   db.runCommand({ listIndexes: "servicejobs", includeBuildUUIDs: true });
   ```

   The result must contain `walk_in_actor_key_unique` with keys in the order above, `unique: true`, the exact partial filter, and no `buildUUID`. Simple collation may be omitted in the metadata. The application role needs `listIndexes` on `servicejobs` in addition to its ordinary data privileges; this feature does not require runtime DDL.

Keep the index installed while keyed traffic is enabled; pause keyed intake before any maintenance that would drop or replace it. This index is intentionally outside the Mongoose schema's automatic indexes. Do not run `syncIndexes()` for `ServiceJob`: it can drop indexes managed separately. Existing Mongoose initialization of unrelated schema indexes is unchanged and should be considered separately when configuring a DDL-restricted deployment.
