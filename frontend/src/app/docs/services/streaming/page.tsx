import type { Metadata } from "next";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Cards, Card } from "fumadocs-ui/components/card";
import { Callout } from "fumadocs-ui/components/callout";
import { CodeBlock } from "../../../../components/code-block";

export const metadata: Metadata = {
  title: "Streaming API",
  description:
    "Streaming API documentation for TMDB movie & TV search, trending feeds, season/episode metadata, HLS/MP4 streams, and ranked VTT subtitles.",
};

const toc = [
  { title: "Discovery & Search", url: "#discovery", depth: 2 },
  { title: "Movies & Streams", url: "#movies", depth: 2 },
  { title: "TV Series & Episodes", url: "#tv", depth: 2 },
  { title: "Example Response", url: "#example-response", depth: 2 },
  { title: "Playback, Quality & Subtitles", url: "#playback", depth: 2 },
  { title: "Cache & Configuration", url: "#configuration", depth: 2 },
];

export default function StreamingDocsPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>Streaming API</DocsTitle>
      <DocsDescription>
        Search movies and TV series using TMDB IDs, browse trending catalogs and seasons, and retrieve proxied HLS/MP4 streams with ranked VTT subtitles.
      </DocsDescription>
      <DocsBody>
        <div className="docs-service-summary">
          <div>
            <small>CATEGORY</small>
            <strong>Movies &amp; TV</strong>
          </div>
          <div>
            <small>API PREFIX</small>
            <strong>/api/v1/streaming</strong>
          </div>
          <div>
            <small>FORMAT</small>
            <strong>JSON + HLS / MP4 + VTT</strong>
          </div>
        </div>

        <h2 id="discovery">Discovery &amp; Search</h2>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading">
            <span className="method-chip method-get">GET</span>
            <code>/api/v1/streaming/search</code>
          </div>
          <p>
            Search movies and TV shows by keyword (<code>q</code> required; optional <code>type</code> accepting{" "}
            <code>multi</code>, <code>movie</code>, or <code>tv</code>; optional <code>page</code>).
          </p>
          <CodeBlock title="cURL">{`curl -G "https://api.suraweb.tech/api/v1/streaming/search" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "q=batman" \\
  --data-urlencode "type=multi" \\
  --data-urlencode "page=1"`}</CodeBlock>
        </div>

        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading">
            <span className="method-chip method-get">GET</span>
            <code>/api/v1/streaming/trending</code>
          </div>
          <p>
            Retrieve trending movies and TV series. Optional query parameters: <code>region</code> (<code>global</code>{" "}
            or ISO 3166-1 code like <code>ID</code>, <code>US</code>, <code>KR</code>, <code>JP</code>),{" "}
            <code>type</code> (<code>all</code>, <code>movie</code>, <code>tv</code>), <code>window</code> (
            <code>day</code>, <code>week</code>), and <code>page</code>.
          </p>
          <CodeBlock title="cURL">{`curl -G "https://api.suraweb.tech/api/v1/streaming/trending" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "region=ID"`}</CodeBlock>
        </div>

        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading">
            <span className="method-chip method-get">GET</span>
            <code>/api/v1/streaming/sources</code>
          </div>
          <p>List available upstream streaming providers configured on the engine.</p>
        </div>

        <h2 id="movies">Movies &amp; Streams</h2>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading">
            <span className="method-chip method-get">GET</span>
            <code>/api/v1/streaming/movie/&#123;id&#125;</code>
          </div>
          <p>Retrieve movie metadata, synopsis, poster, and release details by TMDB movie ID.</p>
        </div>

        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading">
            <span className="method-chip method-get">GET</span>
            <code>/api/v1/streaming/movie/&#123;id&#125;/stream</code>
          </div>
          <p>
            Resolve proxied HLS/MP4 stream sources, detected qualities, and ranked third-party VTT subtitles for a movie.
          </p>
          <CodeBlock title="cURL">{`curl -sS "https://api.suraweb.tech/api/v1/streaming/movie/550/stream" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</CodeBlock>
        </div>

        <h2 id="tv">TV Series &amp; Episodes</h2>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading">
            <span className="method-chip method-get">GET</span>
            <code>/api/v1/streaming/tv/&#123;id&#125;</code>
          </div>
          <p>Retrieve TV series details and available seasons by TMDB series ID.</p>
        </div>

        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading">
            <span className="method-chip method-get">GET</span>
            <code>/api/v1/streaming/tv/&#123;id&#125;/season/&#123;season&#125;</code>
          </div>
          <p>Retrieve episode list and metadata for a specific season.</p>
        </div>

        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading">
            <span className="method-chip method-get">GET</span>
            <code>/api/v1/streaming/tv/&#123;id&#125;/season/&#123;season&#125;/episode/&#123;episode&#125;/stream</code>
          </div>
          <p>Resolve proxied HLS/MP4 streams and ranked VTT subtitles for a TV episode.</p>
          <CodeBlock title="cURL">{`curl -sS "https://api.suraweb.tech/api/v1/streaming/tv/1399/season/1/episode/1/stream" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</CodeBlock>
        </div>

        <h2 id="example-response">Example Response</h2>
        <CodeBlock title="JSON · 200 OK" lang="json">{`{
  "service": "streaming",
  "data": {
    "sources_status": "complete",
    "subtitles_status": "ok",
    "sources": [
      {
        "quality": "1080p",
        "qualities": ["1080p", "720p"],
        "url": "/media/stream/<opaque-token>.m3u8",
        "subtitles": [
          {
            "language": "id",
            "label": "Indonesian",
            "format": "vtt",
            "match": "release_match",
            "url": "/media/subtitle/<opaque-token>.vtt"
          }
        ]
      }
    ]
  }
}`}</CodeBlock>

        <h2 id="playback">Playback, Quality &amp; Subtitles</h2>
        <Callout title="Progressive Source Collection & Opaque Tokens">
          For uncached titles, <code>sources_status</code> may initially return <code>collecting</code>. Poll the same
          endpoint again until it reaches <code>complete</code> to get deduplicated sources. Stream, segment, key, and
          subtitle URLs use encrypted opaque tokens that expire after 2 hours (or earlier if upstream links expire).
          Tokens work across restarts and instances configured with the same <code>MEDIA_SIGN_KEY</code>.
          External page links in public API responses are redacted; media links use the proxy.
        </Callout>
        <ul>
          <li>
            <strong>Quality:</strong> Each source reports <code>quality</code> and <code>qualities</code> read from HLS
            master playlists or probed via FFmpeg when dimensions are missing (<code>null</code> / empty if unprobable).
          </li>
          <li>
            <strong>Subtitles:</strong> Each source includes a ranked <code>subtitles</code> array in VTT format with
            Indonesian tracks prioritized first. Built-in HLS subtitle tracks are stripped from proxied playlists.{" "}
            <code>match</code> indicates <code>release_match</code>, <code>fps_match</code>, <code>fps_mismatch</code>,
            or <code>unknown</code>. <code>subtitles_status</code> reports <code>ok</code>, <code>partial</code>, or{" "}
            <code>unavailable</code>.
          </li>
        </ul>

        <h2 id="configuration">Cache &amp; Configuration</h2>
        <ul>
          <li>
            <strong>In-memory caching:</strong> Search (5 min), trending (15 min), details (1 hour), nonempty streams
            &amp; quality probes (20 min), and converted subtitles (up to 1 hour). Streaming JSON supports gzip
            compression.
          </li>
          <li>
            <strong>Deployment:</strong> Start the isolated movies engine with a TMDB API key, set{" "}
            <code>STREAMING_BASE_URL</code> on the Rust API, and configure <code>MEDIA_SIGN_KEY</code> and{" "}
            <code>MEDIA_CDN_BASE</code> for public media playback. Set the same strong <code>MEDIA_SIGN_KEY</code>
            on every backend instance; rotating it invalidates previously issued media URLs. Rate limits use the shared PostgreSQL database.
          </li>
        </ul>

        <Cards>
          <Card
            title="Open API Playground"
            description="Test Streaming search, metadata, and HLS playback live."
            href="/docs/playground"
          />
          <Card
            title="API Reference"
            description="Browse all public /api/v1/* endpoints."
            href="/docs/api-reference"
          />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
