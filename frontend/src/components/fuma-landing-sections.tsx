"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy } from "lucide-react";

/* ==========================================================================
   1. FEATURES — Tactile Hardware Pad Matrix (Fumadocs "Features" section)
   ========================================================================== */
const FEATURE_PADS = [
  {
    id: "drama",
    code: "01",
    label: "Short Drama",
    meta: "9 platforms",
    route: "GET /api/v1/dramabox/home?language=id",
    latency: "142ms",
    summary:
      "DramaBox, Melolo, ReelShort, ShortMax, GoodShort, NetShort, FlickReels, MyDrama & PineDrama — normalized JSON with episode lists & MP4/HLS streams.",
    href: "/docs/services/dramabox",
    payload: `{
  "service": "dramabox",
  "language": "id",
  "items": [
    { "book_id": "41000119953", "title": "The Billionaire's Contract", "episodes": 84 }
  ]
}`,
  },
  {
    id: "komik",
    code: "02",
    label: "Komik & Manga",
    meta: "5 catalogs",
    route: "GET /api/v1/komiku/chapter/one-piece-chapter-1",
    latency: "98ms",
    summary:
      "Komiku, KomikIndo, Komikcast, Mangaku & MangaToon — full genre indexes, search, chapter lists, and ordered high-res chapter image URLs.",
    href: "/docs/services/komiku",
    payload: `{
  "service": "komiku",
  "title": "One Piece Chapter 1",
  "total_images": 51,
  "images": ["https://cdn.suraweb.tech/komiku/ch-1/01.jpg", "..."]
}`,
  },
  {
    id: "downloader",
    code: "03",
    label: "Downloader",
    meta: "19 targets",
    route: "GET /api/v1/downloader?url=https://open.spotify.com/track/...",
    latency: "210ms",
    summary:
      "Auto-detect URLs across TikTok (no watermark), Spotify MP3, Instagram, Twitter/X, Facebook, Pinterest, Terabox, SoundCloud, and 11 more platforms.",
    href: "/docs/services/downloader",
    payload: `{
  "status": true,
  "platform": "spotify",
  "title": "Mangu — Fourtwnty",
  "download_url": "https://api.suraweb.tech/media/spotify/track.mp3"
}`,
  },
  {
    id: "novels",
    code: "04",
    label: "Web Novels",
    meta: "Full chapters",
    route: "GET /api/v1/melolo/novel/cinta-lima-belas-tahun/chapters",
    latency: "185ms",
    summary:
      "Browse Indonesian & English web novels with complete chapter directories and clean readable chapter text.",
    href: "/docs/services/melolo",
    payload: `{
  "slug": "cinta-lima-belas-tahun",
  "chapter_count": 51,
  "chapters": [{ "index": 1, "title": "Bab 1" }]
}`,
  },
  {
    id: "proxy",
    code: "05",
    label: "Stream Proxy",
    meta: "MP4 / HLS",
    route: "GET /api/v1/melolo/series/{slug}/episodes/{id}/stream",
    latency: "64ms",
    summary:
      "Built-in Rust/Axum streaming proxy handles playback headers automatically and supports HTTP Range requests for instant seeking.",
    href: "/docs/playground",
    payload: `HTTP/1.1 206 Partial Content
Content-Type: video/mp4
Accept-Ranges: bytes
Cache-Control: public, max-age=3600`,
  },
  {
    id: "auth",
    code: "06",
    label: "Auth & Console",
    meta: "Bearer keys",
    route: "Authorization: Bearer <API_KEY>",
    latency: "12ms",
    summary:
      "Managed PostgreSQL API key issuance, instant token rotation, per-route rate limits, and administrator audit logs inside the Console.",
    href: "/dashboard/admin",
    payload: `{
  "key_prefix": "lw_live_9a4f...",
  "status": "active",
  "scopes": ["drama", "komik", "downloader"]
}`,
  },
];

