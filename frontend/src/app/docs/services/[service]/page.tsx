import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocsSidebar } from "../../../../components/docs-sidebar";

type EndpointDoc = {
  method: "GET";
  path: string;
  description: string;
  curl: string;
};

type ServiceDoc = {
  slug: string;
  name: string;
  source: string;
  prefix: string;
  format: string;
  lead: string;
  endpoints: EndpointDoc[];
};

const base = "https://api.suraweb.tech";

const services: Record<string, ServiceDoc> = {
  dramabox: {
    slug: "dramabox",
    name: "DramaBox API",
    source: "dramaboxapp.com",
    prefix: "/api/v1/dramabox",
    format: "JSON + 720p MP4",
    lead: "Discover featured and trending DramaBox short dramas, browse 39 localized genres and 1,900+ titles, search by title, and stream unlocked 720p MP4 episodes.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/dramabox/home",
        description: "Retrieve featured dramas and curated sections (alias: /foryou). Supports ?language=id|en|es|pt|ja|ko|th|fr|de|zh.",
        curl: `curl -G "${base}/api/v1/dramabox/home" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/dramabox/dubindo",
        description: "Retrieve Indonesian dubbed (Sulih Suara) dramas from DramaBox.",
        curl: `curl -G "${base}/api/v1/dramabox/dubindo" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/dramabox/genres",
        description: "Retrieve all 39 localized DramaBox genre categories with catalog links.",
        curl: `curl -G "${base}/api/v1/dramabox/genres" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/dramabox/catalog",
        description: "Browse paginated DramaBox dramas (alias: /latest) using optional genre_id and page.",
        curl: `curl -G "${base}/api/v1/dramabox/catalog" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id" \\\n  --data-urlencode "genre_id=0" \\\n  --data-urlencode "page=1"`,
      },
      {
        method: "GET",
        path: "/api/v1/dramabox/search",
        description: "Search DramaBox dramas by title using q (or query), language, and page.",
        curl: `curl -G "${base}/api/v1/dramabox/search" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "q=Cinta" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/dramabox/series/{book_id}",
        description: "Retrieve drama metadata, recommendations, and all episodes with unlocked 720p MP4 links (alias: /detail?bookId=...).",
        curl: `curl -G "${base}/api/v1/dramabox/series/41000119953" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/dramabox/series/{book_id}/episodes/{episode}/stream",
        description: "Retrieve direct 720p MP4 video_url for an unlocked episode (alias: /get-episode?bookId=...&episode=1).",
        curl: `curl -G "${base}/api/v1/dramabox/series/41000119953/episodes/1/stream" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
    ],
  },
  reelshort: {
    slug: "reelshort",
    name: "ReelShort API",
    source: "reelshort.com",
    prefix: "/api/v1/reelshort",
    format: "JSON + HLS (.m3u8)",
    lead: "Explore ReelShort banners, curated shelves, 90+ localized tags/genres, paginated search, full episode lists, and direct HLS (.m3u8) streams with multi-bitrate qualities.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/reelshort/home",
        description: "Retrieve banners and curated drama shelves (alias: /foryou). Supports ?language=id|en|es|pt|ja|ko|th|fr|de|zh.",
        curl: `curl -G "${base}/api/v1/reelshort/home" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/reelshort/genres",
        description: "Retrieve localized ReelShort drama genres/tags with search endpoints.",
        curl: `curl -G "${base}/api/v1/reelshort/genres" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/reelshort/search",
        description: "Search ReelShort dramas by Indonesian or English title using q (or query) and page.",
        curl: `curl -G "${base}/api/v1/reelshort/search" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "q=Cinta" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/reelshort/series/{book_id}",
        description: "Retrieve full series metadata, free episode count, recommendations, and all episodes (alias: /detail?bookId=...).",
        curl: `curl -G "${base}/api/v1/reelshort/series/6999c2e16563bbaa210e4fad" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/reelshort/series/{book_id}/episodes/{episode}/stream",
        description: "Retrieve direct HLS (.m3u8) stream URL and MultiBit qualities for a free episode (alias: /get-episode?bookId=...&episode=1).",
        curl: `curl -G "${base}/api/v1/reelshort/series/6999c2e16563bbaa210e4fad/episodes/1/stream" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
    ],
  },
  shortmax: {
    slug: "shortmax",
    name: "ShortMax API",
    source: "shorttv.live",
    prefix: "/api/v1/shortmax",
    format: "JSON + 480p/720p/1080p HLS",
    lead: "Browse 100+ trending ShortMax dramas, 56 localized genres, paginated genre catalogs, title search, and direct 480p/720p/1080p HLS (.m3u8) episode streams.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/shortmax/home",
        description: "Retrieve trending dramas from shorttv.live (alias: /foryou). Supports ?language=id|en|es|pt|ja|ko|th|fr|de|ar|zh.",
        curl: `curl -G "${base}/api/v1/shortmax/home" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/shortmax/genres",
        description: "Retrieve all localized ShortMax drama genres.",
        curl: `curl -G "${base}/api/v1/shortmax/genres" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/shortmax/catalog",
        description: "Browse paginated ShortMax dramas (alias: /latest) with optional genre slug and page.",
        curl: `curl -G "${base}/api/v1/shortmax/catalog" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id" \\\n  --data-urlencode "page=1"`,
      },
      {
        method: "GET",
        path: "/api/v1/shortmax/search",
        description: "Search ShortMax dramas by title using q (or query).",
        curl: `curl -G "${base}/api/v1/shortmax/search" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "q=Cinta" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/shortmax/series/{slug}",
        description: "Retrieve drama metadata, genre, recommendations, and episodes with unlocked HLS streams (alias: /detail?slug=...).",
        curl: `curl -G "${base}/api/v1/shortmax/series/airmata-terakhir-34525" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/shortmax/series/{slug}/episodes/{episode}/stream",
        description: "Retrieve direct 480p, 720p, and 1080p HLS (.m3u8) URLs for a free episode (alias: /get-episode?slug=...&episode=1).",
        curl: `curl -G "${base}/api/v1/shortmax/series/airmata-terakhir-34525/episodes/1/stream" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
    ],
  },
  goodshort: {
    slug: "goodshort",
    name: "GoodShort API",
    source: "goodshort.com",
    prefix: "/api/v1/goodshort",
    format: "JSON + HLS (.m3u8)",
    lead: "Access GoodShort banners, curated trending sections, 1,700+ catalog dramas, fast search, episode metadata, and direct HLS (.m3u8) streams.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/goodshort/home",
        description: "Retrieve banners and curated drama sections (alias: /foryou).",
        curl: `curl -G "${base}/api/v1/goodshort/home" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/goodshort/genres",
        description: "Retrieve localized GoodShort drama categories.",
        curl: `curl -G "${base}/api/v1/goodshort/genres" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/goodshort/catalog",
        description: "Browse 1,700+ paginated GoodShort dramas (alias: /latest) by genre and page.",
        curl: `curl -G "${base}/api/v1/goodshort/catalog" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id" \\\n  --data-urlencode "page=1"`,
      },
      {
        method: "GET",
        path: "/api/v1/goodshort/search",
        description: "Search GoodShort dramas via GoodShort's search API using q (or query) and page.",
        curl: `curl -G "${base}/api/v1/goodshort/search" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "q=Cinta" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/goodshort/series/{slug}",
        description: "Retrieve drama metadata, recommendations, and all episodes with public HLS links (alias: /detail?slug=...).",
        curl: `curl -G "${base}/api/v1/goodshort/series/aku-bukan-putri-cadangan-31001960915" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/goodshort/series/{slug}/episodes/{episode}/stream",
        description: "Retrieve direct HLS (.m3u8) stream URL for a free episode (alias: /get-episode?slug=...&episode=1).",
        curl: `curl -G "${base}/api/v1/goodshort/series/aku-bukan-putri-cadangan-31001960915/episodes/1/stream" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
    ],
  },
  netshort: {
    slug: "netshort",
    name: "NetShort API",
    source: "netshort.com",
    prefix: "/api/v1/netshort",
    format: "JSON + MP4",
    lead: "Discover trending vertical microdramas on NetShort, browse 33 localized plot genres, search by title, inspect episode lists, and stream episode 1 MP4 directly.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/netshort/home",
        description: "Retrieve trending vertical microdramas from netshort.com (alias: /foryou).",
        curl: `curl -G "${base}/api/v1/netshort/home" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/netshort/genres",
        description: "Retrieve localized NetShort plot genres.",
        curl: `curl -G "${base}/api/v1/netshort/genres" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/netshort/catalog",
        description: "Browse NetShort dramas by optional genre slug.",
        curl: `curl -G "${base}/api/v1/netshort/catalog" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/netshort/search",
        description: "Search NetShort dramas by title using q (or query).",
        curl: `curl -G "${base}/api/v1/netshort/search" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "q=Cinta" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/netshort/series/{slug}",
        description: "Retrieve drama metadata, likes/followers, recommendations, and episode list (alias: /detail?slug=...).",
        curl: `curl -G "${base}/api/v1/netshort/series/batal-nikah-bongkar-sahabat-2126583679798124545" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/netshort/series/{slug}/episodes/{episode}/stream",
        description: "Retrieve direct MP4 video_url for NetShort episode 1 (alias: /get-episode?slug=...&episode=1).",
        curl: `curl -G "${base}/api/v1/netshort/series/batal-nikah-bongkar-sahabat-2126583679798124545/episodes/1/stream" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
    ],
  },
  flickreels: {
    slug: "flickreels",
    name: "FlickReels API",
    source: "flickreels.net",
    prefix: "/api/v1/flickreels",
    format: "JSON + HLS (.m3u8)",
    lead: "Browse trending FlickReels short dramas, localized categories, paginated genre catalogs, title search, episode lists, and direct HLS (.m3u8) video streams.",
    endpoints: [
      {
        method: "GET",
        path: "/api/v1/flickreels/home",
        description: "Retrieve trending dramas from flickreels.net (alias: /foryou).",
        curl: `curl -G "${base}/api/v1/flickreels/home" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/flickreels/genres",
        description: "Retrieve localized FlickReels genre paths.",
        curl: `curl -G "${base}/api/v1/flickreels/genres" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/flickreels/catalog",
        description: "Browse FlickReels dramas (alias: /latest) by optional genre path (e.g. romantis/1504) and page.",
        curl: `curl -G "${base}/api/v1/flickreels/catalog" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id" \\\n  --data-urlencode "page=1"`,
      },
      {
        method: "GET",
        path: "/api/v1/flickreels/search",
        description: "Search FlickReels dramas by title or slug using q (or query).",
        curl: `curl -G "${base}/api/v1/flickreels/search" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "q=Cinta" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/flickreels/series/{slug}",
        description: "Retrieve drama metadata, recommendations, and all episodes (alias: /detail?slug=...).",
        curl: `curl -G "${base}/api/v1/flickreels/series/godaan-di-malam-hari-4009" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
      {
        method: "GET",
        path: "/api/v1/flickreels/series/{slug}/episodes/{episode}/stream",
        description: "Retrieve direct HLS (.m3u8) stream URL for a free episode (alias: /get-episode?slug=...&episode=1).",
        curl: `curl -G "${base}/api/v1/flickreels/series/godaan-di-malam-hari-4009/episodes/1/stream" \\\n  -H "Authorization: Bearer YOUR_API_TOKEN" \\\n  --data-urlencode "language=id"`,
      },
    ],
  },
};

