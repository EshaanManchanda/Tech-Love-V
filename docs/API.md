# API Reference

Full interactive docs (generated from `apps/api/src/openapi.ts`): run the API and open
**`GET /api/docs`** (Swagger UI), or fetch the raw spec at `GET /api/openapi.json`.

This file is the human-readable map — what exists, who calls it, and why it's shaped the way it is.

## Auth model

Two completely separate trust boundaries share this API:

1. **Cookie session auth** (`access_token` / `refresh_token` httpOnly cookies, JWT, 15m/7d)
   — used by the Next.js web app (customer + admin portals). Role is `customer` or `admin`;
   `requireAdmin` gates every `/api/admin/*` route.
2. **Unauthenticated, rate-limited** — the four `/api/payments/*` routes the WordPress plugin
   calls directly. No cookie, no API key today; protected only by `express-rate-limit`
   (60/min) and knowledge of a valid `license_key`. This is intentional and matches the
   plugin's actual `CG_License_Manager`/`CG_Backend_API` client code — see
   [Plugin contract](#plugin-contract) below before changing anything here.

## Endpoint groups

| Group | Base path | Auth |
|---|---|---|
| Auth | `/api/auth/*` | none → cookie |
| Plans | `/api/plans/*` | none (public pricing data) |
| Billing | `/api/checkout`, `/api/billing`, `/api/webhooks/lemonsqueezy`, `/api/webhooks/stripe` | cookie / provider signature |
| Licenses | `/api/licenses/*` | cookie |
| Subscriptions | `/api/subscriptions/*` | cookie |
| Organizations | `/api/organizations/*` | cookie |
| Downloads | `/api/downloads/*` | cookie |
| API Keys | `/api/api-keys/*` | cookie |
| Notifications | `/api/notifications/*` | cookie |
| Support | `/api/support/*` | cookie (role-branches inside) |
| Admin | `/api/admin/*` | cookie + admin role |
| **Plugin contract** | `/api/payments/*` | none (rate-limited) |

## Plugin contract

Checked against the plugin source (Certificate Generator Pro: `includes/license-manager.php`,
`includes/backend-api.php`, `includes/updater.php`. Free: `includes/Admin/usage-optin.php`), 2026-12-03.
Every route is a server-side PHP `POST` with a JSON body and no auth. Pro reads its base URL from the
`CG_LICENSE_SERVER` constant, or else the `cg_license_server_url` option (default `https://tlvapi.techlovev.in`).
Don't change a request or response shape without checking those files.

| Route | Body | Caller | Response the plugin reads |
|---|---|---|---|
| `POST /api/payments/activate-remote` | `{license_key, site_url}` | License tab "Activate". Takes a seat; idempotent per (key, site) | `valid, status, plan, expiry, message` (+ `limits`) |
| `POST /api/payments/check-remote` | `{license_key, site_url}` | Heartbeat, twice daily (cron, with an `admin_init` fallback). Never takes a seat | `valid, status, plan, expiry`. **`status: invalid` makes the plugin delete its stored key**; `suspended`/`expired`/`deactivated` downgrade it to Free |
| `POST /api/payments/update-check` | `{license_key, site_url}` | WordPress update check (`Update URI` header) and the "View details" dialog | `success, version, changelog, package`. `package` only for an active license on an activated site |
| `GET /api/payments/download?token=` | — | The `package` URL. A signed token, never the key | ZIP, or 403 once the license or the activation is gone |
| `POST /api/payments/deactivate-remote` | `{license_key, site_url}` | License tab "Deactivate". Always `{success:true}` | — |
| `POST /api/sites/ping` | site facts (see `routes/sites.ts`) | **Free** plugin, opt-in only: activation, weekly, opt-out. Endpoint filter: `certificate_generator_usage_endpoint` | — |
| `POST /api/payments/usage` | `{license_key, site_url, count}` | Fire-and-forget, always `204`. Must never block | — |
| `POST /api/payments/verify-license` | `{license_key, site_url?}` | Kept for parity; **not called** by current builds | — |

License keys are generated with a plan-scoped prefix (`PRO-XXXX-XXXX-XXXX-XXXX` for Pro,
`BIZ-XXXX-XXXX-XXXX-XXXX` for Business, `DT-XXXX-XXXX-XXXX-XXXX` for Dynamic Tags) — see
`generateLicenseKey()` in `services/licenseService.ts`. The prefix matches what the plugin's
local offline fallback expects when no license server is configured, so a key issued here stays
valid even if a plugin install ever falls back to that path.

`customer.subscription.deleted` intentionally does **not** touch the `License` — expiry rides
out to the already-set `expires_at` (MERN plan's "never break existing certificates" rule).
Don't "fix" this into instant revocation.
`invoice.payment_failed` only marks the `Subscription` `past_due`; the `License` is left alone the same way.

## Client SDK

`packages/sdk` is a thin TypeScript client for the four plugin-facing endpoints above
(`CertificateLicenseClient`) — useful for scripts, tests, or a future non-WordPress
integration. Not published to npm; workspace-internal only, `npm run build -w packages/sdk`.

## Adding a new endpoint

1. Add the route + zod validation in `apps/api/src/routes/`.
2. Add a Vitest + Supertest test in `apps/api/src/__tests__/` (real Mongo, see existing files
   for the pattern — `fileParallelism: false` in `vitest.config.ts` because tests share one DB).
3. Add the path to `apps/api/src/openapi.ts` so `/api/docs` stays accurate.
