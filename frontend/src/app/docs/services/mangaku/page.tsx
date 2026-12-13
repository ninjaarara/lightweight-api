import type { Metadata } from "next";
import Link from "next/link";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards, Card } from "fumadocs-ui/components/card";
import { CodeBlock } from "../../../../components/code-block";

export const metadata: Metadata = {
  title: "Mangaku API",
  description: "Indonesian Manga, Manhwa, and Manhua A–Z index, genres, search, chapter lists, and chapter image galleries.",
};

const routes = [
  ["GET", "/api/v1/mangaku/latest", "Latest comic releases"],
  ["GET", "/api/v1/mangaku/index/{letter}", "Browse alphabetical A–Z comic index"],
  ["GET", "/api/v1/mangaku/genres", "List all available genres"],
  ["GET", "/api/v1/mangaku/genre/{slug}", "Browse comics by genre slug"],
  ["GET", "/api/v1/mangaku/search?q=shaman", "Search comics by title"],
  ["GET", "/api/v1/mangaku/manga/{slug}", "Comic metadata, synopsis, and chapter list"],
  ["GET", "/api/v1/mangaku/manga/{slug}/chapter/{chapter}", "All page image URLs for a chapter"],
];

const toc = [
  { title: "Endpoints", url: "#endpoints", depth: 2 },
  { title: "Quick Example", url: "#quick-example", depth: 2 },
  { title: "Example Response", url: "#example-response", depth: 2 },
];

export default function MangakuDocsPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>Mangaku API</DocsTitle>
      <DocsDescription>
        Indonesian Manga, Manhwa, and Manhua catalog featuring alphabetical A–Z indexing, genre filtering, title search, and high-resolution chapter page images.
      </DocsDescription>
      <DocsBody>
        <div className="docs-service-summary">
          <div><small>BASE PREFIX</small><strong>/api/v1/mangaku</strong></div>
          <div><small>TYPES</small><strong>Manga · Manhwa · Manhua</strong></div>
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
        <CodeBlock title="cURL · Latest & A-Z Index">{`curl -sS "https://api.suraweb.tech/api/v1/mangaku/latest" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"

curl -sS "https://api.suraweb.tech/api/v1/mangaku/index/a" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</CodeBlock>

        <h2 id="example-response">Example Response</h2>
        <CodeBlock title="JSON · 200 OK" lang="json">{`{
  "service": "mangaku",
  "title": "The Shaman's Blade",
  "total_chapters": 37,
  "images": ["https://cdn.suraweb.tech/mangaku/bab-01/01.jpg"]
}`}</CodeBlock>

        <Callout title="Try it live">
          Select <strong>Mangaku</strong> in the{" "}
          <Link href="/docs/playground">API Playground</Link> to test A–Z indexing and chapter images live.
        </Callout>

        <Cards>
          <Card title="Open API Playground" description="Test Mangaku A–Z catalog and chapter galleries live." href="/docs/playground" />
          <Card title="API Reference" description="Browse all public /api/v1/* endpoints." href="/docs/api-reference" />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