export function FumaFeaturesDeck() {
  const [selected, setSelected] = useState(0);
  const current = FEATURE_PADS[selected];

  return (
    <div className="fuma-machine rounded-[24px] p-4 sm:p-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: 2x3 Tactile Matte Hardware Pads */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:col-span-6 lg:grid-cols-2">
          {FEATURE_PADS.map((pad, idx) => {
            const active = idx === selected;
            return (
              <div key={pad.id} className="fuma-seat rounded-xl p-1.5">
                <button
                  type="button"
                  onClick={() => setSelected(idx)}
                  className="fuma-cap flex h-full w-full flex-col justify-between rounded-lg p-3.5 text-left"
                  style={{
                    outline: active ? "1.5px solid var(--orange)" : "1px solid transparent",
                  }}
                >
                  <div className="flex w-full items-center justify-between">
                    <span
                      className="font-mono text-[10px] tracking-wider"
                      style={{ color: active ? "var(--orange-ink)" : "var(--ink-muted)" }}
                    >
                      {pad.code}
                    </span>
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        backgroundColor: active ? "var(--orange)" : "var(--hole)",
                        boxShadow: active ? "0 0 6px var(--orange)" : "none",
                      }}
                    />
                  </div>
                  <div className="mt-4">
                    <div className="text-sm font-semibold tracking-tight" style={{ color: "var(--ink)" }}>
                      {pad.label}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px]" style={{ color: "var(--ink-muted)" }}>
                      {pad.meta}
                    </div>
                  </div>
                </button>
              </div>
            );
          })}
        </div>

        {/* Right: Recessed OLED Glass Output Screen */}
        <div
          className="flex flex-col justify-between rounded-[16px] p-4 text-[#e8e6e0] sm:p-5 lg:col-span-6"
          style={{
            backgroundColor: "var(--glass)",
            boxShadow: "inset 0 2px 8px rgba(0,0,0,0.8), 0 1px 0 var(--rim)",
          }}
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3 font-mono text-[11px]">
              <span className="truncate text-[#fff383]">{current.route}</span>
              <span className="shrink-0 rounded bg-white/[0.07] px-2 py-0.5 text-[10px] text-white/80">
                200 OK · {current.latency}
              </span>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-white/75 sm:text-[13px]">
              {current.summary}
            </p>

            <pre className="mt-4 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#141413] p-3.5 font-mono text-[11px] leading-relaxed text-[#dedcd4]">
              <code>{current.payload}</code>
            </pre>
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-white/[0.08] pt-3.5">
            <span className="font-mono text-[10px] uppercase tracking-widest text-white/45">
              PAD {current.code} / 06
            </span>
            <Link
              href={current.href}
              className="inline-flex items-center gap-1.5 font-mono text-xs text-[#fff383] hover:underline"
            >
              Inspect docs <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ==========================================================================
   2. GENERATE — Live SDK / Request Cartridge (Fumadocs "Write / Generate")
   ========================================================================== */
const CODE_TABS = [
  {
    id: "curl",
    label: "cURL",
    code: `curl -X GET "http://localhost:8080/api/v1/dramabox/home?language=id" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Accept: application/json"`,
  },
  {
    id: "ts",
    label: "TypeScript",
    code: `const res = await fetch(
  "http://localhost:8080/api/v1/komiku/manga/one-piece",
  { headers: { Authorization: "Bearer YOUR_API_KEY" } }
);
const { title, chapters } = await res.json();`,
  },
  {
    id: "py",
    label: "Python",
    code: `import requests

r = requests.get(
    "http://localhost:8080/api/v1/downloader/spotify",
    params={"url": "https://open.spotify.com/track/4e6TmHCC4PRUj75knNplNP"},
    headers={"Authorization": "Bearer YOUR_API_KEY"},
)
print(r.json()["download_url"])`,
  },
];

