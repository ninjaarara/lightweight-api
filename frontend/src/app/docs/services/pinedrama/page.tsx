import type { Metadata } from "next";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Cards, Card } from "fumadocs-ui/components/card";
import { CodeBlock } from "../../../../components/code-block";

export const metadata: Metadata = {
  title: "PineDrama API",
  description: "PineDrama API documentation for popular & latest feeds, catalog search, series metadata, and MP4 streams.",
};

const toc = [
  { title: "Feeds, Catalog & Search", url: "#feeds", depth: 2 },
  { title: "Series & Episode Streams", url: "#series", depth: 2 },
  { title: "Example Response", url: "#example-response", depth: 2 },
];

export default function PineDramaDocsPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>PineDrama API</DocsTitle>
      <DocsDescription>
        Browse Most Popular and New Release PineDrama feeds, search 440+ titles, inspect episode lists, and play direct MP4 streams.
      </DocsDescription>
      <DocsBody>
        <div className="docs-service-summary">
          <div><small>CATEGORY</small><strong>Short Drama</strong></div>
          <div><small>API PREFIX</small><strong>/api/v1/pinedrama</strong></div>
          <div><small>FORMAT</small><strong>JSON + MP4</strong></div>
        </div>

        <h2 id="feeds">Feeds, Catalog &amp; Search</h2>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/pinedrama/populer</code></div>
          <p>Retrieve Most Popular short dramas with poster and <code>series_endpoint</code> (alias: <code>/trending</code>, <code>/foryou</code>).</p>
          <CodeBlock title="cURL">{`curl -G "https://api.suraweb.tech/api/v1/pinedrama/populer" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "limit=20"`}</CodeBlock>
        </div>

        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/pinedrama/latest</code></div>
          <p>Retrieve newest short drama releases.</p>
        </div>

        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/pinedrama/search</code></div>
          <p>Search 440+ titles by keyword (<code>q</code> required, optional <code>offset</code>, <code>limit</code>).</p>
          <CodeBlock title="cURL">{`curl -G "https://api.suraweb.tech/api/v1/pinedrama/search" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "q=billionaire" \\
  --data-urlencode "limit=10"`}</CodeBlock>
        </div>

        <h2 id="series">Series &amp; Episode Streams</h2>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/pinedrama/series/&#123;slug&#125;</code></div>
          <p>Retrieve drama title, synopsis, poster, total episode count, and episode list with direct <code>video_url</code>.</p>
        </div>

        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/pinedrama/series/&#123;slug&#125;/episodes/&#123;episode&#125;/stream</code></div>
          <p>Returns the direct MP4 <code>video_url</code> for a playable episode.</p>
        </div>

        <h2 id="example-response">Example Response</h2>
        <CodeBlock title="JSON · 200 OK" lang="json">{`{
  "service": "pinedrama",
  "title": "The Billionaire's Bride",
  "episode_count": 75,
  "video_url": "https://cdn.suraweb.tech/pinedrama/ep1.mp4"
}`}</CodeBlock>

        <Cards>
          <Card title="Open API Playground" description="Test PineDrama search and MP4 playback live." href="/docs/playground" />
          <Card title="API Reference" description="Browse all public /api/v1/* endpoints." href="/docs/api-reference" />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
