import type { Metadata } from "next";
import Link from "next/link";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards, Card } from "fumadocs-ui/components/card";
import { CodeBlock } from "../../../../components/code-block";

export const metadata: Metadata = {
  title: "MangaToon API",
  description: "Multi-language vertical webtoon & comic API supporting Indonesian, English, and more.",
};

const routes = [
  ["GET", "/api/v1/mangatoon/hot?language=id&page=1", "Trending hot webtoons and comics"],
  ["GET", "/api/v1/mangatoon/new?language=id&page=1", "Newest comic releases"],
  ["GET", "/api/v1/mangatoon/genres?language=id", "Localized comic genres with tag IDs"],
  ["GET", "/api/v1/mangatoon/genre/{tag_id}?language=id&page=1", "Browse comics by genre tag ID"],
  ["GET", "/api/v1/mangatoon/search?q=romance&language=id", "Search comics by title"],
  ["GET", "/api/v1/mangatoon/comic/{content_id}?language=id", "Comic detail, metadata, and episode list"],
  ["GET", "/api/v1/mangatoon/comic/{content_id}/episodes/{episode_id}?language=id", "All ordered episode page image URLs"],
];

const toc = [
  { title: "Endpoints", url: "#endpoints", depth: 2 },
  { title: "Quick Example", url: "#quick-example", depth: 2 },
  { title: "Example Response", url: "#example-response", depth: 2 },
];

export default function MangaToonDocsPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>MangaToon API</DocsTitle>
      <DocsDescription>
        Multi-language vertical webtoon and comic catalog supporting localized discovery, genres, search, full episode lists, and chapter image galleries.
      </DocsDescription>
      <DocsBody>
        <div className="docs-service-summary">
          <div><small>BASE PREFIX</small><strong>/api/v1/mangatoon</strong></div>
          <div><small>LANGUAGES</small><strong>id · en · es · pt · th · vi</strong></div>
          <div><small>FORMAT</small><strong>JSON + Image URLs</strong></div>
        </div>

        <h2 id="endpoints">Endpoints</h2>
        <div className="endpoint-table-wrap">
          <table className="endpoint-table">
            <thead>
              <tr>
                <th>Method</th>
                <th>Endpoint</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {routes.map(([method, path, desc]) => (
                <tr key={path}>
                  <td><span className="method-chip method-get">{method}</span></td>
                  <td><code>{path}</code></td>
                  <td>{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2 id="quick-example">Quick Example</h2>
        <CodeBlock title="cURL · Hot & Search">{`curl -sS "https://api.suraweb.tech/api/v1/mangatoon/hot?language=id&page=1" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"

curl -sS "https://api.suraweb.tech/api/v1/mangatoon/search?q=boss&language=id" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</CodeBlock>

        <h2 id="example-response">Example Response</h2>
        <CodeBlock title="JSON · 200 OK" lang="json">{`{
  "service": "mangatoon",
  "language": "id",
  "total_episodes": 558,
  "images": ["https://cdn.suraweb.tech/mangatoon/ep-1/01.jpg"]
}`}</CodeBlock>

        <Callout title="Try it live">
          Select <strong>MangaToon</strong> in the{" "}
          <Link href="/docs/playground">API Playground</Link> to test multi-language webtoons live.
        </Callout>

        <Cards>
          <Card title="Open API Playground" description="Test multi-language MangaToon episodes live." href="/docs/playground" />
          <Card title="API Reference" description="Browse all public /api/v1/* endpoints." href="/docs/api-reference" />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
