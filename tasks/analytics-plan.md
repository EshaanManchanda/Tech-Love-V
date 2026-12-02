# Plan: Analytics: website visitors, plugin downloads, installs, WordPress.org stats and Pro activations

> The deploy plan (Phase 2, T5–T9) is still open in `tasks/plan.md` and `tasks/todo.md`. To avoid overwriting it, this plan is saved as **`tasks/analytics-plan.md`** with its checklist in **`tasks/analytics-todo.md`**.

## Context
You want to see how many people visit the website, how often the plugin is downloaded and installed, and a combined report. What exists today:
- **`/admin` Overview**: money only (MRR, ARR, customers, licenses), from `GET /api/admin/analytics/overview` (`apps/api/src/routes/admin.ts:402`).
- **`/admin/sites` "Free sites"**: a raw list of Free installs that opted in to the usage ping (`models/SiteInstall.ts`, `routes/sites.ts`). It has no totals or trends.
- **Nothing** counts website visits or ZIP downloads.

Your decisions:
- Visitors are counted with **Vercel Web Analytics**. It is cookieless, so the "no analytics cookies" line on the privacy page stays true, and the numbers live in Vercel's dashboard.
- The page includes all four plugin data sources: downloads, install trends, WordPress.org stats and Pro activations.
- The report is a new **`/admin/analytics` page**.

Data facts I checked:
- The WordPress.org API works: `plugins/info/1.2` returns `active_installs`, `downloaded`, `rating` and `num_ratings`; `stats/plugin/1.0/downloads.php?slug=&limit=N` returns daily downloads; an unknown slug returns `{"error":"Plugin not found."}`.
- I don't know the Free plugin's WordPress.org slug, so it becomes a per-product field. If it's left blank, that section is hidden.
- `Activation` has `activated_at` but no deactivation history; a deactivation deletes the record. The report can show new activations per day and the current total, but not deactivations over time.
- `SiteInstall` has `first_seen`, `last_seen` and `status`, but no deactivation date. "Deactivated per day" is therefore approximated by `last_seen` on deactivated rows, and the page says so.

## Tasks

**A1: Website visitors through Vercel Web Analytics (S)**
- Add the `@vercel/analytics` dependency to `apps/web` (the only new dependency). Add `<Analytics />` to `apps/web/app/layout.tsx`.
- Add a sentence to `apps/web/app/(public)/privacy/page.tsx` saying Vercel Web Analytics counts page views without cookies.
- In the self-hosted Docker web image the script simply 404s, which is harmless.
- `/admin/analytics` gets a "Website visitors →" link to the Vercel project's Analytics tab. You must turn on Analytics in Vercel → Project → Analytics. The free Hobby plan has a monthly event cap.
- **Accept when:** the web build is clean, and the page source includes `/_vercel/insights/script.js`.

**A2: Count plugin ZIP downloads (M)**
- New model `DownloadStat`, one row per day, product, edition, version and source, with a count:
  - Fields: `date` (YYYY-MM-DD), `product`, `edition`, `version`, `source` (`site` or `auto-update`), `count`.
  - A unique compound index on the key fields.
  - Writes use `$inc` with upsert, so it's safe under concurrency and stores daily totals only. No IP or user is stored.
- `services/zipStorage.ts` `sendZip(res, version, notFound, count?)` records a download only once the file is found and streaming starts. It records fire-and-forget: a failure is logged and never blocks the download.
- Callers:
  - `routes/downloads.ts` passes `source: "site"`.
  - `routes/pluginLicense.ts` `/download` passes `source: "auto-update"`.
- **Tests:**
  - A free download increments the right row.
  - Two downloads on the same day give `count: 2`.
  - A 404 doesn't count.
  - Auto-update downloads are counted under `auto-update`.
  - A 403 on a Pro download without a license doesn't count.

**A3: Report endpoint (M)**
- `GET /api/admin/analytics/report?days=7|30|90`. It uses `requireAdmin` (already on `adminRouter`), and `days` is checked with zod and limited to 7, 30 or 90.
- Returns:
  - `downloads`:
    - `daily`: one entry per day with free, pro and auto-update counts, zero-filled so the chart has no gaps.
    - `totals`, and the top 10 entries of `byVersion`.
  - `installs` (opted-in Free sites):
    - `activeNow`: status active and seen in the last 14 days, since the ping is weekly.
    - `newDaily` from `first_seen`, and `deactivatedDaily` (approximate, see Context).
    - Breakdowns: plugin, WordPress and PHP versions (top 10 each), `proActive` share, and integration counts.
  - `activations` (Pro):
    - `newDaily` from `activated_at`.
    - `activeTotal`.
