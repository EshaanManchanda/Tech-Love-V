# Todo: admin sales, table tools, public home page

- [x] **P1 Payment model and webhook capture.** Adds `models/Payment.ts` and `services/payments/lsPayments.ts`. The webhook records `order_created`, renewals, and full and partial refunds, all idempotent on `provider_ref`. Initial invoices are skipped, because the order already counts them.
- [x] **P2 `npm run backfill:payments`.** Reads LS `/orders` and `/subscription-invoices`. Dry run by default; `--apply` writes and prints audit lines.
- [x] **P3 Sales report.** `GET /api/admin/analytics/sales?range=30|90|365|all` and the `/admin/sales` page. The overview gets a 30-day net revenue card; MRR/ARR are now labelled "estimated".
- [x] **P4 Admin lists.** `services/listQuery.ts`: `q`, sort allowlist, `page`/`limit` (≤100), `format=csv` (≤10,000 rows, formula-guarded). Applies to customers, licenses, products and the new `/admin/payments`. Without `page`, a list still returns the bare array.
- [x] **P5 Home page.** Real screenshots, a facts strip, how it works, a feature showcase, and an FAQ with FAQPage schema (`lib/faqs.ts`, shared with pricing and docs). Also adds the Email automations feature, a favicon, contrast fixes and the JSON-LD `<` escape.

## Waiting on the owner
- [ ] Enable `order_created` on the live LS webhook (see DEPLOY.md, "Sales data").
- [ ] Production backfill: dry run, then a snapshot, then `--apply`, each with separate approval.
- [ ] Push to `main`.
- [ ] Say which plan includes Email automations, so the site can label it.
- [ ] Replace the share (OG) image: `app/layout.tsx` and the CG schema use `marketing/hero-dashboard.png`, which shows plugin error notices.

## GST (`/admin/gst`, see DEPLOY.md "GST")
- [x] **G1 GST register, settings, GSTR-1 6A CSV and calculator** (API + admin page, 15 tests).
- [ ] Owner: confirm with your CA the treatment (export of services), SAC code and rate. Then fill in GST details.
- [ ] Owner: once registered, file an LUT (RFD-11) every financial year and record its ARN.
- [ ] Owner: backfill past Lemon Squeezy payouts (Settings → Payouts + bank FIRC) for the current FY.
