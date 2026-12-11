import type { Metadata } from "next";
import { DocsSidebar } from "../../../../components/docs-sidebar";

export const metadata: Metadata = {
  title: "Melolo API",
  description: "Melolo API documentation for search, catalog discovery, series metadata, episodes and video streaming.",
};

function Code({ children }: { children: string }) {
  return <pre className="code-block">{children}</pre>;
}

export default function MeloloDocsPage() {
  return (
    <main className="docs-page">
      <div className="container docs-shell">
        <DocsSidebar />
        <article className="docs-content">
          <div className="eyebrow">SERVICES / CONTENT / API V1</div>
          <div className="docs-title-row"><h1>Melolo API.</h1><span className="service-status"><i />Integrated</span></div>
          <p className="docs-lead">A content integration for discovering Melolo drama titles, searching the catalog, retrieving series and episode information, and relaying supported video streams.</p>
          <div className="docs-service-summary">
            <div><small>BASE URL</small><strong>https://api.suraweb.tech</strong></div>
            <div><small>API PREFIX</small><strong>/api/v1/melolo</strong></div>
            <div><small>FORMAT</small><strong>JSON + video stream</strong></div>
          </div>
          <div className="docs-callout docs-callout-warning"><strong>Unofficial integration</strong><span>This service integrates with upstream Melolo web and app endpoints. Upstream behavior, availability and response fields may change without notice. Use only content you are authorized to access. This integration does not bypass login, paywalls, DRM or other access controls.</span></div>
          <h2 id="authentication">Authentication</h2>
          <p>Melolo API key enforcement is configurable in Admin → API Security. When enabled, send a managed consumer key in the HTTP Authorization header. Never place a real credential in a URL, source-control repository, browser bundle or public client application.</p>
          <Code>{`Authorization: Bearer YOUR_API_TOKEN
Accept: application/json`}</Code>
          <p><strong>Access model:</strong> managed consumer API keys can be created, disabled, rotated and revoked in Admin → API Security. The full secret is shown only once. During migration, the server-side ADMIN_API_TOKEN remains accepted as a legacy master credential; never distribute it to API clients. Per-customer quotas and tenant isolation are not implemented.</p>
          <h2 id="catalog">Catalog and search</h2>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/genres</code></div>
            <p>Retrieve all available Melolo drama and novel genres with localized names. Optional <code>language</code> defaults to <code>id</code>.</p>
            <Code>{`curl -G "https://api.suraweb.tech/api/v1/melolo/genres" \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  --data-urlencode "language=id"`}</Code>
          </div>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/recommend</code></div>
            <p>Retrieve trending and recommended dramas with cover image, rating, episode count, genres and <code>series_endpoint</code>. Optional <code>language</code> defaults to <code>id</code> and <code>limit</code> defaults to <code>10</code> (1–20).</p>
            <Code>{`curl -G "https://api.suraweb.tech/api/v1/melolo/recommend" \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  --data-urlencode "language=id" \
  --data-urlencode "limit=10"`}</Code>
          </div>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/search</code></div>
            <p>Search the content catalog. The <code>q</code> parameter is required and must contain 1–120 characters.</p>
            <div className="endpoint-table-wrap"><table className="endpoint-table"><thead><tr><th>Parameter</th><th>Type</th><th>Default</th><th>Rules</th></tr></thead><tbody>
              <tr><td><code>q</code></td><td>string</td><td>Required</td><td>1–120 characters</td></tr>
              <tr><td><code>offset</code></td><td>integer</td><td>0</td><td>Minimum 0; capped at 10,000</td></tr>
              <tr><td><code>limit</code></td><td>integer</td><td>10</td><td>Clamped to 1–30</td></tr>
              <tr><td><code>language</code></td><td>string</td><td>en</td><td>Passed to upstream app API</td></tr>
              <tr><td><code>region</code></td><td>string</td><td>ID</td><td>Passed to upstream app API</td></tr>
            </tbody></table></div>
            <Code>{`curl -G "https://api.suraweb.tech/api/v1/melolo/search" \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  --data-urlencode "q=drama" \
  --data-urlencode "offset=0" \
  --data-urlencode "limit=10" \
  --data-urlencode "language=en" \
  --data-urlencode "region=ID"`}</Code>
          </div>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/catalog</code></div>
            <p>Discover drama slugs from the public Melolo sitemap. This endpoint returns discovered identifiers and catalog URLs; it does not return full series metadata.</p>
            <div className="endpoint-table-wrap"><table className="endpoint-table"><thead><tr><th>Parameter</th><th>Type</th><th>Default</th><th>Rules</th></tr></thead><tbody>
              <tr><td><code>q</code></td><td>string</td><td>None</td><td>Optional substring filter on slug</td></tr>
              <tr><td><code>limit</code></td><td>integer</td><td>40</td><td>Clamped to 1–100</td></tr>
              <tr><td><code>dubbed_only</code></td><td>boolean</td><td>false</td><td>Best-effort slug-name filter, not verified language detection</td></tr>
            </tbody></table></div>
            <Code>{`curl -G "https://api.suraweb.tech/api/v1/melolo/catalog" \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  --data-urlencode "limit=40" \
  --data-urlencode "dubbed_only=false"`}</Code>
          </div>
          <h2 id="series">Series and episodes</h2>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/series/{'{slug}'}</code></div>
            <p>Retrieve series metadata and <code>episode_list</code> (with <code>/stream</code> proxy URLs). The slug must contain lowercase letters, digits or hyphens and be no longer than 180 characters. Optional <code>language</code> defaults to <code>id</code>.</p>
            <Code>{`curl -G "https://api.suraweb.tech/api/v1/melolo/series/your-series-slug" \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  --data-urlencode "language=id"`}</Code>
          </div>
          <h2 id="streaming">Video streaming</h2>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/series/{'{slug}'}/episodes/{'{episode_id}'}/stream</code></div>
            <p>Resolve the current upstream stream URL internally and relay the video response. The upstream URL is not returned to the caller. Optional <code>language</code> defaults to <code>id</code>.</p>
            <p>The endpoint forwards the HTTP <code>Range</code> request header and relays supported response headers such as <code>Content-Range</code>, <code>Accept-Ranges</code>, <code>Content-Length</code>, <code>ETag</code> and <code>Last-Modified</code>. This supports compatible players that seek or resume playback.</p>
            <Code>{`# Request the stream
curl -i \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  "https://api.suraweb.tech/api/v1/melolo/series/your-series-slug/episodes/123/stream"

# Request the first 1 MiB
curl -i \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  -H "Range: bytes=0-1048575" \
  "https://api.suraweb.tech/api/v1/melolo/series/your-series-slug/episodes/123/stream"`}</Code>
            <div className="docs-status-list"><div><code>200</code><span>Full stream response.</span></div><div><code>206</code><span>Partial content response for a supported byte range.</span></div><div><code>416</code><span>Requested byte range is not satisfiable.</span></div></div>
          </div>
          <h2 id="books">Books and app metadata</h2>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/books/{'{book_id}'}</code></div>
            <p>Retrieve book metadata using the app-facing Melolo API.</p>
            <Code>{`curl "https://api.suraweb.tech/api/v1/melolo/books/BOOK_ID" \
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</Code>
          </div>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/books/{'{book_id}'}/directory</code></div>
            <p>Retrieve the fast chapter list (without full text) via Moonpage Scraper (<code>POST /scrape/chapters</code>). Pass a novel slug or Moonpage <code>contentId</code> with optional <code>?content_id=...&amp;p_id=...</code>.</p>
            <Code>{`curl "https://api.suraweb.tech/api/v1/melolo/books/D27KCYROlSbJjJHO/directory?p_id=460765910682624000" \
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</Code>
          </div>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/books/{'{book_id}'}/chapters</code></div>
            <p>Retrieve full novel chapters and content via Moonpage Scraper (<code>POST /scrape</code>). Pass <code>?full=false</code> for chapter list only.</p>
            <Code>{`curl "https://api.suraweb.tech/api/v1/melolo/books/D27KCYROlSbJjJHO/chapters?p_id=460765910682624000" \
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</Code>
          </div>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/books/{'{book_id}'}/chapters/{'{chapter_id}'}</code></div>
            <p>Retrieve a single novel chapter via Moonpage Scraper (<code>POST /scrape/chapter/{'{content_id}'}/{'{chapter_id}'}?p_id=...</code>).</p>
            <Code>{`curl "https://api.suraweb.tech/api/v1/melolo/books/D27KCYROlSbJjJHO/chapters/CHAPTER_ID?p_id=460765910682624000" \
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</Code>
          </div>
          <div className="docs-endpoint-card">
            <div className="docs-endpoint-heading"><span className="method-chip method-get">GET</span><code>/api/v1/melolo/app/series/{'{series_id}'}</code></div>
            <p>Retrieve player video detail for an app series ID.</p>
          </div>
          <p>Book and series identifiers must be 1–128 characters and contain only ASCII letters, digits, hyphens or underscores.</p>
          <h2>Error handling</h2>
          <div className="docs-status-list">
            <div><code>400</code><span>Invalid query parameter or identifier.</span></div>
            <div><code>401</code><span>Missing or invalid Bearer credential.</span></div>
            <div><code>404</code><span>Episode or requested content not found.</span></div>
            <div><code>416</code><span>Byte range is not satisfiable.</span></div>
            <div><code>502</code><span>Upstream service unavailable, rejected the request or returned an invalid payload.</span></div>
          </div>
          <div className="docs-callout docs-callout-info"><strong>Response format</strong><span>Metadata endpoints relay upstream JSON data; exact fields can vary with upstream changes. The catalog endpoint returns a normalized object containing <code>items</code>, <code>total</code> and <code>sitemap_entries</code>. The stream endpoint returns video bytes, not JSON.</span></div>
          <div className="docs-next-link"><span><small>RELATED DOCUMENTATION</small><strong>Complete API v1 reference</strong><span>Browse all public endpoints in one index.</span></span><a href="/docs/api-reference/">Open reference →</a></div>
        </article>
      </div>
    </main>
  );
}
