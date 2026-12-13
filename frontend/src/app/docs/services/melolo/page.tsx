import type { Metadata } from "next";
import Link from "next/link";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards, Card } from "fumadocs-ui/components/card";
import { CodeBlock } from "../../../../components/code-block";

export const metadata: Metadata = {
  title: "Melolo API",
  description: "Melolo API documentation for drama discovery, search, series metadata, MP4 streaming, and web novels.",
};

const toc = [
  { title: "Authentication", url: "#authentication", depth: 2 },
  { title: "Drama Catalog & Search", url: "#catalog", depth: 2 },
  { title: "Series & Streaming", url: "#series", depth: 2 },
  { title: "Web Novels", url: "#novels", depth: 2 },
  { title: "Example Response", url: "#example-response", depth: 2 },
];

export default function MeloloDocsPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>Melolo API</DocsTitle>
      <DocsDescription>
        Discover Melolo short dramas, browse genres and rankings, stream MP4 episodes via range-enabled proxy, and read full web novel chapters.
      </DocsDescription>
      <DocsBody>
        <div className="docs-service-summary">
          <div><small>CATEGORY</small><strong>Short Drama &amp; Novels</strong></div>
          <div><small>API PREFIX</small><strong>/api/v1/melolo</strong></div>
          <div><small>FORMAT</small><strong>JSON + MP4 Stream</strong></div>
        </div>

        <h2 id="authentication">Authentication</h2>
        <p>
          Pass a managed API key via the <code>Authorization: Bearer YOUR_API_TOKEN</code> header when API key enforcement is enabled.
        </p>

        <h2 id="catalog">Drama Catalog &amp; Search</h2>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/foryou</code></div>
          <p>Retrieve recommended For You dramas with cover, rating, genres, and <code>series_endpoint</code>. Supports <code>?language=id|en</code>.</p>
          <CodeBlock title="cURL">{`curl -G "https://api.suraweb.tech/api/v1/melolo/foryou" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "language=id"`}</CodeBlock>
        </div>

        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/trending</code></div>
          <p>Retrieve top-ranked trending dramas. Also available: <code>/api/v1/melolo/latest</code> and <code>/api/v1/melolo/genres</code>.</p>
        </div>

        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/search</code></div>
          <p>Search Melolo dramas by title (<code>q</code> required, optional <code>limit</code>, <code>offset</code>, <code>language</code>).</p>
          <CodeBlock title="cURL">{`curl -G "https://api.suraweb.tech/api/v1/melolo/search" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "q=drama" \\
  --data-urlencode "limit=10"`}</CodeBlock>
        </div>

        <h2 id="series">Series &amp; Streaming</h2>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/series/&#123;slug&#125;</code></div>
          <p>Retrieve full series metadata and <code>episode_list</code> with ready-to-play <code>/stream</code> URLs.</p>
        </div>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/series/&#123;slug&#125;/episodes/&#123;episode_id&#125;/stream</code></div>
          <p>Relay MP4 video streams with full HTTP <code>Range</code> support for instant seeking and smooth browser playback.</p>
        </div>

        <h2 id="novels">Web Novels</h2>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/novel</code></div>
          <p>Search or browse available web novels by title or slug.</p>
        </div>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/novel/&#123;book_id&#125;</code></div>
          <p>Retrieve novel metadata, genres, rating, chapter count, and chapter endpoints.</p>
        </div>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/novel/&#123;book_id&#125;/chapters</code></div>
          <p>Retrieve complete novel chapter directory and readable chapter content. For a single chapter, call <code>/api/v1/melolo/novel/&#123;book_id&#125;/chapters/&#123;chapter_id&#125;</code>.</p>
        </div>

        <h2 id="example-response">Example Response</h2>
        <CodeBlock title="JSON · 200 OK" lang="json">{`{
  "slug": "cinta-lima-belas-tahun",
  "title": "Cinta Lima Belas Tahun",
  "rating": "9.7",
  "chapter_count": 51,
  "full_chapters_endpoint": "/api/v1/melolo/novel/cinta-lima-belas-tahun/chapters"
}`}</CodeBlock>

        <Callout title="Try Melolo live">
          Test drama streams and web novel chapters directly inside the{" "}
          <Link href="/docs/playground">Interactive API Playground</Link>.
        </Callout>

        <Cards>
          <Card title="Open API Playground" description="Stream Melolo MP4 episodes and inspect novel JSON live." href="/docs/playground" />
          <Card title="API Reference" description="Explore all public /api/v1/* endpoints." href="/docs/api-reference" />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
