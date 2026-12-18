"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { IconArrowUpRight, IconSearch } from "./icons";
import { DOWNLOADER_PLATFORMS } from "../lib/downloader-docs";

export type CatalogCategory = "All" | "Streaming" | "Drama" | "Comics" | "Novels" | "Downloader";

type ServiceCardItem = {
  mark: string;
  name: string;
  prefix: string;
  category: Exclude<CatalogCategory, "All">;
  badgeLabel: string;
  description: string;
  formats: string[];
  href: string;
  wide?: boolean;
};

const CORE_SERVICES: ServiceCardItem[] = [
  { mark: "ST", name: "Streaming", prefix: "/api/v1/streaming", category: "Streaming", badgeLabel: "Movies & TV", description: "Search movies and TV series, browse seasons and retrieve streams.", formats: ["JSON", "HLS"], href: "/docs/services/streaming" },
  {
    mark: "DB",
    name: "DramaBox",
    prefix: "/api/v1/dramabox",
    category: "Drama",
    badgeLabel: "Drama",
    description: "Trending short-form vertical dramas, Dub Indo, 39 genres, episode lists, and direct 720p MP4 streams.",
    formats: ["720p MP4", "39 Genres"],
    href: "/docs/services/dramabox",
  },
  {
    mark: "ML",
    name: "Melolo",
    prefix: "/api/v1/melolo",
    category: "Drama",
    badgeLabel: "Drama & Novel",
    description: "For You, Trending & Latest dramas with MP4 proxy streams, plus full Indonesian & English web novels.",
    formats: ["MP4 Proxy", "Web Novels"],
    href: "/docs/services/melolo",
  },
  {
    mark: "RS",
    name: "ReelShort",
    prefix: "/api/v1/reelshort",
    category: "Drama",
    badgeLabel: "Drama",
    description: "Curated drama shelves, 90+ localized genre tags, fast search, and multi-bitrate HLS (.m3u8) streams.",
    formats: ["HLS .m3u8", "90+ Genres"],
    href: "/docs/services/reelshort",
  },
  {
    mark: "SM",
    name: "ShortMax",
    prefix: "/api/v1/shortmax",
    category: "Drama",
    badgeLabel: "Drama",
    description: "100+ trending dramas, 56 localized genres, and adaptive 480p / 720p / 1080p HLS streams.",
    formats: ["1080p HLS", "56 Genres"],
    href: "/docs/services/shortmax",
  },
  {
    mark: "GS",
    name: "GoodShort",
    prefix: "/api/v1/goodshort",
    category: "Drama",
    badgeLabel: "Drama",
    description: "1,700+ short dramas, curated sections, fast search, and direct HLS (.m3u8) episode streams.",
    formats: ["HLS .m3u8", "1,700+ Titles"],
    href: "/docs/services/goodshort",
  },
  {
    mark: "NS",
    name: "NetShort",
    prefix: "/api/v1/netshort",
    category: "Drama",
    badgeLabel: "Drama",
    description: "Trending vertical microdramas, 33 plot genres, catalog browsing, and direct MP4 episode previews.",
    formats: ["MP4", "33 Genres"],
    href: "/docs/services/netshort",
  },
  {
    mark: "FR",
    name: "FlickReels",
    prefix: "/api/v1/flickreels",
    category: "Drama",
    badgeLabel: "Drama",
    description: "Trending short dramas, localized genre paths, episode lists, and direct HLS (.m3u8) streams.",
    formats: ["HLS .m3u8", "JSON"],
    href: "/docs/services/flickreels",
  },
  {
    mark: "MD",
    name: "MyDrama",
    prefix: "/api/v1/mydrama",
    category: "Drama",
    badgeLabel: "Drama",
    description: "Populer, Eksklusif, Rank & Latest series with HLS (.m3u8) playback and 22-language VTT subtitles.",
    formats: ["HLS .m3u8", "VTT Subs"],
    href: "/docs/services/mydrama",
  },
  {
    mark: "PD",
    name: "PineDrama",
    prefix: "/api/v1/pinedrama",
    category: "Drama",
    badgeLabel: "Drama",
    description: "Most Popular and New Release short dramas across 440+ titles with posters and direct MP4 streams.",
    formats: ["MP4", "440+ Titles"],
    href: "/docs/services/pinedrama",
  },
  {
    mark: "KM",
    name: "Komiku",
    prefix: "/api/v1/komiku",
    category: "Comics",
    badgeLabel: "Comics",
    description: "Indonesian Manga, Manhwa, and Manhua catalog with 30 genres, full chapter lists, and ordered page images.",
    formats: ["Chapter Images", "30 Genres"],
    href: "/docs/services/komiku",
  },
  {
    mark: "KI",
    name: "KomikIndo",
    prefix: "/api/v1/komikindo",
    category: "Comics",
    badgeLabel: "Comics",
    description: "40+ latest updates per page, popular rankings, ratings, 28 genres, and chapter images with prev/next links.",
    formats: ["Chapter Images", "Prev/Next"],
    href: "/docs/services/komikindo",
  },
  {
    mark: "KC",
    name: "Komikcast",
    prefix: "/api/v1/komikcast",
    category: "Comics",
    badgeLabel: "Comics",
    description: "Fast JSON search, structured series metadata, latest & popular feeds, and ordered chapter images.",
    formats: ["JSON Search", "Chapter Images"],
    href: "/docs/services/komikcast",
  },
  {
    mark: "MG",
    name: "Mangaku",
    prefix: "/api/v1/mangaku",
    category: "Comics",
    badgeLabel: "Comics",
    description: "Full A–Z Indonesian comic index, 20 genres, chapter lists, and direct page image galleries.",
    formats: ["A–Z Index", "Chapter Images"],
    href: "/docs/services/mangaku",
  },
  {
    mark: "MT",
    name: "MangaToon",
    prefix: "/api/v1/mangatoon",
    category: "Comics",
    badgeLabel: "Comics",
    description: "Multi-language comics (id, en, es, pt, vi, th, fr, ar) with hot/new feeds, tags, and episode image pages.",
    formats: ["Multi-lang", "Episode Images"],
    href: "/docs/services/mangatoon",
  },
  {
    mark: "NV",
    name: "Web Novels",
    prefix: "/api/v1/melolo/novel",
    category: "Novels",
    badgeLabel: "Novels",
    description: "Clean chapter text, fast chapter directories, and full multi-chapter web novel reading endpoints.",
    formats: ["Rich Text", "Full Chapters"],
    href: "/docs/services/melolo",
  },
  {
    mark: "UM",
    name: "Universal Media Downloader",
    prefix: "/api/v1/downloader",
    category: "Downloader",
    badgeLabel: "19 Platforms",
    description: "Single auto-detect endpoint resolving TikTok (no watermark), Spotify MP3, Twitter/X, Instagram, Facebook, Pinterest, Terabox, and 12 more platforms.",
    formats: ["Auto-detect", "MP4 / MP3", "No Watermark"],
    href: "/docs/services/downloader",
    wide: true,
  },
];

