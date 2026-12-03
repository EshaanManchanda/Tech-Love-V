# Deploy guide: Vercel (web) and Render (API + worker)

| Part | Where | Address |
|---|---|---|
| Website (`apps/web`) | Vercel, project `tech-love-v-web` | https://techlovev.in |
| API (`apps/api`) and worker (`apps/worker`) | Render, one free web service `clp-api` (both run in one container) | https://tlvapi.techlovev.in |
| Database | MongoDB Atlas (plugin ZIPs stored in GridFS) | — |
| Queue | Redis Cloud | — |

Pushing to `main` deploys both automatically. Vercel only rebuilds when web files change (`apps/web/vercel.json`), and Render only rebuilds when API or worker files change (`render.yaml` → `buildFilter`).

Do the steps in this order. **Never paste secrets into chat, commits or screenshots.** Type them only into the Vercel, Render or Atlas dashboards.

---

## Part A: Vercel (website)

The project is already connected to GitHub and deploying. These steps check the settings and turn on visitor counting.

### A1. Check project settings
1. Open https://vercel.com, then project **tech-love-v-web**, then **Settings → Build and Deployment**.
2. Make sure:
   - **Root Directory** is `apps/web`.
   - **Framework Preset** is `Next.js`.
   - **Include files outside the Root Directory in the Build Step** is **on**. The web app imports `marketing-site/*.json` and `packages/` from the repo root.
   - **Node.js Version** is `22.x` or newer.
   - Leave Build, Install and Output commands on their defaults.
3. **Ignored Build Step** should be **Automatic**. `apps/web/vercel.json` overrides it with its own `ignoreCommand`, so don't type a command here.

### A2. Environment variables
In **Settings → Environment Variables**, add both of these for **Production** and for **Preview**:

| Name | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://tlvapi.techlovev.in` |
| `NEXT_PUBLIC_SITE_URL` | `https://techlovev.in` |

`NEXT_PUBLIC_*` values are baked in at build time. After changing one, redeploy: **Deployments**, then the latest one, then **⋯ → Redeploy**.

### A3. Domain
1. In **Settings → Domains**, check that `techlovev.in` shows **Valid Configuration**.
2. Add `www.techlovev.in` with **Redirect to techlovev.in** if it's missing.

### A4. Turn on Web Analytics (visitor counts)
1. In the project, open the **Analytics** tab.
2. Click **Enable**. The free Hobby plan has a monthly event limit.
3. Nothing needs redeploying, because the site already loads the script (`<Analytics />` in `apps/web/app/layout.tsx`).
4. Open https://techlovev.in in a browser. Within a few minutes the visit should show up in **Analytics**.

### A5. Check it worked
- [ ] The latest deployment under **Deployments** is **Ready**.
- [ ] https://techlovev.in loads, and `/robots.txt` and `/sitemap.xml` return 200.
- [ ] `/dashboard` redirects to `/login`.
- [ ] **Analytics** shows visits.

---

## Part B: Render (API + worker)

`render.yaml` in the repo describes the service, so Render reads it and asks only for the secrets.

### B1. Collect the secrets (from the VPS)
SSH into the VPS and open `apps/api/.env` and `apps/worker/.env`. You need these values:

| Key | Where it is | Notes |
|---|---|---|
| `MONGODB_URI` | api `.env` | Atlas connection string |
| `REDIS_URL` | api or worker `.env` | Redis Cloud URL (`redis://` or `rediss://`) |
| `JWT_ACCESS_SECRET` | api `.env` | **Use the same value**, or everyone gets logged out |
| `JWT_REFRESH_SECRET` | api `.env` | Same as above |
| `LEMONSQUEEZY_API_KEY` | api `.env` | |
| `LEMONSQUEEZY_STORE_ID` | api `.env` | |
| `LEMONSQUEEZY_WEBHOOK_SECRET` | api `.env` | |
| `RESEND_API_KEY` | worker `.env` | Sends emails |
| `EMAIL_FROM` | worker `.env` | For example `Tech Love V <no-reply@techlovev.in>` |

