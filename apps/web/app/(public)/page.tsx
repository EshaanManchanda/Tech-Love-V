import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";
import { JsonLd } from "@/components/json-ld";
import { Screenshot } from "@/components/product-landing";
import { Card, CardContent } from "@/components/ui/card";
import { faqPageLd, pickFaqs } from "@/lib/faqs";
import { getCatalog } from "@/lib/plugin-catalog";
import cgContent from "../../../../marketing-site/content.json";
import dtContent from "../../../../marketing-site/content.dynamic-tags.json";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  title: { absolute: "Tech Love V — WordPress plugins by Eshaan Manchanda" },
  description:
    "Tech Love V by Eshaan Manchanda: WordPress plugins with a real license management system behind them. Certificate Generator is free and unlimited; Pro auto-issues from your LMS or WooCommerce.",
};

// Every claim on this page comes from marketing-site/*.json, lib/plans.ts or lib/faqs.ts: no invented numbers.
const facts = [
  "Free plan with no caps on certificates, emails or templates",
  "No license key or account needed for Free",
  "PDFs, QR codes and fonts render on your own server",
  "Pro from ₹249/month, cancel anytime",
];

const trustBullets = [
  { title: "One dashboard for every plugin", detail: "Manage licenses, billing, and downloads for everything you've bought from Tech Love V in one place." },
  { title: "Real usage-based free tiers", detail: "Every plugin ships a Free plan that's genuinely usable — not a crippled trial designed to expire." },
  { title: "Transparent pricing, always", detail: "Every price is public on the page. No quote-only walls, no surprise per-feature add-on fees." },
];

const timeSaved = [
  { name: cgContent.product_name, href: "/plugins/certificate-generator", ...cgContent.time_saved },
  { name: dtContent.product_name, href: "/plugins/dynamic-tags", ...dtContent.time_saved },
];

const useCases = [
  {
    audience: "Course creators & schools",
    detail: "Certificate Generator bulk-issues certificates and badges from a CSV for free — and with Pro, the moment a course finishes. No manual PDF work, no chasing students for their design.",
    href: "/plugins/certificate-generator",
  },
  {
    audience: "WooCommerce store owners",
    detail: "Dynamic Tags drops live price, stock, and SKU fields straight into any page or email template — no theme edit for every product change.",
    href: "/plugins/dynamic-tags",
  },
  {
    audience: "Agencies & freelancers",
    detail: "Bulk import, bulk send, and REST APIs on both plugins mean client sites scale past a handful of records without extra billable hours.",
    href: "/plugins",
  },
  {
    audience: "Page builder users (Elementor, Gutenberg, Divi)",
    detail: "Every placeholder and merge tag works in the builder you already use — no separate widget pack, no builder lock-in.",
    href: "/plugins/dynamic-tags",
  },
];

// Real screens from the plugin, copy straight from its feature list.
const showcase = ["bulk-jobs", "email-automations", "badges"].map((id) => {
  const f = cgContent.features.find((x) => x.id === id);
  if (!f) throw new Error(`content.json has no feature "${id}"`);
  return f;
});

const faqs = pickFaqs([
  "Is the free plugin really unlimited?",
  "What does Pro add?",
  "Can students verify their certificate online?",
  "How many sites can one license activate?",
  "Can I cancel or change my plan anytime?",
  "How do I pay?",
]);