const DOWNLOADER_CARDS: ServiceCardItem[] = DOWNLOADER_PLATFORMS.map((p) => ({
  mark: p.slug.slice(0, 2).toUpperCase(),
  name: p.name,
  prefix: p.endpoint,
  category: "Downloader",
  badgeLabel: p.category,
  description: p.lead,
  formats: [p.format, "JSON"],
  href: `/docs/services/downloader/${p.slug}`,
}));

const TABS: { id: CatalogCategory; label: string }[] = [
  { id: "All", label: "All Services" },
  { id: "Streaming", label: "Streaming (1)" },
  { id: "Drama", label: "Drama (9)" },
  { id: "Comics", label: "Comics (5)" },
  { id: "Novels", label: "Novels" },
  { id: "Downloader", label: "Downloader (19)" },
];

export function ServiceCatalog({ compact = false }: { compact?: boolean }) {
  const [category, setCategory] = useState<CatalogCategory>("All");
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const pool =
      category === "Downloader"
        ? [CORE_SERVICES[CORE_SERVICES.length - 1], ...DOWNLOADER_CARDS]
        : q
          ? [...CORE_SERVICES, ...DOWNLOADER_CARDS]
          : CORE_SERVICES;

    return pool.filter((item) => {
      if (category !== "All" && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.prefix.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.formats.some((f) => f.toLowerCase().includes(q))
      );
    });
  }, [category, search]);

  return (
    <div className="st-catalog">
      <div className="st-catalog-toolbar">
        <div className="st-filter-tabs" role="tablist" aria-label="Filter service category">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={category === t.id}
              className={category === t.id ? "active" : undefined}
              onClick={() => setCategory(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="st-search-box">
          <IconSearch size={14} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter services or formats…"
            aria-label="Filter services"
          />
        </div>
      </div>

      <div className={`st-bento-grid${compact ? " st-bento-compact" : ""}`}>
        {filtered.map((item) => (
          <article
            key={`${item.name}-${item.prefix}`}
            className={`st-bento-card${item.wide && category === "All" && !search && !compact ? " st-bento-wide" : ""}`}
          >
            <div className="st-bento-head">
              <div className="st-bento-title-group">
                <span className={`st-monogram st-mono-${item.category.toLowerCase()}`}>{item.mark}</span>
                <div>
                  <h3>{item.name}</h3>
                  <code>{item.prefix}</code>
                </div>
              </div>
              <span className={`st-cat-pill st-cat-${item.category.toLowerCase()}`}>{item.badgeLabel}</span>
            </div>
            <p className="st-bento-desc">{item.description}</p>
            <div className="st-bento-foot">
              <div className="st-format-chips">
                {item.formats.map((fmt) => (
                  <span key={fmt}>{fmt}</span>
                ))}
              </div>
              <Link className="st-card-link" href={item.href}>
                View Docs <IconArrowUpRight size={13} />
              </Link>
            </div>
          </article>
        ))}
        {filtered.length === 0 && (
          <div className="st-bento-empty">No services match &ldquo;{search}&rdquo;.</div>
        )}
      </div>
    </div>
  );
}
