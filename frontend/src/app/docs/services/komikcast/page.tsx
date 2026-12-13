import type { Metadata } from "next";
import Link from "next/link";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards, Card } from "fumadocs-ui/components/card";
import { CodeBlock } from "../../../../components/code-block";

export const metadata: Metadata = {
  title: "Komikcast API",
  description: "Indonesian Manga, Manhwa, and Manhua latest releases, popular rankings, search, and chapter page images.",
};

const routes = [
  ["GET", "/api/v1/komikcast/latest?page=1", "Latest comic updates with pagination"],
  ["GET", "/api/v1/komikcast/popular?page=1", "Popular comics ranking"],
  ["GET", "/api/v1/komikcast/search?q=eleceed", "Search comics by title"],
  ["GET", "/api/v1/komikcast/manga/{slug}", "Full comic metadata, synopsis, and complete chapter list"],
  ["GET", "/api/v1/komikcast/manga/{slug}/chapter/{chapter}", "All page image URLs for a specific chapter"],
];

const toc = [
  { title: "Endpoints", url: "#endpoints", depth: 2 },
  { title: "Quick Example", url: "#quick-example", depth: 2 },
  { title: "Example Response", url: "#example-response", depth: 2 },
];

export default function KomikcastDocsPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>Komikcast API</DocsTitle>
      <DocsDescription>
        Indonesian Manga, Manhwa, and Manhua catalog API with latest updates, popular lists, title search, series details, and chapter page image URLs.
      </DocsDescription>
      <DocsBody>
        <div className="docs-service-summary">
          <div><small>BASE PREFIX</small><strong>/api/v1/komikcast</strong></div>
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
        <CodeBlock title="cURL · Detail & Chapter">{`curl -sS "https://api.suraweb.tech/api/v1/komikcast/manga/eleceed" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"

curl -sS "https://api.suraweb.tech/api/v1/komikcast/manga/eleceed/chapter/430" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</CodeBlock>

        <h2 id="example-response">Example Response</h2>
        <CodeBlock title="JSON · 200 OK" lang="json">{`{
  "service": "komikcast",
  "slug": "eleceed",
  "chapter": "430",
  "total_images": 22,
  "images": ["https://cdn.suraweb.tech/komikcast/ch-430/01.jpg"]
}`}</CodeBlock>

        <Callout title="Try it live">
          Select <strong>Komikcast</strong> in the{" "}
          <Link href="/docs/playground">API Playground</Link> to preview chapters live.
        </Callout>

        <Cards>
          <Card title="Open API Playground" description="Test Komikcast search and chapter galleries live." href="/docs/playground" />
          <Card title="API Reference" description="Browse all public /api/v1/* endpoints." href="/docs/api-reference" />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