These are already set in `render.yaml`, so you don't enter them: `NODE_ENV=production`, `APP_URL=https://techlovev.in`, `COOKIE_DOMAIN=.techlovev.in`, `PAYMENT_PROVIDER=lemonsqueezy`. Render sets `PORT` itself.

### B2. Create the service from the Blueprint
1. Go to https://dashboard.render.com and sign in with GitHub.
2. Click **New + → Blueprint**.
3. Connect GitHub if Render asks, then choose the repository **EshaanManchanda/Tech-Love-V** and the branch `main`.
4. Render shows one service, **clp-api**: web service, Docker, Free, Singapore.
5. Fill in every secret from B1. Check each one for extra spaces or quotes.
6. Click **Apply** (or **Deploy Blueprint**). The first Docker build takes about 5–10 minutes.

### B3. Let Render reach MongoDB Atlas
1. In Render, open **clp-api**, then **Connect** (top right), then the **Outbound** tab. Copy the IP addresses listed.
2. In https://cloud.mongodb.com, open your project, then **Security → Network Access → Add IP Address**.
3. Add each Render IP. Put "Render clp-api" in the comment.
4. **Don't remove the VPS IP yet.** The VPS still needs it until Part C is finished.
5. Redis Cloud: if its database uses an IP allowlist (**Configuration → Security**), add the same IPs there too.

### B4. Check the service on its Render address
The service has an address like `https://clp-api-xxxx.onrender.com`. Replace `<render-url>` below with it.

1. In Render, open **clp-api**, then **Logs**. Both lines should appear: the API listening and the worker started. There should be no `MongooseServerSelectionError` and no `ECONNREFUSED`.
2. In a browser, or with `curl https://<render-url>/health`, you should get `ok`.
3. `https://<render-url>/api/products` should return JSON.
4. **Optional:** get the staging check done for you by sending the `<render-url>` to Claude.

If the deploy fails:
| What the logs show | Fix |
|---|---|
| `MongooseServerSelectionError` | B3: the Render IPs are missing from Atlas Network Access |
| `Missing required environment variable(s)` | B2: a secret is missing. Add it under **Environment**, then **Manual Deploy** |
| Redis `ECONNREFUSED` / `ENOTFOUND` | Check `REDIS_URL` and the Redis allowlist |
| Health check fails, service restarts | Look for a crash higher up in the logs. The container stops if either the API or the worker dies |

### B5. Keep the free service awake
Render's free plan puts the service to sleep after 15 minutes without traffic, and waking it takes about a minute. That would make installed plugins' license and update checks time out.
1. Create a free monitor on https://uptimerobot.com (or https://cron-job.org).
2. Use type **HTTP(s)**, URL `https://tlvapi.techlovev.in/health` (use the `<render-url>` until Part C is done), and an interval of **5–10 minutes**.

ponytail: the ping keeps a free instance warm. If uptime matters more than cost, switch to Render's Starter plan instead.

---

## Part C: Move the API address to Render (cutover)

Do this only after B4 passes. Before this step the VPS still serves `tlvapi.techlovev.in`, so nothing changes for users until now.

### C1. Move the plugin ZIPs into MongoDB (once)
On the VPS, the ZIPs are files on disk. Render's disk is wiped on every deploy, so the files must go into GridFS first.

1. **Back up first.** In Atlas, open the cluster, then **Backup** (or `mongodump`), and take a snapshot.
2. Dry run on the VPS. It changes nothing and lists what it would copy:
   ```bash
   cd ~/certificate-license-platform/apps/api   # your path may differ
   npm run migrate:zips
   ```
3. Read the report: file count, MB, and any missing files. The Atlas free tier holds 512 MB in total.
4. If it looks right, run it for real:
   ```bash
   npm run migrate:zips -- --apply
   ```
   Running it again is safe, because files already copied are skipped. `zip_path` is kept as a fallback.

### C2. Point the domain at Render
1. In Render, open **clp-api**, then **Settings → Custom Domains → Add**, and enter `tlvapi.techlovev.in`.
2. Render shows a **CNAME** target (for example `clp-api-xxxx.onrender.com`).
3. In your DNS provider (where `techlovev.in` is managed), edit the existing `tlvapi` record:
   - Change it to **CNAME** pointing at that target. If there's an A record pointing at the VPS IP, delete it.
   - Set TTL to the lowest value allowed.
