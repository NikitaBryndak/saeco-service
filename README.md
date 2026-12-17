# Saeco Service

Website and back office for a coffee-machine repair shop in Khmelnytskyi: public site, repair requests with online tracking, and role-based staff and client areas (manager, master, client, admin). Next.js 16, MongoDB (Mongoose), next-auth, Tailwind v4.

Docs: [`docs/backend-design.md`](docs/backend-design.md) (domain and permissions), [`docs/implementation-plan.md`](docs/implementation-plan.md) (plan), [`docs/implementation-status.md`](docs/implementation-status.md) (what is built and verified).

## Run locally

```bash
npm install
cp .env.example .env.local        # fill NEXTAUTH_SECRET; see the file for the rest
npm run db:dev                    # local MongoDB replica set; copy the printed MONGODB_URI into .env.local
npm run seed                      # system roles; add SEED_ADMIN_PHONE / SEED_ADMIN_PASSWORD to create the first admin
npx tsx scripts/seed-demo.mts     # optional, dev only: one demo user per role (password demo-password-1)
npm run dev -- --webpack          # --webpack is needed on Windows without symlink privilege; elsewhere plain `npm run dev` works
```

Without Kyivstar credentials, SMS texts (OTP codes, activation links) are printed to the server log.

## Checks

```bash
npm test             # vitest with an in-memory MongoDB replica set (first run downloads mongod)
npm run typecheck
npm run lint
```
