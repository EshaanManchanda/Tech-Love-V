# Todo: deploy to Render + Vercel (details: tasks/plan.md)

## Phase 1: Code (local)
- [x] **T1 Store plugin ZIPs in GridFS.** Adds `zipStorage.ts`, makes `zip_path` optional, and adds `zip_file_id`. Uploads and both download routes use it. Tests cover upload→download returning identical bytes, legacy `zip_path`, a missing file → 404, and the Pro check still running.
  - Verify: `npm run test:api`, `npm run build -w apps/api`, manual upload/download in local admin.
- [x] **T2 `migrate-zips-to-gridfs.ts` script.** Dry run by default; `--apply` writes. Idempotent, keeps `zip_path`, reports size against the 512 MB cap. Adds the `migrate:zips` npm script.
  - Verify: local dry run changes nothing → apply migrates → second apply changes 0.
- [x] **T3 Docker images.** Root `Dockerfile` with targets `server` (API and worker, built by Render) and `web`; Compose `app` profile; `scripts/start-server.sh`; API SIGTERM shutdown; `render.yaml` with `runtime: docker`.
  - Verify: both images build, the Compose stack serves :3000 and :4000 and the worker starts, SIGTERM is clean, and a dead process exits the container non-zero.
- [x] **T4 Vercel cleanup.** Untrack `tsconfig.tsbuildinfo`, gitignore `*.tsbuildinfo`, add `apps/web/vercel.json` with `ignoreCommand`.
  - Verify: `npm run build -w apps/web`.

### Checkpoint A
- [ ] API and worker tests green; api, worker and web builds clean
- [ ] Diff reviewed; one commit per task; push

## Phase 2: Infrastructure (explicit approval for each step)
- [ ] **T5 Render service from the blueprint, on the staging URL.** Set env vars and the Atlas IP allowlist.
  - Verify: `/health`, `/api/products`, both processes in the logs, `req.ip` correct, `https://` package URL.
- [ ] **T6 Keep-awake ping.** Hit `/health` every 10 minutes (cron-job.org or UptimeRobot).
- [ ] **T7 Production ZIP migration.** Dry run on the VPS → **separate approval** → Atlas snapshot → `--apply` → sha256 matches.
- [ ] **T8 DNS cutover** of `tlvapi.techlovev.in` to Render, then `pm2 stop` on the VPS.
  - Smoke test: login, Lemon Squeezy webhook, plugin license check and update, ZIP downloads, email.
  - Rollback: point DNS back to the VPS.

### Checkpoint B
- [ ] 48 hours on Render with clean logs

## Phase 3: Docs
- [ ] **T9** `DEPLOY.md` replaces `DEPLOY-HOSTINGER.md`; update `OPERATIONS.md`, the `.env.example` files and the README; delete `ecosystem.config.js`. Retiring the VPS needs separate approval.
