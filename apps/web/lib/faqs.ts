// FAQ answers shown on the site, kept in one place so the home, pricing and docs pages
// (and their FAQPage schema) never disagree. Every answer must match documentation.md / lib/plans.ts.

export interface Faq {
  q: string;
  a: string;
}

export const BILLING_FAQS: Faq[] = [
  { q: "Is the free plugin really unlimited?", a: "Yes. The free Certificate Generator has no caps on certificates, emails, CSV imports or templates, needs no license key and never contacts our license server. You can download it without an account." },
  { q: "What does Pro add?", a: "Pro is a small add-on plugin installed next to the free one. It auto-issues certificates from Tutor LMS, LearnDash, LifterLMS, Sensei LMS, LearnPress and WooCommerce (including past completions), and adds a REST API with scoped keys and bulk jobs, signed webhooks, n8n / Zapier templates on an Automation page, WhatsApp delivery, custom .ttf font upload, the school bulk ZIP shortcode and priority support." },
  { q: "Do I need the free plugin to use Pro?", a: "Yes. Install and activate Certificate Generator (free) first, then upload the Pro add-on from your dashboard's Downloads page and activate your license key under Settings → License." },
  { q: "How many sites can one license activate?", a: "Pro activates 1 site; Business activates up to 5. Deactivate a site from your dashboard to free up a slot. The free plugin works on any number of sites." },
  { q: "Can I cancel or change my plan anytime?", a: "Yes. Use Manage Billing on your dashboard to open the Lemon Squeezy customer portal and update or cancel your subscription. If Pro lapses, the free plugin keeps working with all your certificates." },
  { q: "Monthly or yearly?", a: "Pro is ₹249/month or ₹2,499/year — the yearly plan saves about two months." },
  { q: "How do I pay?", a: "Checkout is run by Lemon Squeezy, our merchant of record. You pay in Indian rupees, and Lemon Squeezy emails you the invoice." },
];

export const USAGE_FAQS: Faq[] = [
  { q: "Can I send certificates to teachers and schools too, not just students?", a: "Yes — the bulk send page lets you choose the entity type before filtering, and each entity type has its own email template." },
  { q: "Will re-sending skip students who already received their certificate?", a: "Yes — \"Skip already sent\" (checked by default) checks the email log and skips recipients with a sent entry for their certificate." },
  { q: "Can I use a Gmail account to send emails?", a: "Yes, but Gmail requires an App Password. In WP Mail SMTP, choose Gmail as the mailer, use smtp.gmail.com on port 587, and your App Password." },
  { q: "How do I change the certificate PDF design?", a: "Edit the template — upload a new background and reposition fields. Future PDFs use the new design; already-generated PDFs are unchanged." },
  { q: "Can students verify their certificate online?", a: "Yes — every certificate's QR code links to a public verification page, and visitors can also search by serial number or email." },
  { q: "Is the plugin multisite compatible?", a: "It's designed for single-site use. The free plugin works on any number of sites; a Pro license activates 1 site and Business up to 5." },
];

/** Pick FAQs by exact question text, so a reworded answer elsewhere can't silently drop off the home page. */
export function pickFaqs(questions: string[]): Faq[] {
  const all = [...BILLING_FAQS, ...USAGE_FAQS];
  return questions.map((q) => {
    const hit = all.find((f) => f.q === q);
    if (!hit) throw new Error(`FAQ not found: ${q}`);
    return hit;
  });
}

export function faqPageLd(faqs: Faq[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}