export function generateStaticParams() {
  return Object.keys(services).map((service) => ({ service }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ service: string }>;
}): Promise<Metadata> {
  const { service } = await params;
  const doc = services[service];
  if (!doc) return { title: "Service not found" };
  return {
    title: doc.name,
    description: doc.lead,
  };
}

export default async function ServiceDocPage({
  params,
}: {
  params: Promise<{ service: string }>;
}) {
  const { service } = await params;
  const doc = services[service];
  if (!doc) notFound();

  return (
    <main className="docs-page">
      <div className="container docs-shell">
        <DocsSidebar />
        <article className="docs-content">
          <div className="eyebrow">SERVICES / CONTENT / API V1</div>
          <div className="docs-title-row">
            <h1>{doc.name}.</h1>
            <span className="service-status"><i />Integrated</span>
          </div>
          <p className="docs-lead">{doc.lead}</p>
          <div className="docs-service-summary">
            <div><small>UPSTREAM</small><strong>{doc.source}</strong></div>
            <div><small>API PREFIX</small><strong>{doc.prefix}</strong></div>
            <div><small>FORMAT</small><strong>{doc.format}</strong></div>
          </div>
          <div className="docs-callout docs-callout-warning">
            <strong>Public web integration</strong>
            <span>This service integrates with public web endpoints on {doc.source}. It exposes only publicly available catalog metadata and unlocked/free episode streams and does not bypass paywalls, login gates, or DRM.</span>
          </div>
          <h2>Endpoints</h2>
          {doc.endpoints.map((ep) => (
            <div className="docs-endpoint-card" key={ep.path}>
              <div className="docs-endpoint-heading">
                <span className="method-chip method-get">{ep.method}</span>
                <code>{ep.path}</code>
              </div>
              <p>{ep.description}</p>
              <pre className="code-block">{ep.curl}</pre>
            </div>
          ))}
          <div className="docs-next-link">
            <span>
              <small>INTERACTIVE EXPLORER</small>
              <strong>Try {doc.name} in API Playground</strong>
              <span>Send live requests and test video playback directly in your browser.</span>
            </span>
            <a href="/docs/api-reference/#playground">Open playground →</a>
          </div>
        </article>
      </div>
    </main>
  );
}
