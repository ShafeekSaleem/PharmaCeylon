# Local development (API + web)

This monorepo uses **npm workspaces**. From the repository root:

## Prerequisites

- Node.js 20+
- PostgreSQL reachable from your machine
- Optional: Redis (reserved for future features; not required for auth + web smoke tests)

## One-time setup

```bash
npm ci
npm run prepare
```

Copy environment files:

- **API:** `cp apps/api/.env.example apps/api/.env` and set `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`.
- **Web:** `cp apps/web/.env.example apps/web/.env` (or `.env.local`) and adjust `NEXT_PUBLIC_API_BASE_URL` / `API_PROXY_TARGET` only if your ports differ from the defaults below.

Apply schema and seed demo data (from repo root):

```bash
npm run prisma:migrate -w api
npm run prisma:seed -w api
```

The seed's history ends on the day it ran. To bring the demo up to date — sales,
orders through to delivery, invoice and payment, transfers, stocktakes, adjustments and supplier
returns for the last few days, with today's items still waiting for approval — run:

```bash
npm run seed:recent -w api            # last 10 days through today
npm run seed:recent -w api -- --days=14
```

It goes through the real services with the clock set to each event, needs no running API, and
skips anything it already created, so running it again later in the day only tops up today's sales.
On a later day it also takes the orders and transfers still in range their next step. The
first run also turns Customer loyalty on for the demo pharmacy and signs up eleven of its
customers, across every tier; the others stay non-members, so joining can be tried. If a step
fails, the rest still runs; the script then lists what failed and exits with an error.

For the hosted test database (Neon), GitHub runs the same seed: Actions > **Seed test server** >
Run workflow (uses the `NEON_DATABASE_URL` secret; default `--days=7`).

CI plays the seed twice on a throwaway database, so a service change that breaks it fails there:
`SEED_RECENT_TEST_ACK=ephemeral-database npm run test:seed-recent -w api`.

To demo PharmaCeylon POS, run this last:

```bash
npm run seed:counters -w api          # MAIN goes live; --days=6 for a longer run since go-live
```

It takes the Colombo — Main branch live a few days ago (Kandy stays not live) and adds four
enrolled counters and one waiting for its enrollment code, with staff prepared on each and a test
receipt. Counter 1 is the offline counter. Every trading day since go-live has a shift per counter
opened and closed with a counted drawer (two end short or over, with a note; today's are open), and
the sales already on those days are attributed to the seller's counter. Yesterday Counter 1 loses
its connection for 45 minutes: five offline sales are replayed through the real commit code, and the
last sells more of a batch than central stock holds, so it waits in an open stock discrepancy case
that blocks the batch. The demo till PIN is `SEED_PHARMACIST_POS_PIN` (default `1234`) for the
cashiers, manager and pharmacist. Re-running it adds nothing.

A live branch's tills, receiving and stock adjustments are counter work, so `seed:recent` leaves
MAIN's web checkout and adjustments alone once it is live, and no longer creates parked carts or
web refunds. Run `seed:recent` before `seed:counters`, not after.

> **Prisma 7:** the API loads `DATABASE_URL` via `apps/api/prisma.config.ts` and Nest `ConfigModule`. The Prisma client uses the PostgreSQL driver adapter; ensure `DATABASE_URL` is set before `prisma db seed` or `nest start`.

## Daily commands

**Important:** Starting `npm run dev` **inside `apps/api` only** runs Nest on **:3001**. It does **not** start Next.js, so **`http://localhost:3000` will not work** until you also run the web app.

| Goal | Command |
|------|---------|
| API + web together | From **repo root**: `npm run dev` (Turbo runs both `apps/api` and `apps/web`) |
| API only | `npm run dev -w api` |
| Web only | `npm run dev -w web` (use together with API, or use root `npm run dev`) |
| API typecheck | `npm run lint -w api` (also checks tenant scoping and that only `StockService` writes stock) |
| API tests | `npm run test -w api` |
| API integration tests (DB-backed) | `npm run test:integration -w api` — needs PostgreSQL; creates and migrates `<your database>_it_<hash>`, one per checkout (so worktrees running the suite at once never share a database; set `INTEGRATION_DATABASE_URL` to choose one), never touches your own data |
| Stock totals check | `npm run reconcile:stock -w api` — read-only; exits 1 if `batch_stock` disagrees with the ledger |
| Web lint | `npm run lint -w web` |

> After pulling the stock-foundation migration, run `npm run prisma:migrate -w api` (or `prisma migrate deploy`). It backfills batch totals and reservations from your existing data; `npm run reconcile:stock -w api` should then pass. Re-seeding also works.

> The purchasing-packs migration is additive: every product starts at 1 unit per pack (set a real pack on the product), and each supplier's price list is seeded from the last cost paid on their batches, so it is useful immediately rather than empty.

### Windows and `next build`

Some Next.js **15.4.5+** patch releases fail `next build` on **Windows** while prerendering internal `/404` (`useContext` null; see [vercel/next.js#82366](https://github.com/vercel/next.js/issues/82366)). The web app is pinned to **Next 15.3.2** so `next build` succeeds on Windows. That line may be behind security patches—**watch [Next.js security advisories](https://nextjs.org/blog)** and bump to the first release that fixes both the advisory and the Windows prerender bug (or build the web app on **Linux / CI / WSL** with a newer Next).

### Default URLs

| Service | URL |
|---------|-----|
| Web (Next.js) | http://localhost:3000 |
| API (Nest, direct — mobile/Postman) | http://localhost:3001/api/v1 |
| Browser API base (same origin as web) | http://localhost:3000/api/v1 (proxied to Nest) |

### Web → API wiring

- The browser calls **`NEXT_PUBLIC_API_BASE_URL`** on the **same host as Next** (default `http://localhost:3000/api/v1`). Next rewrites `/api/v1/*` to **`API_PROXY_TARGET`** (default `http://127.0.0.1:3001`), so auth cookies and CSRF work without cross-origin cookie reads.
- Nest still listens on **port 3001**; only the SPA uses the `:3000/api/v1` URL.
- After login, pick a **branch** in the dashboard; the app sends `x-branch-id` on authenticated requests so tenant/branch guards match the API.

### CORS

The API allows origins listed in `WEB_ORIGINS` (comma-separated). Use the **web app** origin (e.g. `http://localhost:3000`), not the API port. If you open the site from another device, add that origin too (e.g. `http://192.168.x.x:3000`).

### Optional: JSON HTTP logs (API)

Set `STRUCTURED_HTTP_LOG=true` in `apps/api/.env` to emit one JSON line per finished request on stdout (useful for local debugging; tune retention in production).

### Seed users (defaults)

See output of `npm run prisma:seed -w api`. Demo logins use **email + password** only (e.g. `owner@pharmaceylon.demo` / `Owner123!`); override passwords with `SEED_OWNER_PASSWORD` / `SEED_ADMIN_PASSWORD` / `SEED_CASHIER_PASSWORD` in `apps/api/.env` before seeding.
