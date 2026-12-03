# Plan: finish GST, connect local WP plugins to the local API, fix the site

## Context
HANDOFF.md leaves the GST feature tested but uncommitted, plus docs and QA-data cleanup. The owner also wants (a) the website fixed (pending owner items + anything visibly broken + the Render migration), and (b) the WordPress plugins on `http://gema-ecosystem.local` talking to a **local** platform API for testing.

Findings (read-only):
- Prod is up now: `techlovev.in` 200, `tlvapi.techlovev.in/health` → `{"ok":true}` (the 502 in HANDOFF.previous.md has gone). All 42 sitemap URLs return 200; `/pricing` 308-redirects (to check).
- Docker Desktop is **not running** → tests and local Mongo are unavailable until it is started. :4000 is held by Local.exe.
- The free plugin `Certificate-Generator-V7.5` only sends an opt-in usage ping (`includes/Admin/usage-optin.php:16`, hardcoded to prod, override via filter `certificate_generator_usage_endpoint`). Licensing/updates live in the sibling plugin `certificate-generator-pro` (`includes/license-manager.php:118`, wp-config constant `CG_LICENSE_SERVER` overrides).
- Plugin ↔ API contract matches (paths, fields). `apps/api/src/routes/pluginLicense.ts`, `routes/sites.ts`, `services/licenseService.ts`. No domain allowlist, `.local` URLs accepted. Calls are server-side PHP, so CORS doesn't apply.
- Docs are stale: `README.md` ~l.58 says set the License tab URL (locked without `CG_LICENSE_LOCAL_KEYS`); `docs/API.md:38-60` lists only `activate-remote`.
- Both plugin repos have lots of uncommitted work, and another Claude session is running in the free plugin. **We don't touch plugin code**; we only use wp-config + an mu-plugin.

## Output files (after approval)
`tasks/plan.md`/`todo.md` still hold the open deploy plan (T5–T9), so I'll leave them alone. The new plan goes in **`tasks/finish-plan.md`** + **`tasks/finish-todo.md`**, following the `analytics-plan.md` convention. Progress is also tracked in the claude-mem list `admin-sales-tables-site`.

## Dependency graph
```
Docker up ─┬─ T1 GST commit ── T2 GST docs ── T3 QA cleanup
           └─ T4 local API + seed ── T5 Pro license E2E ── T6 free ping E2E ── T7 plugin docs
T8 site sweep (independent) ── T9 owner-item fixes
Render T5–T9 (deploy plan) ── owner dashboard steps + approvals each
Push ── only after all checkpoints + explicit approval
```

## Phase 1: GST (from HANDOFF)
- **T1 Commit GST (S).** Start Docker. Review the diff and the new files for secrets (only the public test GSTINs should appear). `npx vitest run` in apps/api → expect 188/188. `tsc` api+web, `next build` web. Browser re-check of `/admin/gst` after the last two UI edits (key prefix, calculator reset). Two commits, API then Web, as listed in HANDOFF step 3. Never add HANDOFF*.
- **T2 GST docs (XS).** Add a "GST" section to `DEPLOY.md` and a GST owner-TODO block to `tasks/admin-sales-todo.md` (confirm treatment/SAC/rate with the CA, file the LUT each FY, backfill past payouts). Docs commit.
- **T3 Clean local QA data (XS).** Run the HANDOFF step 5 `mongosh` deleteMany on the **local docker DB only**. First `count` to confirm the targets.

**Checkpoint A:** tests green, builds clean, `git status` shows only HANDOFF* untracked.

## Phase 2: plugin ↔ local API
- **T4 Local API + test data (S).** Run the API on :4100 (`PORT=4100`) against local Mongo. Create a test admin (`set-user-role.ts`) and run `npm run seed:plans`. Issue a test license through `POST /api/admin/licenses` (local DB). Upload a test Pro ZIP version so `update-check` has a package.
  - Accept: `curl -X POST :4100/api/payments/check-remote` with that key returns JSON.
- **T5 Pro license end to end (S).** Add `define('CG_LICENSE_SERVER','http://localhost:4100');` to the Local site's `wp-config.php`. Back it up first; this is local config, not plugin code. Reversible.
  - Accept, in a real browser: the WP License tab activates the key. The platform admin shows an activation for `gema-ecosystem.local`. The heartbeat (`check-remote`) updates status. The Plugins screen offers the update from the local ZIP, which downloads. Deactivate removes the activation. Plus negative cases: bad key, activation limit reached, suspended license.
  - Risk: if Local's PHP can't reach `localhost:4100`, use `127.0.0.1` or the host IP.
- **T6 Free usage ping end to end (XS).** Add an mu-plugin `wp-content/mu-plugins/cg-local-endpoints.php` that adds the `certificate_generator_usage_endpoint` filter, active only when `wp_get_environment_type()==='local'`. Opt in.
  - Accept: the site appears in the platform admin Analytics/Sites with `pro_active` correct.
- **T7 Fix the plugin-integration docs (XS).** `README.md` local-WordPress section (wp-config constant + mu-plugin, port), and `docs/API.md` plugin contract (all routes actually called). Docs commit.

**Checkpoint B:** activate, heartbeat, update and deactivate all work against the local API. Nothing is written to prod.

## Phase 3: website
- **T8 Broken-page sweep (S).** Chrome DevTools over the prod pages and the local build at 375/768/1440: console errors, failed network requests, broken images/links, the `/pricing` 308 target, the admin pages. Fix each real defect as its own commit with a regression check. I found no specific breakage yet. **The owner should name anything they've seen.**
- **T9 Owner items I can do (S each).**
  - Replace the OG image: generate a clean dashboard screenshot from the local app without error notices, and point `app/layout.tsx` + the CG schema at it.
  - Docs from deploy T9 that don't depend on the cutover: the privacy page's Hostinger mention and the `.env.example` files. `OPERATIONS.md` and `ecosystem.config.js` stay until the VPS is retired.
- **Needs owner input or action** (I'll list them, not guess):
  - Which plan includes Email automations.
  - Enabling `order_created` on the LS webhook.
  - Deleting the stale trycloudflare test webhook.
  - The Render service (DEPLOY.md B), then deploy T5–T8, each step separately approved.

**Checkpoint C:** full suite green, web build clean, browser checks done, delivery report.

## Approval gates (never implied by approving this plan)
- Push (about 20+ commits; deploys the web).
- Any prod DB write or backfill `--apply`.
- DNS, Render and LS dashboard changes, and stopping the VPS.

## Verification summary
- `npx vitest run` (apps/api), `npx tsc --noEmit` (api, web), `npm run build -w apps/web`.
- Chrome DevTools MCP on `/admin/gst`, on the WP License tab and Plugins screen at gema-ecosystem.local, and on the platform admin licenses and analytics.
- `mongosh` counts on the local DB before and after cleanup.
