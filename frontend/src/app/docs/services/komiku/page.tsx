import type { Metadata } from "next";
import Link from "next/link";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards, Card } from "fumadocs-ui/components/card";
import { CodeBlock } from "../../../../components/code-block";

export const metadata: Metadata = {
  title: "Komiku API",
  description: "Read and search Indonesian Manga, Manhwa, and Manhua catalogs, chapters, and page images.",
};

const routes = [
  ["GET", "/api/v1/komiku/latest?type=manga&page=1", "Latest updates (optional type: manga, manhwa, manhua)"],
  ["GET", "/api/v1/komiku/popular?type=manhwa&page=1", "Most popular comics with pagination"],
  ["GET", "/api/v1/komiku/genres", "List 30 supported comic genres with slugs"],
  ["GET", "/api/v1/komiku/genre/{slug}?page=1", "Browse comics by genre (e.g. action, isekai, romance)"],
  ["GET", "/api/v1/komiku/search?q=one+piece", "Search comics by title across Manga, Manhwa & Manhua"],
  ["GET", "/api/v1/komiku/manga/{slug}", "Full comic metadata, genres, synopsis, and complete chapter list"],
  ["GET", "/api/v1/komiku/chapter/{chapter_slug}", "All page image URLs for a chapter plus next_chapter link"],
];

const toc = [
  { title: "Endpoints", url: "#endpoints", depth: 2 },
  { title: "Quick Example", url: "#quick-example", depth: 2 },
  { title: "Example Response", url: "#example-response", depth: 2 },
];

export default function KomikuDocsPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>Komiku API</DocsTitle>
      <DocsDescription>
        Indonesian Manga, Manhwa, and Manhua API for browsing latest updates, popular rankings, genres, search, full chapter lists, and chapter page images.
      </DocsDescription>
      <DocsBody>
        <div className="docs-service-summary">
          <div><small>BASE PREFIX</small><strong>/api/v1/komiku</strong></div>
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
        <CodeBlock title="cURL · Search, Detail & Chapter">{`# 1. Search manga
curl -sS "https://api.suraweb.tech/api/v1/komiku/search?q=one+piece" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"

# 2. Fetch manga detail & all chapters
curl -sS "https://api.suraweb.tech/api/v1/komiku/manga/komik-one-piece-indo" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"

# 3. Fetch chapter page images
curl -sS "https://api.suraweb.tech/api/v1/komiku/chapter/one-piece-chapter-1" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</CodeBlock>

        <h2 id="example-response">Example Response</h2>
        <CodeBlock title="JSON · 200 OK" lang="json">{`{
  "service": "komiku",
  "title": "One Piece Chapter 1",
  "total_images": 51,
  "next_chapter": "one-piece-chapter-2",
  "images": [
    "https://cdn.suraweb.tech/komiku/ch-1/01.jpg",
    "https://cdn.suraweb.tech/komiku/ch-1/02.jpg"
  ]
}`}</CodeBlock>

        <Callout title="Try it live">
          Select <strong>Komiku</strong> in the{" "}
          <Link href="/docs/playground">API Playground</Link> to test search, manga detail, and chapter image galleries live.
        </Callout>

        <Cards>
          <Card title="Open API Playground" description="Preview Komiku chapter image galleries directly in your browser." href="/docs/playground" />
          <Card title="API Reference" description="Browse all public /api/v1/* endpoints." href="/docs/api-reference" />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
