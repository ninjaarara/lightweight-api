import type { Metadata } from "next";
import Link from "next/link";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards, Card } from "fumadocs-ui/components/card";
import { CodeBlock } from "../../../../components/code-block";

export const metadata: Metadata = {
  title: "KomikIndo API",
  description: "Indonesian Manga, Manhwa, and Manhua catalog, genres, search, chapter lists, and ordered chapter image galleries.",
};

const routes = [
  ["GET", "/api/v1/komikindo/latest?page=1", "Latest comic updates with pagination"],
  ["GET", "/api/v1/komikindo/popular?page=1", "Popular comics ranking"],
  ["GET", "/api/v1/komikindo/genres", "List all comic genres with slugs"],
  ["GET", "/api/v1/komikindo/genre/{slug}?page=1", "Browse comics by genre slug"],
  ["GET", "/api/v1/komikindo/search?q=eleceed", "Search comics by title"],
  ["GET", "/api/v1/komikindo/manga/{slug}", "Full comic metadata, synopsis, and complete chapter list"],
  ["GET", "/api/v1/komikindo/chapter/{chapter_slug}", "Ordered chapter image URLs with prev/next chapter navigation"],
];

const toc = [
  { title: "Endpoints", url: "#endpoints", depth: 2 },
  { title: "Quick Example", url: "#quick-example", depth: 2 },
  { title: "Example Response", url: "#example-response", depth: 2 },
];

export default function KomikIndoDocsPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>KomikIndo API</DocsTitle>
      <DocsDescription>
        Indonesian Manga, Manhwa, and Manhua API featuring latest releases, popularity charts, genres, search, full chapter indexes, and chapter page images.
      </DocsDescription>
      <DocsBody>
        <div className="docs-service-summary">
          <div><small>BASE PREFIX</small><strong>/api/v1/komikindo</strong></div>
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
        <CodeBlock title="cURL · Search & Detail">{`curl -sS "https://api.suraweb.tech/api/v1/komikindo/search?q=eleceed" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"

curl -sS "https://api.suraweb.tech/api/v1/komikindo/manga/eleceed" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</CodeBlock>

        <h2 id="example-response">Example Response</h2>
        <CodeBlock title="JSON · 200 OK" lang="json">{`{
  "service": "komikindo",
  "title": "Eleceed Chapter 2",
  "prev_chapter": "eleceed-chapter-1",
  "next_chapter": "eleceed-chapter-3",
  "total_images": 60,
  "images": ["https://cdn.suraweb.tech/komikindo/ch-2/01.jpg"]
}`}</CodeBlock>

        <Callout title="Try it live">
          Select <strong>KomikIndo</strong> in the{" "}
          <Link href="/docs/playground">API Playground</Link> to inspect chapter image galleries directly in your browser.
        </Callout>

        <Cards>
          <Card title="Open API Playground" description="Test KomikIndo chapter images and prev/next navigation live." href="/docs/playground" />
          <Card title="API Reference" description="Browse all public /api/v1/* endpoints." href="/docs/api-reference" />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
