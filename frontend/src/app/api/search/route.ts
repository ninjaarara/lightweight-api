import { NextRequest, NextResponse } from "next/server";
import { DOWNLOADER_PLATFORMS } from "../../../lib/downloader-docs";

const SEARCH_DOCS = [
  { id: "overview", url: "/docs", content: "Documentation Overview — Lightweight API platform architecture and services" },
  { id: "getting-started", url: "/docs/getting-started", content: "Getting Started — Base URL, Bearer authentication, and first request" },
  { id: "services", url: "/docs/services", content: "Unified Content Catalog — All Drama, Comic, Novel, and Downloader services" },
  { id: "api-reference", url: "/docs/api-reference", content: "API Reference — Searchable directory of all public /api/v1/* endpoints" },
  { id: "playground", url: "/docs/playground", content: "API Playground — Interactive Studio with live MP4/HLS player, comic gallery, and cURL" },
  { id: "dramabox", url: "/docs/services/dramabox", content: "DramaBox API — 39 genres, Dub Indo, 720p MP4 streams" },
  { id: "melolo", url: "/docs/services/melolo", content: "Melolo API — Trending dramas, MP4 proxy, and Indonesian & English web novels" },
  { id: "reelshort", url: "/docs/services/reelshort", content: "ReelShort API — 90+ genres, shelves, and multi-bitrate HLS streams" },
  { id: "shortmax", url: "/docs/services/shortmax", content: "ShortMax API — 56 genres and 480p/720p/1080p HLS streams" },
  { id: "goodshort", url: "/docs/services/goodshort", content: "GoodShort API — 1,700+ short dramas and HLS streams" },
  { id: "netshort", url: "/docs/services/netshort", content: "NetShort API — Vertical microdramas, 33 genres, and MP4 streams" },
  { id: "flickreels", url: "/docs/services/flickreels", content: "FlickReels API — Trending short dramas and HLS streams" },
  { id: "mydrama", url: "/docs/services/mydrama", content: "MyDrama API — Populer, Eksklusif, HLS and 22-language VTT subtitles" },
  { id: "pinedrama", url: "/docs/services/pinedrama", content: "PineDrama API — 440+ short dramas and MP4 previews" },
  { id: "streaming", url: "/docs/services/streaming", content: "Streaming API — movie and TV search, metadata, seasons and playback" },
  { id: "komiku", url: "/docs/services/komiku", content: "Komiku API — Indonesian Manga, Manhwa, Manhua, 30 genres, and chapter images" },
  { id: "komikindo", url: "/docs/services/komikindo", content: "KomikIndo API — 40 latest comics, ratings, 28 genres, and chapter images" },
  { id: "komikcast", url: "/docs/services/komikcast", content: "Komikcast API — Fast JSON search and chapter images" },
  { id: "mangaku", url: "/docs/services/mangaku", content: "Mangaku API — A-Z comic index, 20 genres, and chapter page images" },
  { id: "mangatoon", url: "/docs/services/mangatoon", content: "MangaToon API — Multi-language comics and episode images" },
  { id: "downloader", url: "/docs/services/downloader", content: "Universal Downloader API — Auto-detect & 19 platforms" },
  ...DOWNLOADER_PLATFORMS.map((p) => ({
    id: `dl-${p.slug}`,
    url: `/docs/services/downloader/${p.slug}`,
    content: `${p.name} — ${p.endpoint} (${p.format})`,
  })),
  { id: "security", url: "/docs/security", content: "Security & Authentication — Bearer API keys, HTTPS transport, and key hygiene" },
  { id: "architecture", url: "/docs/architecture", content: "Platform Architecture — High-level request flow, Range streaming, and API design" },
];

export async function GET(request: NextRequest) {
  const query = (request.nextUrl.searchParams.get("query") ?? "").trim().toLowerCase();
  const filtered = query
    ? SEARCH_DOCS.filter(
        (item) =>
          item.content.toLowerCase().includes(query) ||
          item.url.toLowerCase().includes(query) ||
          item.id.toLowerCase().includes(query)
      )
    : SEARCH_DOCS.slice(0, 12);

  return NextResponse.json(
    filtered.map((item) => ({
      id: item.id,
      type: "page",
      content: item.content,
      url: item.url,
    }))
  );
}