export default async function Home() {
  const catalog = await getCatalog();
  return (
    <>
      <JsonLd data={faqPageLd(faqs)} />

      {/* Hero: what it is, the free path first, and a real screen of the product */}
      <section className="bg-slate-50">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:py-24 lg:grid-cols-[1fr_1.1fr]">
          <div className="text-center lg:text-left">
            <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">WordPress plugins by Tech Love V</p>
            <h1 className="mt-3 font-display text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">{cgContent.hero.headline}</h1>
            <p className="mx-auto mt-5 max-w-xl text-lg text-slate-600 lg:mx-0">{cgContent.hero.subheadline}</p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row lg:justify-start">
              <Link
                href="/plugins/certificate-generator"
                className="rounded-md bg-brand-600 px-6 py-3 text-center text-sm font-semibold text-white shadow-sm hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
              >
                Get Certificate Generator free
              </Link>
              <Link
                href="/certificate-generator/pricing"
                className="rounded-md bg-white px-6 py-3 text-center text-sm font-semibold text-slate-900 ring-1 ring-slate-300 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                See Pro pricing
              </Link>
            </div>
            <p className="mt-4 text-sm text-slate-500">
              Also from us:{" "}
              <Link href="/plugins/dynamic-tags" className="font-medium text-brand-600 hover:underline">
                Dynamic Tags
              </Link>{" "}
              for WooCommerce and page builders.
            </p>
          </div>
          <div className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:duration-700">
            <Screenshot file="template-editor-field-mapping.png" alt="Certificate Generator's template editor with name, school and date fields placed on a certificate" priority />
          </div>
        </div>
      </section>

      {/* Facts strip */}
      <section aria-label="At a glance" className="border-y border-slate-200 bg-white">
        <ul className="mx-auto grid max-w-6xl gap-x-6 gap-y-3 px-4 py-6 text-sm text-slate-700 sm:grid-cols-2 lg:grid-cols-4">
          {facts.map((f) => (
            <li key={f} className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden />
              {f}
            </li>
          ))}
        </ul>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-4 py-20">
        <h2 className="text-center font-display text-3xl font-bold text-slate-900">{cgContent.how_it_works.headline}</h2>
        <ol className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {cgContent.how_it_works.steps.map((s, i) => (
            <li key={s.title} className="rounded-lg bg-white p-5 ring-1 ring-slate-200">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white">{i + 1}</span>
              <h3 className="mt-3 font-semibold text-slate-900">{s.title}</h3>
              <p className="mt-1.5 text-sm text-slate-600">{s.detail}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Feature showcase: alternating real screenshots */}
      <section className="border-t border-slate-200 bg-slate-50 py-20">
        <div className="mx-auto max-w-6xl space-y-20 px-4">
          {showcase.map((f, i) => (
            <div key={f.id} className="grid items-center gap-10 lg:grid-cols-2">
              <div className={i % 2 === 1 ? "lg:order-2" : undefined}>
                <Screenshot file={f.screenshot_ref} alt={f.title} fit={f.id === "badges" ? "contain" : "cover"} />
              </div>
              <div>
                <h2 className="font-display text-2xl font-bold text-slate-900">{f.title}</h2>
                <p className="mt-3 text-lg font-medium text-slate-700">{f.pitch}</p>
                <p className="mt-3 text-slate-600">{f.detail}</p>
                <Link href="/plugins/certificate-generator#features" className="mt-4 inline-block text-sm font-semibold text-brand-600 hover:underline">
                  See every feature →
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Featured plugins */}
      <section className="mx-auto max-w-5xl px-4 py-20">
        <h2 className="text-center font-display text-2xl font-bold text-slate-900">Our plugins</h2>
        <div className="mt-10 grid gap-6 sm:grid-cols-2">
          {catalog.map((plugin) => (
            <Link key={plugin.slug} href={plugin.href}>
              <Card className={`h-full overflow-hidden border-t-4 ${plugin.accent} transition-shadow hover:shadow-lg`}>
                <CardContent className="pt-6">
                  <h3 className="font-display text-lg font-semibold text-slate-900">{plugin.name}</h3>
                  <p className="mt-2 text-sm text-slate-600">{plugin.tagline}</p>
                  <p className="mt-4 text-sm font-medium text-brand-700">{plugin.startingPrice}</p>
                  <span className="mt-4 inline-block text-sm font-medium text-brand-600">Learn more →</span>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
        <p className="mt-8 text-center text-sm text-slate-500">
          <Link href="/plugins" className="font-medium text-brand-600 underline">
            See the full catalog
          </Link>
        </p>
      </section>

      {/* Time saved */}
      <section className="border-y border-slate-200 bg-brand-600">
        <div className="mx-auto max-w-5xl px-4 py-16">
          <h2 className="text-center font-display text-2xl font-bold text-white">Time back in your week, not more busywork</h2>
          <div className="mt-10 grid gap-6 sm:grid-cols-2">
            {timeSaved.map((t) => (
              <Link key={t.name} href={t.href} className="block rounded-lg bg-white/10 p-6 ring-1 ring-white/20 transition-colors hover:bg-white/15">
                <p className="font-display text-3xl font-extrabold text-white">{t.stat}</p>
                <p className="mt-1 text-sm font-medium text-white">{t.label}</p>
                <p className="mt-3 text-sm text-white">{t.detail}</p>
                <p className="mt-3 text-sm font-semibold text-white">{t.name} →</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Built for how you work */}
      <section className="mx-auto max-w-5xl px-4 py-20">
        <h2 className="text-center font-display text-2xl font-bold text-slate-900">Built for how you actually work</h2>
        <p className="mx-auto mt-2 max-w-xl text-center text-slate-600">Real jobs our plugins were built to shorten — not hypothetical use cases.</p>
        <div className="mt-10 grid gap-6 sm:grid-cols-2">
          {useCases.map((u) => (
            <Link key={u.audience} href={u.href} className="block rounded-lg bg-white p-5 ring-1 ring-slate-200 transition-shadow hover:shadow-md">
              <h3 className="font-semibold text-slate-900">{u.audience}</h3>
              <p className="mt-1.5 text-sm text-slate-600">{u.detail}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Why Tech Love V */}
      <section className="border-y border-slate-200 bg-slate-50 py-16">
        <div className="mx-auto max-w-5xl px-4">
          <h2 className="text-center font-display text-2xl font-bold text-slate-900">Why Tech Love V</h2>
          <div className="mt-10 grid gap-6 sm:grid-cols-3">
            {trustBullets.map((b, i) => (
              <div key={b.title} className="rounded-lg bg-white p-5 ring-1 ring-slate-200">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">{i + 1}</span>
                <h3 className="mt-3 font-semibold text-slate-900">{b.title}</h3>
                <p className="mt-1.5 text-sm text-slate-600">{b.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ: native disclosure, no JS */}
      <section className="mx-auto max-w-3xl px-4 py-20">
        <h2 className="text-center font-display text-2xl font-bold text-slate-900">Questions people ask before installing</h2>
        <div className="mt-10 divide-y divide-slate-200 rounded-lg bg-white ring-1 ring-slate-200">
          {faqs.map((f) => (
            <details key={f.q} className="group px-5">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium text-slate-900 [&::-webkit-details-marker]:hidden">
                {f.q}
                <span className="shrink-0 text-xl leading-none text-slate-400 transition-transform group-open:rotate-45" aria-hidden>
                  +
                </span>
              </summary>
              <p className="pb-5 text-sm text-slate-600">{f.a}</p>
            </details>
          ))}
        </div>
        <p className="mt-6 text-center text-sm text-slate-500">
          More in the{" "}
          <Link href="/docs#faq" className="font-medium text-brand-600 hover:underline">
            documentation
          </Link>
          .
        </p>
      </section>

      {/* Final CTA */}
      <section className="bg-brand-600 py-20">
        <div className="mx-auto max-w-3xl px-4 text-center">
          <h2 className="font-display text-2xl font-bold text-white">Issue your first certificate today</h2>
          <p className="mt-2 text-brand-100">The free plugin is unlimited. No card, no license key, no account needed.</p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <Link href="/plugins/certificate-generator" className="inline-block rounded-md bg-white px-6 py-3 text-sm font-semibold text-brand-700 hover:bg-brand-50">
              Get Certificate Generator free
            </Link>
            <Link href="/plugins" className="inline-block rounded-md bg-brand-700/40 px-6 py-3 text-sm font-medium text-white ring-1 ring-white/40 hover:bg-brand-700/60">
              Browse all plugins
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
