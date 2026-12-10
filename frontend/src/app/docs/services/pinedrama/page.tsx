import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "PineDrama API",
  description: "PineDrama API documentation for popular & latest feeds, catalog search, series metadata and public MP4 streams.",
};

function Code({ children }: { children: string }) {
  return <pre className="code-block">{children}</pre>;
}

export default function PineDramaDocsPage() {
  return (
    <main className="docs-page">
      <div className="container docs-shell">
        <aside className="docs-sidebar" aria-label="Documentation navigation">
          <small>DOCUMENTATION</small><a href="/docs/">Overview</a><a href="/docs/getting-started/">Getting started</a>
          <small>API SERVICES</small><a href="/docs/services/">All services</a><a href="/docs/services/melolo/">Melolo API</a><a href="/docs/services/mydrama/">MyDrama API</a><a className="active" href="/docs/services/pinedrama/">PineDrama API</a>
          <small>PINEDRAMA API V1</small><a href="#feeds">Feeds & discovery</a><a href="#series">Series & episodes</a><a href="#stream">Episode stream</a>
          <small>REFERENCE</small><a href="/docs/api-reference/">API reference</a>
        </aside>
        <article className="docs-content">
          <div className="eyebrow">SERVICES / CONTENT / API V1</div>
          <div className="docs-title-row"><h1>PineDrama API.</h1><span className="service-status"><i />Integrated</span></div>
          <p className="docs-lead">A content integration for discovering Pine Dramas (pine-dramas.com) short dramas, browsing Most Popular and New Release feeds, searching 440+ titles, and playing public MP4 preview episodes.</p>
          <div className="docs-service-summary">
            <div><small>BASE URL</small><strong>https://api.suraweb.tech</strong></div>
            <div><small>API PREFIX</small><strong>/api/v1/pinedrama</strong></div>
            <div><small>FORMAT</small><strong>JSON + MP4</strong></div>
          </div>
          <div className="docs-callout docs-callout-warning"><strong>Unofficial integration</strong><span>This service reads public sitemap and SSR pages from pine-dramas.com. It only exposes publicly available preview MP4 streams and does not bypass subscriptions, login or paywalls.</span></div>
          <h2 id="feeds">Feeds, catalog & search</h2>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/pinedrama/populer</code></div>
            <p>Retrieve Most Popular short dramas from the Pine Dramas homepage with poster and <code>series_endpoint</code>.</p>
            <Code>{`curl -G "https://api.suraweb.tech/api/v1/pinedrama/populer" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "limit=20"`}</Code>
          </div>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/pinedrama/latest</code></div>
            <p>Retrieve New Release short dramas from the Pine Dramas homepage.</p>
          </div>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/pinedrama/search</code></div>
            <p>Search 440+ Pine Dramas titles and slugs by keyword (<code>q</code> required, <code>offset</code>, <code>limit</code>).</p>
            <Code>{`curl -G "https://api.suraweb.tech/api/v1/pinedrama/search" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "q=billionaire" \\
  --data-urlencode "limit=10"`}</Code>
          </div>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/pinedrama/catalog</code></div>
            <p>Browse all 440+ Pine Dramas entries from the public sitemap with poster URLs and pagination.</p>
          </div>
          <h2 id="series">Series & episodes</h2>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/pinedrama/series/{'{slug}'}</code></div>
            <p>Retrieve drama title, synopsis, poster, total episode count, and episode list with direct <code>video_url</code> for public preview episodes.</p>
            <Code>{`curl -H "Authorization: Bearer YOUR_API_TOKEN" \\
  "https://api.suraweb.tech/api/v1/pinedrama/series/from-cast-off-heiress-to-the-billionaire-s-bride-31001906135"`}</Code>
          </div>
          <h2 id="stream">Episode stream</h2>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/pinedrama/series/{'{slug}'}/episodes/{'{episode}'}/stream</code></div>
            <p>Returns the direct public MP4 <code>video_url</code> for a playable preview episode. Plays directly inside the API Playground.</p>
          </div>
        </article>
      </div>
    </main>
  );
}
