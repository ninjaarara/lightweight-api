import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "MyDrama API",
  description: "MyDrama API documentation for series catalog, genres, localized Indonesian/English metadata, HLS episode streams and multi-language VTT subtitles.",
};

function Code({ children }: { children: string }) {
  return <pre className="code-block">{children}</pre>;
}

export default function MyDramaDocsPage() {
  return (
    <main className="docs-page">
      <div className="container docs-shell">
        <aside className="docs-sidebar" aria-label="Documentation navigation">
          <small>DOCUMENTATION</small><a href="/docs/">Overview</a><a href="/docs/getting-started/">Getting started</a>
          <small>API SERVICES</small><a href="/docs/services/">All services</a><a href="/docs/services/melolo/">Melolo API</a><a className="active" href="/docs/services/mydrama/">MyDrama API</a><a href="/docs/services/pinedrama/">PineDrama API</a>
          <small>MYDRAMA API V1</small><a href="#authentication">Authentication</a><a href="#catalog">Catalog &amp; genres</a><a href="#series">Series &amp; subtitles</a>
          <small>REFERENCE</small><a href="/docs/api-reference/">API reference</a>
        </aside>
        <article className="docs-content">
          <div className="eyebrow">SERVICES / CONTENT / API V1</div>
          <div className="docs-title-row"><h1>MyDrama API.</h1><span className="service-status"><i />Integrated</span></div>
          <p className="docs-lead">A content integration for discovering MyDrama series and genres, retrieving localized Indonesian/English metadata, and inspecting HLS (.m3u8) episodes with multi-language (.vtt) subtitles.</p>
          <div className="docs-service-summary">
            <div><small>BASE URL</small><strong>https://api.suraweb.tech</strong></div>
            <div><small>API PREFIX</small><strong>/api/v1/mydrama</strong></div>
            <div><small>FORMAT</small><strong>JSON + HLS / VTT</strong></div>
          </div>
          <div className="docs-callout docs-callout-warning"><strong>Unofficial integration</strong><span>This service reads publicly available MyDrama sitemaps and web pages. Upstream structure and availability may change without notice.</span></div>
          <h2 id="authentication">Authentication</h2>
          <p>MyDrama follows the same configurable API key policy managed in Admin → API Security. When enabled, send a Bearer token in the Authorization header.</p>
          <Code>{`Authorization: Bearer YOUR_API_TOKEN
Accept: application/json`}</Code>
          <h2 id="catalog">Catalog and genres</h2>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/mydrama/catalog</code></div>
            <p>Discover MyDrama series slugs from <code>sitemap-series.xml</code> (cached for 10 minutes). Supports optional <code>q</code> substring filtering, <code>offset</code>, and <code>limit</code> (1–100).</p>
            <Code>{`curl -G "https://api.suraweb.tech/api/v1/mydrama/catalog" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "q=rescue" \\
  --data-urlencode "limit=20"`}</Code>
          </div>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/mydrama/genres</code></div>
            <p>Retrieve all available MyDrama genre slugs from <code>sitemap-genres.xml</code>.</p>
            <Code>{`curl -i \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  https://api.suraweb.tech/api/v1/mydrama/genres`}</Code>
          </div>
          <h2 id="series">Series metadata, HLS episodes &amp; VTT subtitles</h2>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/mydrama/series/{'{slug}'}</code></div>
            <p>Retrieve localized series metadata (title, description, cover, episode count) along with sorted episodes containing HLS <code>.m3u8</code> URLs and multi-language <code>.vtt</code> subtitle tracks (including Indonesian <code>id</code> and English <code>en</code>). Optional <code>language</code> defaults to <code>id</code>.</p>
            <Code>{`curl -G "https://api.suraweb.tech/api/v1/mydrama/series/rescue-mission-678bf851-9358-4d45-8e8d-39754bc2995b" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "language=id"`}</Code>
          </div>
          <div className="docs-next-link"><span><small>TRY IT LIVE</small><strong>Open API Playground</strong><span>Test MyDrama endpoints directly from the documentation.</span></span><a href="/docs/api-reference/#playground">Open playground →</a></div>
        </article>
      </div>
    </main>
  );
}
