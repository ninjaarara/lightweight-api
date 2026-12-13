"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronDown, Minus, Shield, Sparkles, Zap } from "lucide-react";

type BillingCycle = "monthly" | "yearly";
type Currency = "IDR" | "USD";

type PlanSpec = {
  id: "free" | "pro" | "team";
  name: string;
  tagline: string;
  popular?: boolean;
  priceMonthly: { IDR: string; USD: string };
  priceYearly: { IDR: string; USD: string };
  quotaBadge: string;
  ctaLabel: string;
  ctaHref: string;
  features: string[];
};

const PLANS: PlanSpec[] = [
  {
    id: "free",
    name: "Free",
    tagline: "For hobby projects, prototyping, and exploring all endpoints.",
    priceMonthly: { IDR: "Rp 0", USD: "$0" },
    priceYearly: { IDR: "Rp 0", USD: "$0" },
    quotaBadge: "60 req/min · 1,000 req/day",
    ctaLabel: "Start for Free",
    ctaHref: "/dashboard?tab=register",
    features: [
      "1 Personal API Key",
      "All 33+ Drama, Komik & Downloader Providers",
      "MP4 & HLS Range Streaming Proxy",
      "Standard X-RateLimit-* Response Headers",
      "Instant Self-Service Key Rotation",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    tagline: "For production apps needing fast throughput and higher daily volume.",
    popular: true,
    priceMonthly: { IDR: "Rp 99.000", USD: "$19" },
    priceYearly: { IDR: "Rp 79.000", USD: "$15" },
    quotaBadge: "300 req/min · 25,000 req/day",
    ctaLabel: "Upgrade to Pro",
    ctaHref: "/dashboard?tab=register&plan=pro",
    features: [
      "1 Personal API Key",
      "All 33+ Drama, Komik & Downloader Providers",
      "Priority Streaming & Media Resolution",
      "25× Extended Daily Request Quota",
      "Priority Developer Support",
    ],
  },
  {
    id: "team",
    name: "Team",
    tagline: "For high-traffic apps, bots, and teams requiring custom capacity.",
    priceMonthly: { IDR: "Rp 299.000", USD: "$49" },
    priceYearly: { IDR: "Rp 239.000", USD: "$39" },
    quotaBadge: "1,000 req/min · 150,000 req/day",
    ctaLabel: "Choose Team",
    ctaHref: "/dashboard?tab=register&plan=team",
    features: [
      "1 Personal API Key",
      "Admin Custom Rate & Daily Quota Overrides",
      "Dedicated Burst Capacity & Concurrency",
      "Live Usage Reset & Account Controls",
      "Team SLA & Direct Engineering Support",
    ],
  },
];

type CompareRow = {
  category?: string;
  label: string;
  free: string | boolean;
  pro: string | boolean;
  team: string | boolean;
};

const COMPARE_ROWS: CompareRow[] = [
  { category: "Request Quotas", label: "Requests per Minute", free: "60 / min", pro: "300 / min", team: "1,000 / min" },
  { label: "Daily Request Quota (UTC)", free: "1,000 / day", pro: "25,000 / day", team: "150,000 / day" },
  { label: "Personal API Keys", free: "1 active key", pro: "1 active key", team: "1 active key" },
  { label: "Real-Time X-RateLimit Headers", free: true, pro: true, team: true },
  { label: "Custom Quota Overrides", free: false, pro: false, team: true },

  { category: "Providers & Streaming", label: "Short-Drama Providers (9)", free: true, pro: true, team: true },
  { label: "Comic & Manga Catalogs (5)", free: true, pro: true, team: true },
  { label: "Media Downloaders (19)", free: true, pro: true, team: true },
  { label: "MP4 / HLS Byte-Range Proxy", free: true, pro: "Priority", team: "Dedicated" },
  { label: "Interactive API Playground", free: true, pro: true, team: true },

  { category: "Security & Operations", label: "Argon2id + HttpOnly Sessions", free: true, pro: true, team: true },
  { label: "Instant Secret Rotation & Revoke", free: true, pro: true, team: true },
  { label: "Support Level", free: "Community", pro: "Priority", team: "Team SLA" },
];

const FAQS = [
  {
    q: "How are per-minute and daily request limits calculated?",
    a: "Every authenticated request with your Bearer key increments two real-time counters: a 60-second UTC minute window and a UTC daily counter. Every response includes X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, and X-Quota-Daily-Remaining headers so your app can track usage cleanly.",
  },
  {
    q: "What happens if my app exceeds its rate limit?",
    a: "The API responds with HTTP 429 Too Many Requests alongside a structured JSON body and a Retry-After header indicating the exact seconds until the window resets. No charges or overage fees are ever triggered automatically.",
  },
  {
    q: "Why is each account limited to 1 active API key?",
    a: "Keeping 1 personal API key per account keeps credential hygiene simple and ensures your per-minute and daily request quotas stay unified in one place. You can disable, rotate your secret in one click, or revoke and regenerate your key anytime from the Dashboard.",
  },
  {
    q: "Can my request limits be customized beyond standard plans?",
    a: "Yes. On Team plans (or custom arrangements), administrators can override both your requests-per-minute ceiling and daily quota directly per account with zero downtime.",
  },
  {
    q: "Can I test all 33+ providers before upgrading?",
    a: "Yes — every Free account unlocks full access to all 9 Drama services, 5 Komik catalogs, and 19 Media Downloaders, including the Interactive Playground, right after signing up.",
  },
];

function CellValue({ val, highlight }: { val: string | boolean; highlight?: boolean }) {
  if (val === true) {
    return (
      <span
        className={`inline-flex h-5 w-5 items-center justify-center rounded-full ${
          highlight ? "bg-fd-primary/20 text-fd-primary" : "bg-fd-secondary text-fd-foreground"
        }`}
      >
        <Check className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (val === false) {
    return <Minus className="mx-auto h-4 w-4 text-fd-muted-foreground/45" />;
  }
  return (
    <span className={`font-mono text-xs ${highlight ? "font-semibold text-fd-primary" : "text-fd-foreground"}`}>
      {val}
    </span>
  );
}

export function PricingView() {
  const [billing, setBilling] = useState<BillingCycle>("monthly");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="relative flex-1 overflow-x-clip">
      {/* Subtle ambient warm-gold top glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] opacity-60 dark:opacity-100"
        style={{
          background:
            "radial-gradient(60% 60% at 50% 0%, color-mix(in oklab, var(--color-fd-primary) 13%, transparent), transparent 72%)",
        }}
      />

      <div className="relative mx-auto w-full max-w-[1320px] px-6 pb-24 pt-16 md:px-10 md:pt-20">
        {/* Hero */}
        <header className="mx-auto max-w-3xl text-center">
          <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-fd-primary">
            Pricing &amp; Quotas
          </div>
          <h1 className="mt-3 font-serif text-4xl font-semibold leading-[1.08] tracking-[-0.025em] text-fd-foreground sm:text-5xl md:text-[58px]">
            Simple, predictable request limits.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-fd-muted-foreground sm:text-[17px]">
            One personal API key per account. Scale your requests per minute and daily quota as
            your application grows — with zero hidden overage fees.
          </p>

          {/* Controls: Billing cycle + Currency */}
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3.5">
            <div
              role="group"
              aria-label="Billing cycle"
              className="inline-flex items-center rounded-xl border border-fd-border bg-fd-card p-1.5 text-sm font-medium"
            >
              <button
                type="button"
                onClick={() => setBilling("monthly")}
                className={`rounded-lg px-4 py-2 transition-colors ${
                  billing === "monthly"
                    ? "bg-fd-secondary font-semibold text-fd-foreground shadow-xs"
                    : "text-fd-muted-foreground hover:text-fd-foreground"
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBilling("yearly")}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 transition-colors ${
                  billing === "yearly"
                    ? "bg-fd-secondary font-semibold text-fd-foreground shadow-xs"
                    : "text-fd-muted-foreground hover:text-fd-foreground"
                }`}
              >
                <span>Yearly</span>
                <span className="rounded-full bg-fd-primary px-2.5 py-0.5 font-mono text-[11px] font-bold text-fd-primary-foreground">
                  20% OFF
                </span>
              </button>
            </div>

            <div
              role="group"
              aria-label="Currency"
              className="inline-flex items-center rounded-xl border border-fd-border bg-fd-card p-1.5 font-mono text-sm"
            >
              {(["IDR", "USD"] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setCurrency(cur)}
                  className={`rounded-lg px-3.5 py-2 transition-colors ${
                    currency === cur
                      ? "bg-fd-secondary font-semibold text-fd-foreground"
                      : "text-fd-muted-foreground hover:text-fd-foreground"
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>
          </div>
        </header>

        {/* 3 Plan Cards */}
        <section
          aria-label="Plan tiers"
          className="mt-14 grid grid-cols-1 gap-7 lg:grid-cols-3 lg:items-stretch"
        >
          {PLANS.map((plan) => {
            const price =
              billing === "monthly" ? plan.priceMonthly[currency] : plan.priceYearly[currency];
            const isPopular = Boolean(plan.popular);
            return (
              <div
                key={plan.id}
                className={`relative flex flex-col justify-between rounded-2xl border p-8 transition-all ${
                  isPopular
                    ? "border-fd-primary/65 bg-fd-card shadow-[0_0_50px_-14px_color-mix(in_oklab,var(--color-fd-primary)_35%,transparent)]"
                    : "border-fd-border bg-fd-card/85 hover:border-fd-border/80"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xl font-semibold text-fd-foreground">{plan.name}</h2>
                    {isPopular && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-fd-primary px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-fd-primary-foreground">
                        <Sparkles className="h-3.5 w-3.5" /> Most Popular
                      </span>
                    )}
                  </div>

                  <p className="mt-2.5 min-h-[44px] text-sm leading-relaxed text-fd-muted-foreground">
                    {plan.tagline}
                  </p>

                  {/* Price */}
                  <div className="mt-6 flex items-baseline gap-1.5">
                    <span className="font-sans text-4xl font-bold tracking-tight text-fd-foreground sm:text-[42px]">
                      {price}
                    </span>
                    <span className="font-mono text-sm text-fd-muted-foreground">
                      / {currency === "IDR" ? "bln" : "mo"}
                    </span>
                  </div>
                  <div className="mt-1.5 h-5 font-mono text-xs text-fd-muted-foreground">
                    {billing === "yearly" && plan.id !== "free"
                      ? "Billed annually · save 20%"
                      : plan.id === "free"
                        ? "Free forever · no card required"
                        : "Billed monthly · cancel anytime"}
                  </div>

                  {/* Quota highlight pill */}
                  <div
                    className={`mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 font-mono text-[13px] font-medium ${
                      isPopular
                        ? "border-fd-primary/40 bg-fd-primary/10 text-fd-primary"
                        : "border-fd-border bg-fd-background/80 text-fd-foreground"
                    }`}
                  >
                    <Zap className="h-4 w-4 shrink-0" />
                    <span>{plan.quotaBadge}</span>
                  </div>

                  <div className="my-7 h-px bg-fd-border" />

                  <ul className="space-y-3.5">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-3 text-sm text-fd-foreground">
                        <Check
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            isPopular ? "text-fd-primary" : "text-fd-muted-foreground"
                          }`}
                        />
                        <span className="leading-relaxed">{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href={plan.ctaHref}
                  className={`mt-9 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-all ${
                    isPopular
                      ? "bg-fd-primary text-fd-primary-foreground shadow-sm hover:opacity-90"
                      : "border border-fd-border bg-fd-background text-fd-foreground hover:bg-fd-accent"
                  }`}
                >
                  {plan.ctaLabel}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            );
          })}
        </section>

        {/* Feature Comparison Matrix */}
        <section className="mt-24">
          <div className="mb-9 text-center">
            <h2 className="font-serif text-3xl font-semibold tracking-tight text-fd-foreground sm:text-4xl">
              Compare Plans &amp; Limits
            </h2>
            <p className="mt-2.5 text-[15px] text-fd-muted-foreground">
              All plans share the same ultra-fast Rust API engine and identical endpoint coverage.
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-fd-border bg-fd-card">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-fd-border bg-fd-secondary/60 font-mono text-xs uppercase tracking-wider text-fd-muted-foreground">
                  <th className="w-[44%] px-6 py-4">Feature</th>
                  <th className="w-[18%] px-4 py-4 text-center">Free</th>
                  <th className="w-[19%] px-4 py-4 text-center text-fd-primary">Pro</th>
                  <th className="w-[19%] px-4 py-4 text-center">Team</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-fd-border">
                {COMPARE_ROWS.map((row) => (
                  <Fragment key={row.label}>
                    {row.category && (
                      <tr className="bg-fd-background/70">
                        <td
                          colSpan={4}
                          className="px-6 py-3 font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-fd-muted-foreground"
                        >
                          {row.category}
                        </td>
                      </tr>
                    )}
                    <tr className="transition-colors hover:bg-fd-accent/30">
                      <td className="px-6 py-4 font-medium text-fd-foreground">{row.label}</td>
                      <td className="px-4 py-4 text-center">
                        <CellValue val={row.free} />
                      </td>
                      <td className="bg-fd-primary/[0.03] px-4 py-4 text-center">
                        <CellValue val={row.pro} highlight />
                      </td>
                      <td className="px-4 py-4 text-center">
                        <CellValue val={row.team} />
                      </td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* FAQ Accordion */}
        <section className="mx-auto mt-24 max-w-3xl">
          <div className="mb-9 text-center">
            <div className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-fd-primary">
              FAQ
            </div>
            <h2 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-fd-foreground sm:text-4xl">
              Frequently asked questions
            </h2>
          </div>

          <div className="divide-y divide-fd-border overflow-hidden rounded-2xl border border-fd-border bg-fd-card">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left text-[15px] font-medium text-fd-foreground transition-colors hover:bg-fd-accent/40"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-fd-muted-foreground transition-transform duration-200 ${
                        isOpen ? "rotate-180 text-fd-primary" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-6 pb-5 text-sm leading-relaxed text-fd-muted-foreground">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Closing CTA Banner */}
        <section className="mt-24 rounded-2xl border border-fd-border bg-fd-card px-8 py-12 text-center">
          <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-fd-border bg-fd-secondary px-3.5 py-1.5 font-mono text-xs text-fd-muted-foreground">
            <Shield className="h-3.5 w-3.5 text-fd-primary" /> Real-time quota enforcement · Zero
            surprise bills
          </div>
          <h2 className="mt-4 font-serif text-3xl font-semibold tracking-tight text-fd-foreground sm:text-4xl">
            Start building with your Free API key today.
          </h2>
          <p className="mx-auto mt-2.5 max-w-xl text-sm leading-relaxed text-fd-muted-foreground sm:text-[15px]">
            Create an account in seconds, generate your personal Bearer token in the Dashboard, and
            test all 33+ providers live.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3.5">
            <Link
              href="/dashboard?tab=register"
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-fd-primary px-6 text-sm font-semibold text-fd-primary-foreground transition-opacity hover:opacity-90"
            >
              Get Free API Key <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/docs"
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-fd-border bg-fd-background px-6 text-sm font-medium text-fd-foreground transition-colors hover:bg-fd-accent"
            >
              Read Documentation
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