4. Back in Render, click **Verify**. Render issues the HTTPS certificate on its own, which takes a few minutes.

### C3. Check after the switch
- [ ] `https://tlvapi.techlovev.in/health` returns `ok`.
- [ ] You can log in at https://techlovev.in/login, and `/dashboard` and `/admin` load.
- [ ] `/admin/analytics` loads data.
- [ ] Downloading the Free plugin ZIP from the site works.
- [ ] In a test WordPress site with Pro, **Check for updates** works.
- [ ] Lemon Squeezy: in **Settings → Webhooks**, the URL stays `https://tlvapi.techlovev.in/api/webhooks/lemonsqueezy`, so there's nothing to change. Use **Resend** on a recent event and check that it returns 200.
- [ ] A test email (password reset) arrives.

### C4. Retire the VPS (only after a day or two without problems)
1. On the VPS: `pm2 stop all`, then `pm2 save`.
2. In Atlas **Network Access**, remove the VPS IP.
3. Keep the VPS files until you're sure; delete them only on purpose.

**To go back to the VPS:** point the `tlvapi` DNS record back at the VPS IP and run `pm2 start all` on the VPS. Data is all in Atlas, so nothing is lost either way.

---

## Everyday use
- **Deploy:** push to `main`. Watch progress in the Vercel **Deployments** tab or the Render **Events** tab.
- **Roll back the website:** in Vercel, open **Deployments**, pick an older one, then **⋯ → Promote to Production**.
- **Roll back the API:** in Render, open **clp-api**, then **Events**, pick an earlier deploy, then **Rollback**.
- **Change a secret:** in Render, open **clp-api**, then **Environment**, edit it, then **Save**. Render redeploys automatically.
- **Run locally with Docker:** `docker compose --profile app up --build` (see `docker-compose.yml`).

## Sales data (Payments)
`/admin/sales` and `/admin/payments` read the `payments` collection, which the Lemon Squeezy webhook fills.
- [ ] **Turn on `order_created`** in Lemon Squeezy, under **Settings → Webhooks →** the `tlvapi.techlovev.in` webhook. Leave the other events ticked. Until you do, first purchases aren't recorded; renewals and refunds already are. (Checked 2026-12-02: the live webhook doesn't have it.)
- [ ] **Import past orders once.** On a machine whose IP is in the Atlas allowlist, in `apps/api` with the production env:
  1. `npm run backfill:payments`: a dry run that writes nothing. It lists would-add, would-update, unchanged and skipped rows.
  2. Check that list. Then take an Atlas snapshot. The collection is new, so rolling back means dropping `payments`.
  3. `npm run backfill:payments -- --apply`. It prints one JSON audit line for each write. Running it again changes nothing, because rows are keyed on the Lemon Squeezy order or invoice id.

## GST (`/admin/gst`)
Lemon Squeezy is the merchant of record: it sells to your customers and pays the tax on those sales. Your own GST supply is the service you give Lemon Squeezy, a company outside India, which is usually a zero-rated export of services. Confirm that with your CA before you file. This page is a record-keeping tool, not tax advice.
- **GST details** start blank. Fill in the GSTIN, state, rate and SAC code only from your registration certificate and your CA. Nothing is pre-filled.
- **Record each payout** when it arrives. Lemon Squeezy has no payouts API, so it's manual. Take the reference and amount from **Settings → Payouts** in Lemon Squeezy, and the INR credited and date from your bank statement or FIRC.
- **Turnover tracker:** payouts are summed by Indian financial year (April–March) against the registration threshold. The threshold defaults to ₹20 lakh and can be edited, because some states have a lower limit.
- **Once registered:** file an LUT (form RFD-11) for each financial year and add its ARN under GST details. Give every payout an export invoice number. The **GSTR-1 table 6A CSV** is refused until every payout that month has one.
- The **calculator** is for future direct billing (Razorpay or Stripe), not for Lemon Squeezy orders. It charges no GST while there's no GSTIN.