export function FumaCodeModule() {
  const [tab, setTab] = useState(0);
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard.writeText(CODE_TABS[tab].code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="fuma-machine rounded-[24px] p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="fuma-seat inline-flex rounded-lg p-1">
          {CODE_TABS.map((t, idx) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(idx)}
              className={`rounded-md px-3 py-1 font-mono text-xs transition-colors ${
                idx === tab ? "fuma-cap font-semibold" : "opacity-60 hover:opacity-100"
              }`}
              style={{ color: idx === tab ? "var(--ink)" : "var(--legend)" }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="fuma-cap inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-[11px]"
          style={{ color: "var(--ink)" }}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>

      <div
        className="rounded-[14px] p-4 text-[#e8e6e0]"
        style={{
          backgroundColor: "var(--glass)",
          boxShadow: "inset 0 2px 8px rgba(0,0,0,0.8), 0 1px 0 var(--rim)",
        }}
      >
        <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-[#e8e6e0]">
          <code>{CODE_TABS[tab].code}</code>
        </pre>
      </div>
    </div>
  );
}

/* ==========================================================================
   3. LAYERS — Stacked Architecture Plates (Fumadocs "Layers")
   ========================================================================== */
const ARCH_LAYERS = [
  {
    index: "01",
    name: "Edge Gateway & Bearer Auth",
    tech: "PostgreSQL · Audit Logs · Rate Policies",
    desc: "Validates Bearer API keys, enforces per-route security rules, and logs every request with millisecond telemetry.",
  },
  {
    index: "02",
    name: "Rust / Axum Unified Engine",
    tech: "Tokio Async · OpenAPI 3.1 · Range Proxy",
    desc: "Normalizes heterogeneous media payloads into predictable /api/v1/* schemas with zero-copy MP4/HLS streaming.",
  },
  {
    index: "03",
    name: "33+ Live Content Providers",
    tech: "9 Drama · 5 Komik · 19 Downloaders · Novels",
    desc: "Connects DramaBox, Melolo, Komiku, KomikIndo, Komikcast, Mangaku, MangaToon, TikTok, Spotify, and more.",
  },
];

export function FumaLayersStack() {
  const [activeLayer, setActiveLayer] = useState(1);

  return (
    <div className="space-y-3">
      {ARCH_LAYERS.map((layer, idx) => {
        const active = idx === activeLayer;
        return (
          <button
            key={layer.index}
            type="button"
            onClick={() => setActiveLayer(idx)}
            className="fuma-machine block w-full rounded-[18px] p-4 text-left transition-transform duration-200 sm:p-5"
            style={{
              transform: active ? "translateX(6px)" : "translateX(0px)",
              outline: active ? "1.5px solid var(--orange)" : "1px solid transparent",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span
                  className="font-mono text-xs font-semibold"
                  style={{ color: active ? "var(--orange-ink)" : "var(--ink-muted)" }}
                >
                  {layer.index}
                </span>
                <span className="text-sm font-semibold tracking-tight sm:text-base" style={{ color: "var(--ink)" }}>
                  {layer.name}
                </span>
              </div>
              <span className="font-mono text-[11px]" style={{ color: "var(--ink-muted)" }}>
                {layer.tech}
              </span>
            </div>
            {active && (
              <p className="mt-2.5 pl-7 text-xs leading-relaxed sm:text-sm" style={{ color: "var(--ink)" }}>
                {layer.desc}
              </p>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ==========================================================================
   4. QUICK COMMAND STRIP (Fumadocs "Start" section)
   ========================================================================== */
export function FumaQuickCommand() {
  const [copied, setCopied] = useState(false);
  const cmd = `curl -s http://localhost:8080/api/v1/dramabox/home?language=id`;

  const handleCopy = () => {
    void navigator.clipboard.writeText(cmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="relative mx-auto inline-flex max-w-full items-center gap-3 px-4 py-3">
      {/* Corner brackets */}
      <span className="pointer-events-none absolute left-0 top-0 h-2.5 w-2.5 border-l border-t border-current opacity-40" />
      <span className="pointer-events-none absolute right-0 top-0 h-2.5 w-2.5 border-r border-t border-current opacity-40" />
      <span className="pointer-events-none absolute bottom-0 left-0 h-2.5 w-2.5 border-b border-l border-current opacity-40" />
      <span className="pointer-events-none absolute bottom-0 right-0 h-2.5 w-2.5 border-b border-r border-current opacity-40" />

      <code className="overflow-x-auto font-mono text-xs sm:text-sm" style={{ color: "var(--ink)" }}>
        {cmd}
      </code>
      <button
        type="button"
        onClick={handleCopy}
        aria-label="Copy curl command"
        className="fuma-cap shrink-0 rounded-md p-1.5"
        style={{ color: "var(--ink)" }}
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
