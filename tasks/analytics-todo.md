# Todo: Analytics (details: tasks/analytics-plan.md)

- [x] **A2 Count plugin ZIP downloads.** Adds the `DownloadStat` model (daily `$inc` upsert); `sendZip` records a download only once streaming starts; source is `site` or `auto-update`.
  - Verify: tests for increments, same-day accumulation, no count on 404 or 403, the auto-update source.
- [x] **A3 `GET /api/admin/analytics/report?days=7|30|90`.** Returns zero-filled daily downloads, installs and activations, plus breakdowns.
  - Verify: tests for zero-fill, range boundaries, the 14-day "active" rule, empty data, 403 for non-admins, 400 for a bad `days`.
- [x] **A4 WordPress.org stats.** Adds `Product.wporg_slug` and `GET /api/admin/analytics/wporg`: 8 s timeout, 1 h cache, per-product errors.
  - Verify: stubbed-fetch tests for the shape, cache, not-found and network error.
- [x] **A5 `/admin/analytics` page.** Range buttons, KPIs, SVG bar charts, breakdowns, WordPress.org card, CSV export; adds the nav entry and the product `wporg_slug` field.
  - Verify: web build; Docker stack with seeded data; 375, 768 and 1440 px layouts.
- [ ] **A1 Vercel Web Analytics.** Adds `<Analytics />` to the root layout and a privacy page note.
  - Verify: web build; the script tag is present in the page.

## Checkpoint
- [ ] API tests and web build green; Docker smoke test; test data deleted
- [ ] Ask before pushing (a push to main deploys the web to Vercel)
