import type { Metadata } from "next";
import { DocsSidebar } from "../../components/docs-sidebar";

export const metadata: Metadata = {
  title: "Documentation",
  description: "Learn how to use Lightweight API services, authenticate requests and integrate all 9 drama and novel APIs.",
};

const sections = [
  { href: "/docs/getting-started/", number: "01", title: "Getting started", description: "Base URL, authentication, request headers and your first API call." },
  { href: "/docs/services/", number: "02", title: "All services (9)", description: "Browse all integrated drama and novel API services available on this platform." },
  { href: "/docs/services/melolo/", number: "03", title: "Melolo API", description: "Dramas (For You, trending, search, MP4 stream) and Novels (Moonpage + GoodNovel)." },
  { href: "/docs/services/mydrama/", number: "04", title: "MyDrama API", description: "Populer, eksklusif, rank, latest, search, HLS (.m3u8) streams and VTT subtitles." },
  { href: "/docs/services/pinedrama/", number: "05", title: "PineDrama API", description: "Most Popular, New Release, 440+ short drama catalog, search and MP4 preview streams." },
  { href: "/docs/services/dramabox/", number: "06", title: "DramaBox API", description: "Featured, Dub Indo, 39 genres, 1,900+ catalog dramas and unlocked 720p MP4 streams." },
  { href: "/docs/services/reelshort/", number: "07", title: "ReelShort API", description: "Banners, curated shelves, 90+ genres, search and MultiBit HLS (.m3u8) streams." },
  { href: "/docs/services/shortmax/", number: "08", title: "ShortMax API", description: "100+ trending dramas, 56 genres, catalog, search and 480p/720p/1080p HLS streams." },
  { href: "/docs/services/goodshort/", number: "09", title: "GoodShort API", description: "Curated sections, 1,700+ catalog dramas, search and direct HLS (.m3u8) streams." },
  { href: "/docs/services/netshort/", number: "10", title: "NetShort API", description: "Trending vertical microdramas, 33 plot genres, catalog, search and MP4 streams." },
  { href: "/docs/services/flickreels/", number: "11", title: "FlickReels API", description: "Trending dramas, genre catalog, search, episode lists and HLS (.m3u8) streams." },
  { href: "/docs/api-reference/", number: "12", title: "API reference", description: "Complete endpoint index, query parameters, headers and HTTP status codes." },
  { href: "/docs/api-reference/#playground", number: "13", title: "API playground", description: "Send live requests, play MP4/HLS streams and inspect JSON responses in your browser." },
];

export default function DocsPage() {
  return (
    <main className="docs-page">
      <div className="container docs-shell">
        <DocsSidebar />
        <article className="docs-content docs-overview">
          <div className="eyebrow">DEVELOPER DOCUMENTATION</div>
          <h1>Build with our APIs.</h1>
          <p className="docs-lead">Everything you need to connect your application to Lightweight API services: how to authenticate, which endpoints are available, and how to handle responses.</p>
          <div className="docs-callout docs-callout-info"><strong>API base URL</strong><code>https://api.suraweb.tech</code><span>Current production API host. All versioned service endpoints use the <code>/api/v1</code> prefix.</span></div>
          <h2>Start here</h2>
          <div className="docs-guide-grid">
            {sections.map((item) => (
              <a className="docs-guide-card" href={item.href} key={item.href}>
                <span>{item.number}</span><div><strong>{item.title}</strong><p>{item.description}</p></div><b>→</b>
              </a>
            ))}
          </div>
          <h2>Available services</h2>
          <a className="docs-service-feature" href="/docs/services/melolo/">
            <span className="docs-service-mark">M</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>Melolo API</strong><span>Search, discover and retrieve drama content metadata with an HTTP video streaming endpoint.</span></span>
            <span className="service-status"><i />Integrated</span>
          </a>
          <h2>Before you integrate</h2>
          <ul>
            <li>When API-key enforcement is enabled, send a managed key in the <code>Authorization: Bearer</code> header.</li>
            <li>Use the versioned <code>/api/v1</code> routes for service integrations.</li>
            <li>Handle non-2xx HTTP status codes and upstream service errors.</li>
            <li>Do not expose server-side credentials in public frontend code or mobile application bundles.</li>
          </ul>
          <div className="docs-callout docs-callout-info"><strong>Public API access</strong><span>Managed consumer API keys are issued and managed in Admin → API Security. The administrator can enable or disable the credential requirement and create, disable, rotate or revoke keys. The legacy server-side bootstrap token remains accepted during migration and must never be distributed to clients.</span></div>
        </article>
      </div>
    </main>
  );
}