- Built from Mongo aggregations only, following the style of `/analytics/overview`.
- **Tests:**
  - Zero-filled days.
  - Each date-range boundary.
  - The 14-day rule for "active".
  - Empty collections return zeros, not errors.
  - A non-admin gets 403.
  - A bad `days` value gets 400.

**A4: WordPress.org stats (S)**
- `models/Product.ts`: add an optional `wporg_slug`, editable in Admin → Products → edit. The slug is validated against `^[a-z0-9-]+$`.
- `GET /api/admin/analytics/wporg?days=N` returns, for each product with a slug:
  - `active_installs`, `downloaded`, `rating`, `num_ratings` and `version`.
  - Daily downloads.
- **Fetching:**
  - It uses Node's built-in `fetch` with an 8-second timeout.
  - Results are cached in memory for 1 hour. ponytail: a per-process cache resets when the instance restarts, which is fine for one free instance.
  - A WordPress.org error or "Plugin not found." returns `{ slug, error }` for that product, so the page shows a message and stays up.
- **Tests:** the external call is replaced with a stub (it's a network boundary). They check the parsed shape, that the cache is used, the not-found case, and the timeout or network error case.

**A5: `/admin/analytics` page (M)**
- Add `apps/web/app/admin/analytics/page.tsx`, plus a nav entry in `components/portal-shell.tsx` (BarChart3 icon).
- **Contents:**
  - 7, 30 and 90 day buttons.
  - A KPI row: downloads, new Free installs, active Free sites, new Pro activations, and WordPress.org active installs.
  - Daily bar charts for downloads (stacked free, pro and auto-update), installs, and activations.
  - Breakdown tables for versions, WordPress, PHP and integrations.
  - A WordPress.org card.
  - The Vercel link from A1.
  - "Export CSV" for each daily series, generated in the browser from data the page already has. It needs no server code.
- **Charts:** one small hand-written SVG `components/ui/bar-chart.tsx`, with axis labels, hover values and an accessible `<title>`. Follow the `dataviz` skill when building it. No chart library.
- Loading skeletons, an empty state when there's no data yet, and an error state when a request fails, all using the existing `Skeleton` and `EmptyState`.
- **Accept when:** in the local Docker stack the page loads with real seeded data, and checks out at 375, 768 and 1440 px. The browser tool isn't connected, so I'll check with screenshots if it's available, or say clearly that I couldn't.

## Order
A2 → A3 → A4 → A5. A1 is independent. Each task gets its own commit with its tests. After A5 come the full API tests, the web build, a check in the Docker Compose stack, and then a push. Pushing to main deploys the web to Vercel, so I'll ask before I push.

## Files
- **API:**
  - `models/DownloadStat.ts` (new) and `models/Product.ts`
  - `services/zipStorage.ts`
  - `routes/downloads.ts`, `routes/pluginLicense.ts`
  - `routes/admin.ts` (report and wporg), `routes/adminProducts.ts` (`wporg_slug`)
  - `openapi.ts`
  - Tests: `__tests__/downloadStats.test.ts` and `__tests__/analyticsReport.test.ts`
- **Web:**
  - `app/layout.tsx`, `app/(public)/privacy/page.tsx`
  - `app/admin/analytics/page.tsx`, `components/ui/bar-chart.tsx`, `components/portal-shell.tsx`
  - the admin product edit form (`wporg_slug`)

## Risks
| Risk | Mitigation |
|---|---|
| Visitor numbers aren't in the admin page | That was your choice. The page links to the Vercel dashboard. A self-hosted counter can be added later without changing anything else. |
| Install numbers only cover opted-in Free sites | Labelled "opted-in sites". WordPress.org installs and download counts cover everyone else. |
| Download counts include bots | Accepted for now. A user-agent filter can come later. |
| The free Render instance sleeping delays download counts | No data is lost: the count is written in the same request as the download. |

## Verification
- `npm run test:api`, with the new tests for A2–A4.
- `npm run build -w apps/web`.
- `docker compose --profile app up --build`, then:
  1. Download the Free ZIP twice, then check that the report shows 2.
  2. Seed a test `SiteInstall` and `Activation`, then check that the counts appear.
  3. Set `wporg_slug` to `akismet` locally, then check that the WordPress.org card shows real numbers.
  4. Run the page through the visual checks.
- Delete the test data afterwards.
