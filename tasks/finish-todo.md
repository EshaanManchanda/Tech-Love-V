# Todo: finish GST, local plugin ↔ API, site fixes (details: tasks/finish-plan.md)

## Phase 1: GST
- [x] **T1 Commit GST.** Secret check, vitest 188/188, tsc api+web, next build, browser re-check of /admin/gst. Two commits (API, Web).
- [x] **T2 GST docs.** DEPLOY.md "GST" section; GST owner TODOs in admin-sales-todo.md.
- [x] **T3 Clean local QA data.** Done for GST data; the QA admin stays until Phase 2, then is deleted.

### Checkpoint A
- [x] Tests green, builds clean, only HANDOFF* untracked

## Phase 2: plugin ↔ local API
- [x] **T4 Local API on :4100** with a test admin, plans, a test license and a test Pro ZIP.
- [x] **T5 Pro license E2E** via `CG_LICENSE_SERVER` in wp-config: activate, heartbeat, update, deactivate, plus the negative cases.
- [x] **T6 Free usage ping E2E** via a local-only mu-plugin filter.
- [x] **T7 Docs**: README local WordPress section, docs/API.md plugin contract.

### Checkpoint B
- [x] All plugin flows work against the local API; nothing written to prod

## Phase 3: website
- [x] **T8 Broken-page sweep.** All 42 public pages at 375/768/1440 and 19 admin/dashboard pages at 375: no overflow, no broken images, no console errors. Fixed: logged-out visitors got two 401s on every page (new `/api/auth/session`).
- [x] **T9** Privacy page now names MongoDB Atlas. The share image was already the clean `opengraph-image.png`. `.env.example` needs no change before the cutover.
- [ ] `marketing/hero-dashboard.png` (feature page + CG JSON-LD) still shows third-party notices. A clean replacement was captured from the local 8.0 build, but it shows unreleased menu items: waiting on the owner.
- [ ] Owner: Email automations plan label, LS `order_created`, stale test webhook, Render T5–T8 (each approved).

### Checkpoint C
- [x] Full suite green (193/193), build clean; push approved by owner 2026-12-03
