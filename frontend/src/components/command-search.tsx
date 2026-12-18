"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PLAYGROUND_ENDPOINTS } from "./api-playground";
import { IconArrowRight, IconClose, IconSearch, IconTerminal } from "./icons";

type SearchEntry = {
  id: string;
  group: "Pages" | "Services" | "Endpoints";
  title: string;
  subtitle: string;
  href: string;
  badge?: string;
};

const STATIC_ENTRIES: SearchEntry[] = [
  { id: "p-docs", group: "Pages", title: "Documentation Overview", subtitle: "Platform overview & architecture", href: "/docs/" },
  { id: "p-start", group: "Pages", title: "Getting Started", subtitle: "Authentication, base URL, and first request", href: "/docs/getting-started/" },
  { id: "p-ref", group: "Pages", title: "API Reference & Playground", subtitle: "Interactive studio for all 100+ public routes", href: "/docs/api-reference/" },
  { id: "p-services", group: "Pages", title: "Unified Content Catalog", subtitle: "Browse all Drama, Comic, Novel & Downloader services", href: "/docs/services/" },
  { id: "p-console", group: "Pages", title: "Admin Console", subtitle: "Manage API keys, security policy & audit logs", href: "/dashboard/admin/" },
  { id: "s-dramabox", group: "Services", title: "DramaBox API", subtitle: "39 genres & unlocked 720p MP4 streams", href: "/docs/services/dramabox/", badge: "Drama" },
  { id: "s-melolo", group: "Services", title: "Melolo API", subtitle: "Short dramas (MP4) + Web Novels", href: "/docs/services/melolo", badge: "Drama & Novel" },
  { id: "s-reelshort", group: "Services", title: "ReelShort API", subtitle: "90+ genres & multi-bitrate HLS streams", href: "/docs/services/reelshort/", badge: "Drama" },
  { id: "s-shortmax", group: "Services", title: "ShortMax API", subtitle: "56 genres & 480p/720p/1080p HLS streams", href: "/docs/services/shortmax/", badge: "Drama" },
  { id: "s-goodshort", group: "Services", title: "GoodShort API", subtitle: "1,700+ dramas with HLS streams", href: "/docs/services/goodshort/", badge: "Drama" },
  { id: "s-netshort", group: "Services", title: "NetShort API", subtitle: "Vertical microdramas & MP4 streams", href: "/docs/services/netshort/", badge: "Drama" },
  { id: "s-flickreels", group: "Services", title: "FlickReels API", subtitle: "Trending short dramas with HLS streams", href: "/docs/services/flickreels/", badge: "Drama" },
  { id: "s-mydrama", group: "Services", title: "MyDrama API", subtitle: "Localized short dramas with HLS & VTT subtitles", href: "/docs/services/mydrama/", badge: "Drama" },
  { id: "s-pinedrama", group: "Services", title: "PineDrama API", subtitle: "440+ short dramas with public MP4 previews", href: "/docs/services/pinedrama/", badge: "Drama" },
  { id: "s-streaming", group: "Services", title: "Streaming API", subtitle: "Movies and TV series", href: "/docs/services/streaming/", badge: "Streaming" },
  { id: "s-komiku", group: "Services", title: "Komiku API", subtitle: "Indonesian Manga, Manhwa & Manhua + chapter images", href: "/docs/services/komiku/", badge: "Comics" },
  { id: "s-komikindo", group: "Services", title: "KomikIndo API", subtitle: "40+ latest comics, ratings & chapter images", href: "/docs/services/komikindo/", badge: "Comics" },
  { id: "s-komikcast", group: "Services", title: "Komikcast API", subtitle: "Fast JSON search & CDN chapter images", href: "/docs/services/komikcast/", badge: "Comics" },
  { id: "s-mangaku", group: "Services", title: "Mangaku API", subtitle: "A–Z comic index, 20 genres & chapter images", href: "/docs/services/mangaku/", badge: "Comics" },
  { id: "s-mangatoon", group: "Services", title: "MangaToon API", subtitle: "Multi-language comics & episode images", href: "/docs/services/mangatoon/", badge: "Comics" },
  { id: "s-downloader", group: "Services", title: "Universal Downloader API", subtitle: "19 platforms with auto-detect URL routing", href: "/docs/services/downloader/", badge: "19 Platforms" },
];

export function CommandSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allEntries = useMemo<SearchEntry[]>(() => {
    const endpointEntries: SearchEntry[] = PLAYGROUND_ENDPOINTS.map((ep) => ({
      id: `ep-${ep.id}`,
      group: "Endpoints",
      title: ep.path,
      subtitle: `${ep.service} · ${ep.hint}`,
      href: `/docs/api-reference/?endpoint=${encodeURIComponent(ep.id)}#playground`,
      badge: ep.format,
    }));
    return [...STATIC_ENTRIES, ...endpointEntries];
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allEntries.slice(0, 14);
    return allEntries
      .filter((item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        (item.badge?.toLowerCase().includes(q) ?? false)
      )
      .slice(0, 18);
  }, [allEntries, query]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (open) {
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    } else {
      setQuery("");
    }
  }, [open]);

  function navigateTo(entry: SearchEntry) {
    setOpen(false);
    router.push(entry.href);
  }

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, Math.max(0, results.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && results[activeIndex]) {
      e.preventDefault();
      navigateTo(results[activeIndex]);
    }
  }

  return (
    <>
      <button
        type="button"
        className="cmd-trigger"
        onClick={() => setOpen(true)}
        aria-label="Search documentation and endpoints"
      >
        <span className="cmd-trigger-left">
          <IconSearch size={14} />
          <span>Search docs…</span>
        </span>
        <kbd>Ctrl K</kbd>
      </button>

      {open && (
        <div className="cmd-backdrop" role="dialog" aria-modal="true" aria-label="Quick search" onClick={() => setOpen(false)}>
          <div className="cmd-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cmd-input-row">
              <IconSearch size={16} />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setActiveIndex(0); }}
                onKeyDown={handleInputKeyDown}
                placeholder="Search services, routes, or docs (e.g. komiku, dramabox, spotify)…"
                aria-label="Search query"
              />
              <button type="button" className="cmd-close" onClick={() => setOpen(false)} aria-label="Close search">
                <IconClose size={15} />
              </button>
            </div>
            <div className="cmd-results">
              {results.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  className={`cmd-item${idx === activeIndex ? " active" : ""}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => navigateTo(item)}
                >
                  <span className="cmd-item-icon">
                    {item.group === "Endpoints" ? <IconTerminal size={14} /> : <IconArrowRight size={14} />}
                  </span>
                  <span className="cmd-item-text">
                    <strong className={item.group === "Endpoints" ? "cmd-mono" : undefined}>{item.title}</strong>
                    <small>{item.subtitle}</small>
                  </span>
                  {item.badge && <span className="cmd-item-badge">{item.badge}</span>}
                </button>
              ))}
              {results.length === 0 && (
                <div className="cmd-empty">No results for &ldquo;{query}&rdquo;.</div>
              )}
            </div>
            <div className="cmd-footer">
              <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
              <span><kbd>Enter</kbd> open</span>
              <span><kbd>Esc</kbd> close</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
