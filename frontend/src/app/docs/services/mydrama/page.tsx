import type { Metadata } from "next";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Cards, Card } from "fumadocs-ui/components/card";
import { CodeBlock } from "../../../../components/code-block";

export const metadata: Metadata = {
  title: "MyDrama API",
  description: "MyDrama API documentation for series catalog, genres, localized metadata, HLS streams, and VTT subtitles.",
};

const toc = [
  { title: "Catalog & Genres", url: "#catalog", depth: 2 },
  { title: "Series & HLS Episodes", url: "#series", depth: 2 },
  { title: "Example Response", url: "#example-response", depth: 2 },
];

export default function MyDramaDocsPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>MyDrama API</DocsTitle>
      <DocsDescription>
        Discover MyDrama series and genres, retrieve localized Indonesian/English metadata, and play HLS (.m3u8) episodes with multi-language (.vtt) subtitles.
      </DocsDescription>
      <DocsBody>
        <div className="docs-service-summary">
          <div><small>CATEGORY</small><strong>Short Drama</strong></div>
          <div><small>API PREFIX</small><strong>/api/v1/mydrama</strong></div>
          <div><small>FORMAT</small><strong>JSON + HLS / VTT</strong></div>
        </div>

        <h2 id="catalog">Catalog &amp; Genres</h2>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/mydrama/catalog</code></div>
          <p>Browse and filter MyDrama series with optional <code>q</code>, <code>offset</code>, and <code>limit</code> (1–100).</p>
          <CodeBlock title="cURL">{`curl -G "https://api.suraweb.tech/api/v1/mydrama/catalog" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "q=rescue" \\
  --data-urlencode "limit=20"`}</CodeBlock>
        </div>

        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/mydrama/genres</code></div>
          <p>Retrieve all available MyDrama genre slugs.</p>
          <CodeBlock title="cURL">{`curl -sS "https://api.suraweb.tech/api/v1/mydrama/genres" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</CodeBlock>
        </div>

        <h2 id="series">Series &amp; HLS Episodes</h2>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/mydrama/series/&#123;slug&#125;</code></div>
          <p>Retrieve localized series metadata along with sorted episodes containing HLS <code>.m3u8</code> streams and multi-language <code>.vtt</code> subtitles (<code>language=id|en</code>).</p>
          <CodeBlock title="cURL">{`curl -G "https://api.suraweb.tech/api/v1/mydrama/series/rescue-mission-678bf851-9358-4d45-8e8d-39754bc2995b" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "language=id"`}</CodeBlock>
        </div>

        <h2 id="example-response">Example Response</h2>
        <CodeBlock title="JSON · 200 OK" lang="json">{`{
  "service": "mydrama",
  "title": "Rescue Mission",
  "episode_count": 60,
  "episodes": [
    { "index": 1, "hls_url": "https://cdn.suraweb.tech/mydrama/ep1.m3u8", "subtitles": ["id", "en"] }
  ]
}`}</CodeBlock>

        <Cards>
          <Card title="Open API Playground" description="Test MyDrama HLS playback and VTT subtitles live." href="/docs/playground" />
          <Card title="API Reference" description="Browse all public /api/v1/* endpoints." href="/docs/api-reference" />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
