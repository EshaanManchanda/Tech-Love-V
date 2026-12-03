# Certificate Generator License Platform

Licensing, billing, and customer/admin portals for the Certificate Generator WordPress plugin.

- **`apps/web`** — Next.js. Public marketing site (`app/(public)/`: home, `/pricing`, `/docs`,
  `/login`, `/register`) plus the **Customer Portal** (`/dashboard/*`) and **Admin Portal**
  (`/admin/*`).
- **`apps/api`** — Express + MongoDB. See [`docs/API.md`](docs/API.md) for the full endpoint
  reference, or run it and open `GET /api/docs` for interactive Swagger UI. The
  `/api/payments/*` routes are the exact unauthenticated contract the WordPress plugin calls —
  verified against the plugin's real source, not assumptions.
- **`apps/worker`** — BullMQ background jobs (transactional email, renewal reminders) against
  Redis.
- **`packages/sdk`** — thin TS client for the plugin-facing endpoints (scripts/tests; not
  published).

## Local dev

```bash
docker compose up -d mongo redis        # Mongo on :27017, Redis on :6379
cp apps/api/.env.example apps/api/.env            # fill in Stripe keys when ready
cp apps/worker/.env.example apps/worker/.env
cp apps/web/.env.local.example apps/web/.env.local
npm install
npm run dev:api      # http://localhost:4000
npm run dev:web       # http://localhost:3000 (or :3001 if :3000 is busy — Next auto-increments)
npm run dev:worker     # background jobs; optional for just browsing the site
```

First time only — seed the DB-driven pricing/feature data the `/pricing` page reads:

```bash
npm run seed:plans -w apps/api
```

Visit `/` for the home page, `/pricing` for plans, `/login` · `/register` for auth, and
`/dashboard` · `/admin` once signed in. To grant yourself admin access:

```bash
npm run set-user-role -w apps/api -- you@example.com admin
```

> **Don't run `npm run build -w apps/web` while `npm run dev:web` is still running** — both
> processes write to `apps/web/.next` and racing them corrupts the build (`PageNotFoundError`,
> stale-chunk 404s, unstyled pages). Stop the dev server first, or delete `apps/web/.next` and
> restart if you hit this.

## Tests

```bash
docker compose up -d mongo redis
npm run test:api
```

Real Mongo, not an in-memory DB — `vitest.config.ts` runs test files serially
(`fileParallelism: false`) since they share one database.

## Pointing a local WordPress install at this API

No plugin code changes are needed. The calls come from PHP on the server, so CORS doesn't apply.

1. Run the API on a free port. On Windows, Local (by Flywheel) holds `127.0.0.1:4000`, so use 4100:
   `docker compose up -d mongo redis`, then `PORT=4100 npm run dev:api`.
2. **Pro (licensing, heartbeat, updates):** add this line to the site's `wp-config.php`:
   `define( 'CG_LICENSE_SERVER', 'http://localhost:4100' );`
   The License tab's server-URL box is locked unless `CG_LICENSE_LOCAL_KEYS` is set, so use the constant.
3. **Free (opt-in usage ping):** the endpoint can only be changed through the `certificate_generator_usage_endpoint`
   filter. Add a must-use plugin, `wp-content/mu-plugins/cg-local-endpoints.php`:
   ```php
   <?php
   if ( 'local' === wp_get_environment_type() ) {
       add_filter( 'certificate_generator_usage_endpoint', fn() => 'http://localhost:4100/api/sites/ping' );
   }
   ```
4. Issue a key from the **local** admin (`/admin/licenses`) and activate it in the License tab.
   To get an update offer, upload a Pro ZIP with a higher version under `/admin/products`.

Watch out:
- **A key that only exists in production will be wiped.** The heartbeat asks the local API, gets
  `status: invalid`, and the plugin deletes the stored key. Back up the `cg_*` options first
  (`wp option list --search='cg_*'`), or deactivate the key before you switch servers.
- If the local API is down, the plugin keeps its plan for 30 days (`OFFLINE_DAYS`), then drops to Free.
- Don't click "update now" on a test build. It replaces the plugin folder, including any uncommitted work.
- To go back to production, remove the constant and the mu-plugin, then activate the real key again.

## Payments

Production takes payments through **Lemon Squeezy** (merchant of record) with `PAYMENT_PROVIDER=lemonsqueezy`;
setup is in `DEPLOY-HOSTINGER.md` §8. Prices are in INR (the store's currency). Stripe stays available as a fallback
(`PAYMENT_PROVIDER=stripe`, the default when unset):

Only the **Pro** plan is sold through Stripe Checkout — `/pricing` sends Business customers to
a "Contact us" link instead, matching the plugin's own pricing page.

```bash
npm run stripe:setup-prices -w apps/api   # creates the $3.5/mo · $35/yr Pro Prices, prints the env vars
```

Then set `STRIPE_PRICE_PRO_MONTHLY` / `STRIPE_PRICE_PRO_YEARLY` in `apps/api/.env`, and point a
webhook at `POST /api/webhooks/stripe` for `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`,
`customer.subscription.deleted`.

## Production

- **Web** (`apps/web`): Vercel, `https://techlovev.in`
- **API** + **worker** (`apps/api`, `apps/worker`): Hostinger VPS via PM2 + Nginx,
  `https://tlvapi.techlovev.in`
- DNS for `techlovev.in` is managed in **Hostinger's DNS Zone Editor** — see
  [`DEPLOY-HOSTINGER.md`](DEPLOY-HOSTINGER.md) for the full runbook.

## More docs

- [`docs/API.md`](docs/API.md) — endpoint reference, auth model, the plugin contract
- [`docs/OPERATIONS.md`](docs/OPERATIONS.md) — backups, required env vars, deferred security items
- [`DEPLOY-HOSTINGER.md`](DEPLOY-HOSTINGER.md) — production deploy runbook (API + worker on
  Hostinger, web on Vercel)
