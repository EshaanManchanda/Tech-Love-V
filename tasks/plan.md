# Plan: move API + worker from the Hostinger VPS to Render, and tidy up the Vercel web deploy


## Context
- `apps/web` already deploys on Vercel (root dir `apps/web`, custom domain `techlovev.in`). Only a little cleanup is needed there.
- `apps/api` and `apps/worker` run on a Hostinger VPS under PM2 and Nginx (`DEPLOY-HOSTINGER.md`, `ecosystem.config.js`). The goal is to run them on Render.
- Your decisions:
  - Plugin ZIPs move into **MongoDB GridFS**.
  - The API runs on Render's **free web service**, with the **worker in the same instance** (Render has no free worker type).
  - The API hostname stays **`tlvapi.techlovev.in`**.

### What blocks the move today
1. **The ZIPs are lost on every deploy.**
   - `adminProducts.ts:281-301` writes uploaded ZIPs to the local disk and saves an absolute `zip_path` in Mongo.
   - `downloads.ts:61` and `pluginLicense.ts:88` serve them with `res.download(zip_path)`.
   - Render's disk is wiped on every deploy, so customer downloads and Pro auto-updates would 404.
2. **The worker needs a separate process.** `apps/worker/src/index.ts` is its own process with its own Mongo models. Importing it into the API would register the same Mongoose models twice and crash. The fix is to run two Node processes in the one Render instance.
3. **The free instance sleeps.**
   - It stops after 15 minutes idle, and the worker sleeps with it.
   - An external ping every 10 minutes keeps it awake. One always-on free service uses about 744 of the 750 free hours a month.
   - BullMQ runs the 06:00 UTC renewal-reminder job late rather than skipping it.
4. **Proxy headers need checking.**
   - `app.ts:37` sets `trust proxy 1`, which assumes one Nginx hop.
   - Rate limits use `req.ip`, and `pluginLicense.ts:71` builds the package URL from `req.protocol`. Both must be checked behind Render's proxy.
5. **Install and Atlas settings.**
   - Setting `NODE_ENV=production` makes `npm ci` skip devDependencies, which removes `tsc`. The build needs `--include=dev`.
   - Atlas must allow Render's outbound IP range for the chosen region.

## Dependency graph
```
T1 GridFS ZIP storage ──► T2 legacy-ZIP migration script ──┐
T3 Docker images + render.yaml ────────────────────────────┼─► T5 Render service live (staging URL)
T4 Vercel cleanup (independent)                            │        ├─► T6 keep-awake ping
                                                           └────────┴─► T7 prod ZIP migration ─► T8 DNS cutover ─► T9 docs + VPS retirement
```

## Phase 1: Code changes (local, no production impact)

**T1: Store plugin ZIPs in GridFS (M)**
- Add `apps/api/src/services/zipStorage.ts`, built on `new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "plugin_zips" })`. No new dependency.
  - `saveZip(buffer, filename)` returns a file id.
  - `sendZip(res, version)`:
    - If the version has `zip_file_id`: stream from GridFS with `Content-Disposition: attachment`, `Content-Type: application/zip` and `Content-Length`.
    - Otherwise: fall back to the old `res.download(zip_path)`.
    - Either way, a missing file returns the same 404 bodies as today.
- `models/Product.ts`: add `zip_file_id` (ObjectId) and make `zip_path` optional.
- `routes/adminProducts.ts`:
  - Upload with `saveZip` instead of `fs.writeFileSync`.
  - If `product.save()` fails, delete the GridFS file so it isn't orphaned.
  - Remove `downloadsDir` and the `fs`/`os` imports.
- `routes/downloads.ts:61` and `routes/pluginLicense.ts:88` both call `sendZip`.
- Tests in `adminProducts.test.ts`, `downloads.test.ts` and `pluginUpdate.test.ts`:
  - An upload then download returns identical bytes.
  - A legacy `zip_path` version is still served.
  - A missing GridFS file returns 404.
  - The Pro license check still runs before any streaming.
- **Accept when:** `npm run test:api` is green, `npm run build -w apps/api` is clean, and a manual upload and download in the local admin works.

**T2: Migration script for existing ZIPs (S)**
- Add `apps/api/src/scripts/migrate-zips-to-gridfs.ts`, following the pattern of `migrate-product-versions.ts`. It is idempotent:
  - It skips versions that already have `zip_file_id`.
  - It keeps `zip_path`, so the VPS keeps working until cutover.
  - It reports every product and version with its size, and flags missing files.
- Dry run by default; `--apply` actually writes.
- It prints total MB against Atlas M0's 512 MB cap.
- Add an npm script `migrate:zips`.
- **Accept when:** on local Docker Mongo, a dry run changes nothing, `--apply` migrates, and a second `--apply` changes 0 versions.

**T3: Docker images, used by Render and local Compose (M)** *(changed 2026-12-02 at your request: "make a docker container for web, api, worker")*
- One `Dockerfile` at the repo root with two images:
  - `server` is the default target and the one Render builds. It runs `scripts/start-server.sh`, which starts the API and the worker, forwards SIGTERM to both, and exits non-zero if either one dies.
  - `web` is a Next.js standalone build, used only when `NEXT_OUTPUT=standalone`. Vercel keeps building normally.
