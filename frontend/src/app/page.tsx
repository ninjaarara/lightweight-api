import type { Metadata } from "next";
import Link from "next/link";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import { baseOptions } from "../lib/docs-tree";
import { BrandLogo } from "../components/brand-logo";
import { FumaHeroConsole } from "../components/fuma-hero-console";
import {
  FumaCodeModule,
  FumaFeaturesDeck,
  FumaLayersStack,
  FumaQuickCommand,
} from "../components/fuma-landing-sections";
import { ServiceCatalog } from "../components/service-catalog";
import { ArrowRight } from "lucide-react";
import "./landing.css";

export const metadata: Metadata = {
  icons: {
    icon: "/logo.png",
    shortcut: "/logo.png",
    apple: "/logo.png",
  },
};

export default function Home() {
  return (
    <div className="fuma-landing min-h-screen">
      <HomeLayout
        {...baseOptions}
        nav={{
          ...baseOptions.nav,
          title: <BrandLogo />,
        }}
      >
        <main className="flex flex-1 flex-col">
          {/* ================================================================
              01. HERO — Editorial Print + Grained Interactive Hardware Console
              ================================================================ */}
          <section
            id="hero"
            className="mx-auto w-full max-w-[var(--max)] px-[var(--gutter)] pb-20 pt-14 lg:pb-24 lg:pt-16"
          >
            <div className="@container grid grid-cols-1 items-center gap-y-12 [--mm:calc(100cqw/150)] sm:[--mm:calc(100cqw/300)] md:[--mm:calc(88cqw/300)] lg:[--mm:calc(76cqw/300)] xl:grid-cols-[minmax(0,1fr)_auto] xl:gap-x-[var(--col-gap)] xl:[--mm:calc(62cqw/300)]">
              {/* Left Editorial Print */}
              <div className="flex flex-col items-start">
                <h1
                  className="font-serif text-[2.85rem] font-semibold leading-[1.06] tracking-[-0.02em] sm:text-[3.35rem] lg:text-[3.6rem]"
                  style={{ color: "var(--ink)" }}
                >
                  Build better
                  <br />
                  <span className="italic font-normal">APIs, in seconds.</span>
                </h1>

                <p
                  className="mt-5 max-w-md text-base leading-relaxed sm:text-[17px]"
                  style={{ color: "var(--ink)" }}
                >
                  Lightweight API is a unified REST API platform for developers — 9 short-drama
                  services, 5 Indonesian comic catalogs, web novels, and 19 media downloaders.
                </p>

                {/* 3 Monochrome Geometric Pillars */}
                <div className="mt-9 grid w-full max-w-md grid-cols-3 gap-5">
                  <div className="flex flex-col items-start gap-2.5">
                    <svg
                      viewBox="0 0 36 36"
                      className="h-9 w-9"
                      style={{ color: "var(--ink)" }}
                      fill="none"
                      aria-hidden="true"
                    >
                      <circle cx="18" cy="18" r="14" stroke="currentColor" strokeWidth="1.5" />
                      <circle cx="15" cy="19" r="9.5" fill="currentColor" />
                      <circle cx="24" cy="10" r="2.5" fill="currentColor" />
                    </svg>
                    <div
                      className="text-[13.5px] font-medium leading-snug"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      Powerful
                      <br />
                      yet simple
                    </div>
                  </div>

                  <div className="flex flex-col items-start gap-2.5">
                    <svg
                      viewBox="0 0 36 36"
                      className="h-9 w-9"
                      style={{ color: "var(--ink)" }}
                      fill="none"
                      aria-hidden="true"
                    >
                      <circle cx="18" cy="18" r="10.5" fill="currentColor" />
                      <rect
                        x="5"
                        y="15.5"
                        width="26"
                        height="5"
                        rx="2.5"
                        fill="var(--paper)"
                        stroke="currentColor"
                        strokeWidth="1.5"
                      />
                    </svg>
                    <div
                      className="text-[13.5px] font-medium leading-snug"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      33+ services
                      <br />
                      at every layer
                    </div>
                  </div>

                  <div className="flex flex-col items-start gap-2.5">
                    <svg
                      viewBox="0 0 36 36"
                      className="h-9 w-9"
                      style={{ color: "var(--ink)" }}
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M18 5v26M9 12h18M7 18h22M11 24h14"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                    </svg>
                    <div
                      className="text-[13.5px] font-medium leading-snug"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      Compatible
                      <br />
                      with your stack
                    </div>
                  </div>
                </div>

                {/* Perforation + Chevrons */}
                <div
                  className="mt-9 flex w-full max-w-md items-center gap-3"
                  style={{ color: "var(--ink-muted)" }}
                >
                  <div
                    className="h-px flex-1 border-t border-dashed opacity-45"
                    style={{ borderColor: "var(--ink-rule)" }}
                  />
                  <span className="font-mono text-xs tracking-widest opacity-60">&gt;&gt;&gt;</span>
                </div>

                {/* Spine Band: Corner-Bracketed Emblem + Real Metrics */}
                <div className="mt-7 flex items-center gap-6">
                  <div
                    className="relative flex h-16 w-16 shrink-0 items-center justify-center"
                    style={{ color: "var(--ink)" }}
                  >
                    <span className="absolute left-0 top-0 h-2.5 w-2.5 border-l border-t border-current opacity-45" />
                    <span className="absolute right-0 top-0 h-2.5 w-2.5 border-r border-t border-current opacity-45" />
                    <span className="absolute bottom-0 left-0 h-2.5 w-2.5 border-b border-l border-current opacity-45" />
                    <span className="absolute bottom-0 right-0 h-2.5 w-2.5 border-b border-r border-current opacity-45" />
                    <svg viewBox="0 0 40 40" className="h-10 w-10" fill="none" aria-hidden="true">
                      <circle cx="20" cy="20" r="10" fill="currentColor" />
                      <path d="M4 20h32" stroke="var(--paper)" strokeWidth="2.4" />
                      <path d="M5 20h30" stroke="currentColor" strokeWidth="1.2" />
                    </svg>
                  </div>

                  <div className="shrink-0">
                    <div
                      className="text-3xl font-bold leading-none tracking-tight"
                      style={{ color: "var(--ink)" }}
                    >
                      33+
                    </div>
                    <div className="mt-1 text-sm" style={{ color: "var(--ink-muted)" }}>
                      providers
                    </div>
                  </div>

                  <ul
                    className="space-y-0.5 text-[13.5px] leading-relaxed"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    <li style={{ color: "var(--ink)" }}>9 Short Drama</li>
                    <li>5 Komik &amp; Manga</li>
                    <li>19 Downloaders</li>
                    <li>Web Novels</li>
                    <li>MP4 / HLS Proxy</li>
                  </ul>
                </div>

                {/* Signature Fumadocs Tag CTA + Inline Quick Command */}
                <div className="mt-9 flex flex-wrap items-center gap-3">
                  <Link
                    href="/docs"
                    className="inline-flex h-11 items-center pl-5 pr-7 text-[15px] font-semibold shadow-sm transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: "var(--orange)",
                      color: "var(--on-orange)",
                      clipPath: "polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%)",
                    }}
                  >
                    Get started
                  </Link>
                  <Link
                    href="/docs/playground"
                    className="inline-flex h-11 items-center gap-2 border px-4 font-mono text-[13px] transition-colors hover:bg-fd-accent"
                    style={{
                      borderColor: "var(--color-fd-border)",
                      color: "var(--ink)",
                    }}
                  >
                    <span>curl api.suraweb.tech/api/v1</span>
                    <ArrowRight className="h-3.5 w-3.5 opacity-60" />
                  </Link>
                </div>
              </div>

              {/* Right Tactile Hardware Console (Exact Fumadocs 300mm × 242mm proportion + cropped wordmark) */}
              <div className="grid justify-self-center xl:w-[calc(var(--mm)*300)]">
                <FumaHeroConsole />
              </div>
            </div>
          </section>

          {/* ================================================================
              02. FEATURES — Tactile Pad Matrix (Every capability as a real pad)
              ================================================================ */}
          <section className="mx-auto w-full max-w-[var(--max)] px-[var(--gutter)] py-16 lg:py-20">
            <div
              className="mb-10 border-t pt-10"
              style={{ borderColor: "var(--ink-rule)", borderTopWidth: "1.5px" }}
            >
              <div className="grid grid-cols-1 items-end gap-6 lg:grid-cols-12">
                <div className="lg:col-span-6">
                  <div
                    className="mb-2 font-mono text-[11px] uppercase tracking-widest"
                    style={{ color: "var(--orange-ink)" }}
                  >
                    01 · Capabilities
                  </div>
                  <h2
                    className="font-serif text-3xl font-semibold leading-[1.1] tracking-[-0.02em] sm:text-4xl lg:text-[2.75rem]"
                    style={{ color: "var(--ink)" }}
                  >
                    One machine,{" "}
                    <span className="italic font-normal">every media format.</span>
                  </h2>
                </div>
                <div className="lg:col-span-6">
                  <p className="max-w-xl text-sm leading-relaxed sm:text-[15px]" style={{ color: "var(--ink)" }}>
                    Press any hardware pad below to inspect live endpoints, response latencies, and
                    normalized JSON contracts across Drama, Comics, Novels, and Downloaders.
                  </p>
                </div>
              </div>
            </div>

            <FumaFeaturesDeck />
          </section>

          {/* ================================================================
              03. WRITE / GENERATE — Print + Live Request Cartridge
              ================================================================ */}
          <section className="mx-auto w-full max-w-[var(--max)] px-[var(--gutter)] py-16 lg:py-20">
            <div
              className="grid grid-cols-1 items-center gap-10 border-t pt-12 lg:grid-cols-12"
              style={{ borderColor: "var(--ink-rule)", borderTopWidth: "1.5px" }}
            >
              <div className="lg:col-span-5">
                <div
                  className="mb-2 font-mono text-[11px] uppercase tracking-widest"
                  style={{ color: "var(--orange-ink)" }}
                >
                  02 · Developer Experience
                </div>
                <h2
                  className="font-serif text-3xl font-semibold leading-[1.1] tracking-[-0.02em] sm:text-4xl"
                  style={{ color: "var(--ink)" }}
                >
                  Zero glue code,{" "}
                  <span className="italic font-normal">just HTTP.</span>
                </h2>
                <p className="mt-4 text-sm leading-relaxed sm:text-[15px]" style={{ color: "var(--ink)" }}>
                  Every service shares the exact same Bearer authentication header, language query
                  parameter, and OpenAPI 3.1 schema — ready for TypeScript, Python, Go, or cURL.
                </p>

                <div
                  className="my-6 flex items-center gap-3"
                  style={{ color: "var(--ink-muted)" }}
                >
                  <div
                    className="h-px flex-1 border-t border-dashed opacity-45"
                    style={{ borderColor: "var(--ink-rule)" }}
                  />
                  <span className="font-mono text-xs tracking-widest opacity-60">&gt;&gt;&gt;</span>
                </div>

                <Link
                  href="/docs/playground"
                  className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider hover:underline"
                  style={{ color: "var(--orange-ink)" }}
                >
                  Launch Interactive Playground <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="lg:col-span-7">
                <FumaCodeModule />
              </div>
            </div>
          </section>

          {/* ================================================================
              04. LAYERS — Stacked Architecture Plates
              ================================================================ */}
          <section className="mx-auto w-full max-w-[var(--max)] px-[var(--gutter)] py-16 lg:py-20">
            <div
              className="grid grid-cols-1 items-center gap-10 border-t pt-12 lg:grid-cols-12"
              style={{ borderColor: "var(--ink-rule)", borderTopWidth: "1.5px" }}
            >
              <div className="order-2 lg:order-1 lg:col-span-7">
                <FumaLayersStack />
              </div>

              <div className="order-1 lg:order-2 lg:col-span-5">
                <div
                  className="mb-2 font-mono text-[11px] uppercase tracking-widest"
                  style={{ color: "var(--orange-ink)" }}
                >
                  03 · Architecture
                </div>
                <h2
                  className="font-serif text-3xl font-semibold leading-[1.1] tracking-[-0.02em] sm:text-4xl"
                  style={{ color: "var(--ink)" }}
                >
                  Engineered in Rust,{" "}
                  <span className="italic font-normal">built for speed.</span>
                </h2>
                <p className="mt-4 text-sm leading-relaxed sm:text-[15px]" style={{ color: "var(--ink)" }}>
                  Axum async runtime handles concurrent media resolution, video Range proxying, and PostgreSQL
                  key verification with minimal memory footprint.
                </p>

                <div
                  className="my-6 flex items-center gap-3"
                  style={{ color: "var(--ink-muted)" }}
                >
                  <div
                    className="h-px flex-1 border-t border-dashed opacity-45"
                    style={{ borderColor: "var(--ink-rule)" }}
                  />
                  <span className="font-mono text-xs tracking-widest opacity-60">&gt;&gt;&gt;</span>
                </div>

                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider hover:underline"
                  style={{ color: "var(--orange-ink)" }}
                >
                  Open Developer Portal <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </section>

          {/* ================================================================
              05. SHOWCASE / CATALOG — Unified Content Catalog
              ================================================================ */}
          <section
            className="mx-auto w-full max-w-[var(--max)] px-[var(--gutter)] py-16 lg:py-20"
            id="services"
          >
            <div
              className="mb-8 border-t pt-10"
              style={{ borderColor: "var(--ink-rule)", borderTopWidth: "1.5px" }}
            >
              <div
                className="mb-2 font-mono text-[11px] uppercase tracking-widest"
                style={{ color: "var(--orange-ink)" }}
              >
                04 · Service Index
              </div>
              <h2
                className="font-serif text-3xl font-semibold leading-[1.1] tracking-[-0.02em] sm:text-4xl"
                style={{ color: "var(--ink)" }}
              >
                Unified Content{" "}
                <span className="italic font-normal">Catalog.</span>
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed" style={{ color: "var(--ink)" }}>
                Browse all integrated Drama, Comic, Novel, and Downloader providers and jump
                straight into their documentation.
              </p>
            </div>
            <ServiceCatalog />
          </section>

          {/* ================================================================
              06. START — Quick Command & Closing Editorial CTA
              ================================================================ */}
          <section className="mx-auto w-full max-w-[var(--max)] px-[var(--gutter)] py-16 lg:py-20">
            <div
              className="flex flex-col items-center border-t pt-16 text-center"
              style={{ borderColor: "var(--ink-rule)", borderTopWidth: "1.5px" }}
            >
              <h2
                className="font-serif text-4xl font-semibold leading-[1.08] tracking-[-0.02em] sm:text-5xl"
                style={{ color: "var(--ink)" }}
              >
                Start building
                <br />
                <span className="italic font-normal">in seconds.</span>
              </h2>

              <div className="mt-8">
                <FumaQuickCommand />
              </div>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/docs"
                  className="inline-flex h-10 items-center gap-2 rounded-lg px-6 text-sm font-semibold shadow-sm transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: "var(--orange)",
                    color: "var(--on-orange)",
                  }}
                >
                  Read Documentation <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/docs/playground"
                  className="fuma-cap inline-flex h-10 items-center gap-2 rounded-lg px-6 text-sm font-medium"
                  style={{ color: "var(--ink)" }}
                >
                  Try Live Playground
                </Link>
              </div>
            </div>
          </section>

          {/* ================================================================
              07. COLOPHON — Minimal Poster Footer
              ================================================================ */}
          <footer className="mx-auto w-full max-w-[var(--max)] px-[var(--gutter)] pb-14 pt-4">
            <div
              className="flex flex-col items-start justify-between gap-4 border-t pt-8 font-mono text-xs sm:flex-row sm:items-center"
              style={{ borderColor: "var(--ink-rule)", color: "var(--ink-muted)" }}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: "var(--orange)",
                    boxShadow: "0 0 6px var(--orange)",
                  }}
                />
                <span>Lightweight API Platform · 33+ Providers · All systems operational</span>
              </div>
              <div className="flex flex-wrap items-center gap-5">
                <Link href="/docs" className="hover:underline" style={{ color: "var(--ink)" }}>
                  Documentation
                </Link>
                <Link
                  href="/docs/api-reference"
                  className="hover:underline"
                  style={{ color: "var(--ink)" }}
                >
                  API Reference
                </Link>
                <Link
                  href="/docs/services"
                  className="hover:underline"
                  style={{ color: "var(--ink)" }}
                >
                  Catalog
                </Link>
                <Link href="/pricing" className="hover:underline" style={{ color: "var(--ink)" }}>
                  Pricing
                </Link>
                <Link href="/dashboard" className="hover:underline" style={{ color: "var(--ink)" }}>
                  Dashboard
                </Link>
              </div>
            </div>
          </footer>
        </main>
      </HomeLayout>
    </div>
  );
}
