# Saeco Service

Website and back office for a coffee-machine repair shop in Khmelnytskyi: public tracking and role-based workspaces for intake, technicians, directors, accountants, administrators, and clients. Next.js 16, MongoDB (Mongoose), next-auth, Tailwind v4.

Docs: [`docs/backend-design.md`](docs/backend-design.md) (domain and permissions), [`docs/implementation-plan.md`](docs/implementation-plan.md) (plan), [`docs/implementation-status.md`](docs/implementation-status.md) (what is built and verified).

## Run locally

```bash
npm install
cp .env.example .env.local        # fill NEXTAUTH_SECRET; see the file for the rest
npm run db:dev                    # local MongoDB replica set; copy the printed MONGODB_URI into .env.local
npm run seed                      # system roles; add SEED_ADMIN_PHONE / SEED_ADMIN_PASSWORD to create the first admin
node --env-file=.env.local --import tsx scripts/seed-demo.mts  # optional, dev databases only
npm run dev -- --webpack          # --webpack is needed on Windows without symlink privilege; elsewhere plain `npm run dev` works
```

Run the role seed again on an existing local database to add the director and accountant roles. Set `REPAIR_START_NUMBER` before intake if you are continuing a paper sequence; it cannot move the counter backward. For a second local Next process, set a separate `NEXT_LOCAL_DIST_DIR` and `NEXTAUTH_URL`, and pass a free port with `-p`.

Without Kyivstar credentials, SMS texts are printed to the local server log. The ready-for-pickup screen distinguishes a local SMS test from submission to the operator; it does not report delivery. The accountant can also log a phone call.

## Checks

```bash
npm test             # vitest with an in-memory MongoDB replica set (first run downloads mongod)
npm run typecheck
npm run lint
```