- `docker-compose.yml`: the existing `mongo` and `redis` services are unchanged. A new `app` profile runs `api`, `worker` and `web` as separate containers. `web` uses `network_mode: service:api`, so its server-side calls to `localhost:4000` reach the API.
- `apps/api/src/index.ts`: on SIGTERM, close the HTTP server, then disconnect Mongoose.
- `render.yaml`: one free web service with `runtime: docker`, region singapore, `healthCheckPath: /health`, a `buildFilter`, and secrets set to `sync: false`.
- The image pins the Node version (node:24-bookworm-slim), so the root `engines` entry is dropped.
- **Accept when:**
  - Both images build.
  - `docker compose --profile app up` serves the web app on :3000 and the API `/health` on :4000, and the worker log shows it started.
  - In the `server` image, both processes start, SIGTERM stops both, and killing one exits the container non-zero.

**T4: Vercel cleanup (XS)**
- Untrack `apps/web/tsconfig.tsbuildinfo` and add `*.tsbuildinfo` to `.gitignore`.
- Add `apps/web/vercel.json` with `ignoreCommand: "git diff --quiet HEAD^ HEAD -- . ../../packages ../../package-lock.json"`, so commits that only touch the API skip web builds.
- **Accept when:** `npm run build -w apps/web` is clean.

**Checkpoint A:** all tests and the 3 builds are green, and the diff has been reviewed. Commit each task separately and push only once tests pass. Leave the untracked marketing PNGs alone.

## Phase 2: Infrastructure. Each step needs your explicit OK because it touches production.

**T5: Create the Render service from the blueprint (staging URL)**
- Enter the env vars from the current VPS `.env` files. The worker reads the same values: Mongo, Redis, Resend and `EMAIL_FROM`.
- Add Render's Singapore outbound IP range to the Atlas Network Access list.
- **Verify on `*.onrender.com`:**
  - `/health` and `/api/products` respond.
  - The logs show both "API listening" and "Worker started".
  - `req.ip` matches your own IP. Check with a temporary rate-limit probe or the request log. If it's wrong, adjust `trust proxy`.
  - `/api/payments/update-check` returns an `https://` package URL.
- Cookie login can't be tested on `onrender.com`; that's expected.

**T6: Keep-awake ping**
- Set up cron-job.org or UptimeRobot to GET `https://tlvapi.techlovev.in/health` every 10 minutes. No code change.

**T7: Migrate the production ZIPs**
- On the VPS (where the files are), run `migrate:zips` as a dry run and show you the report. Approving the dry run does not approve the real run, so I wait for a separate approval.
- Then pause admin uploads, take an Atlas snapshot, run `--apply`, and confirm a download through the Render URL matches the VPS file's sha256.

**T8: DNS cutover (approval needed)**
- In Render, add the custom domain `tlvapi.techlovev.in`.
- In hPanel, change the `tlvapi` A record to the CNAME Render gives, and wait for TLS.
- Then on the VPS run `pm2 stop api worker`, but don't delete them; they're the rollback.
- **Smoke test:**
  - Log in on techlovev.in and use the dashboard.
  - Send a Lemon Squeezy test webhook (Settings → Webhooks → resend). It should return 200.
  - Run a plugin license check and update download.
  - Download the free ZIP and the Pro ZIP.
  - A test email arrives.
- **Rollback:** point DNS back to the VPS IP and run `pm2 start api worker`. If anything is missed during the gap, Lemon Squeezy retries webhooks and Admin → Sync billing recovers the rest.

**Checkpoint B:** production has served from Render for 48 hours with clean logs.

## Phase 3: Docs and retirement

**T9**
- Replace `DEPLOY-HOSTINGER.md` with a `DEPLOY.md` covering Vercel and Render.
- Update `docs/OPERATIONS.md` (topology, keep-awake, Atlas IPs, GridFS ZIPs, 512 MB watch), the `.env.example` comments and the README.
- Delete `ecosystem.config.js`.
- Retiring the VPS is a separate decision that needs your approval.

## Risks
| Risk | Mitigation |
|---|---|
| Atlas M0 hits its 512 MB cap with ZIPs | The T2 report shows the total. Prune old versions, or move to M2 or R2 later. |
| The free instance sleeps if the ping stops | Monitor the ping. Upgrading to Starter ($7/month) changes no code. |
| Free plan restarts the instance with no SSH access | The app is stateless after T1, and logs are in the Render dashboard. |
| Webhooks lost during cutover | Lemon Squeezy retries, and billing sync recovers. |
| Worker crashes while the API stays up | `wait -n` makes the instance exit, and Render restarts it. |

## Verification summary
- **Local:** `npm run test:api`, `npm test -w apps/worker`, builds for api, worker and web, and the Docker and Compose checks in T3.
- **Staging:** the curl checks in T5.
- **Production:** the T8 smoke test and the `DEPLOY.md` §Verify curl list (robots, sitemap, crawler user agents).
