import type { Metadata } from "next";
import { ApiPlayground } from "../../../components/api-playground";

export const metadata: Metadata = {
  title: "API reference",
  description: "Public API v1 endpoint reference for the Lightweight API services.",
};

const endpoints = [
  ["GET", "/api/v1", "API identity", "No", "Returns service name, package version and API version."],
  ["GET", "/api/v1/melolo/foryou", "For You", "Configurable", "Returns recommended For You dramas with cover, rating, genres and series_endpoint."],
  ["GET", "/api/v1/melolo/trending", "Trending", "Configurable", "Returns top-ranked trending dramas from Melolo's public ranking page."],
  ["GET", "/api/v1/melolo/latest", "Latest", "Configurable", "Returns the newest dramas from the Melolo catalog."],
  ["GET", "/api/v1/melolo/genres", "Genres", "Configurable", "Returns all 22 Melolo drama and novel genres with localized names."],
  ["GET", "/api/v1/melolo/search", "Search", "Configurable", "Search dramas by Indonesian or English title using q, offset and limit."],
  ["GET", "/api/v1/melolo/catalog", "Catalog", "Configurable", "Discover drama slugs from the Melolo sitemap."],
  ["GET", "/api/v1/melolo/series/{slug}", "Series detail", "Configurable", "Returns series metadata and episode_list (with /stream proxy URLs) for a slug."],
  ["GET", "/api/v1/melolo/series/{slug}/episodes/{episode_id}/stream", "Video stream", "Configurable", "Streams video bytes and supports the Range request header."],
  ["GET", "/api/v1/melolo/books/{book_id}", "Book detail", "Configurable", "Returns app book metadata."],
  ["GET", "/api/v1/melolo/books/{book_id}/directory", "Book directory", "Configurable", "Returns the app book episode directory."],
  ["GET", "/api/v1/melolo/app/series/{series_id}", "Player metadata", "Configurable", "Returns app player video detail."],
  ["GET", "/api/v1/mydrama/populer", "MyDrama populer", "Configurable", "Returns popular MyDrama series (Pilihan Teratas & Eksklusif)."],
  ["GET", "/api/v1/mydrama/eksklusif", "MyDrama eksklusif", "Configurable", "Returns MyDrama exclusive series."],
  ["GET", "/api/v1/mydrama/rank", "MyDrama rank", "Configurable", "Returns top-ranked MyDrama series (Pilihan Teratas)."],
  ["GET", "/api/v1/mydrama/latest", "MyDrama latest", "Configurable", "Returns the newest MyDrama series."],
  ["GET", "/api/v1/mydrama/search", "MyDrama search", "Configurable", "Search MyDrama series by keyword using q, offset and limit."],
  ["GET", "/api/v1/mydrama/catalog", "MyDrama catalog", "Configurable", "List MyDrama series slugs from sitemap-series.xml with optional q, offset and limit."],
  ["GET", "/api/v1/mydrama/genres", "MyDrama genres", "Configurable", "Returns available MyDrama genre slugs."],
  ["GET", "/api/v1/mydrama/series/{slug}", "MyDrama series detail", "Configurable", "Returns localized series metadata, HLS (.m3u8) episodes and selected-language (.vtt) subtitle."],
  ["GET", "/api/v1/mydrama/series/{slug}/episodes/{episode}/stream", "MyDrama video stream", "Configurable", "Returns episode HLS (.m3u8) stream URL and VTT subtitle tracks."],
  ["GET", "/api/v1/pinedrama/populer", "PineDrama populer", "Configurable", "Returns Most Popular short dramas from pine-dramas.com."],
  ["GET", "/api/v1/pinedrama/latest", "PineDrama latest", "Configurable", "Returns New Release short dramas from pine-dramas.com."],
  ["GET", "/api/v1/pinedrama/search", "PineDrama search", "Configurable", "Search 440+ Pine Dramas titles by keyword using q, offset and limit."],
  ["GET", "/api/v1/pinedrama/catalog", "PineDrama catalog", "Configurable", "Browse all 440+ Pine Dramas entries with posters from sitemap.xml."],
  ["GET", "/api/v1/pinedrama/series/{slug}", "PineDrama series detail", "Configurable", "Returns drama metadata, episode count and public MP4 preview URLs."],
  ["GET", "/api/v1/pinedrama/series/{slug}/episodes/{episode}/stream", "PineDrama video stream", "Configurable", "Returns direct public MP4 video_url for a preview episode."],
];

export default function ApiReferencePage() {
  return (
    <main className="docs-page">
      <div className="container docs-shell">
        <aside className="docs-sidebar" aria-label="Documentation navigation">
          <small>DOCUMENTATION</small><a href="/docs/">Overview</a><a href="/docs/getting-started/">Getting started</a>
          <small>API SERVICES</small><a href="/docs/services/">All services</a><a href="/docs/services/melolo/">Melolo API</a><a href="/docs/services/mydrama/">MyDrama API</a><a href="/docs/services/pinedrama/">PineDrama API</a>
          <small>REFERENCE</small><a className="active" href="/docs/api-reference/">API reference</a><a href="#playground">API playground</a><a href="/docs/changelog/">Changelog</a>
        </aside>
        <article className="docs-content">
          <div className="eyebrow">API V1 / REFERENCE</div>
          <h1>Public API endpoints.</h1>
          <p className="docs-lead">The public API is organized under <code>/api/v1</code>. Service endpoints return upstream JSON payloads unless otherwise noted. The stream endpoint returns video bytes.</p>
          <div className="docs-inline-value"><span>Base URL</span><code>https://api.suraweb.tech</code></div>
          <ApiPlayground />
          <h2>Endpoint index</h2>
          <div className="endpoint-table-wrap">
            <table className="endpoint-table">
              <thead><tr><th>Method</th><th>Endpoint</th><th>Operation</th><th>Credential policy</th><th>Description</th></tr></thead>
              <tbody>{endpoints.map(([method, path, operation, auth, description]) => <tr key={path}><td><span className="method-chip method-get">{method}</span></td><td><code>{path}</code></td><td>{operation}</td><td>{auth}</td><td>{description}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="docs-callout docs-callout-info"><strong>Authentication note</strong><span>Melolo credential enforcement is configurable in Admin → API Security. When enabled, use a managed API key or the legacy server-side credential during migration. The API identity route is unauthenticated. The private administrator API is intentionally excluded.</span></div>
          <div className="docs-callout docs-callout-info"><strong>Playground coverage</strong><span>The interactive explorer supports all JSON metadata/catalog endpoints as well as live MP4 playback via the authenticated video stream proxy.</span></div>
          <h2>Service-specific reference</h2>
          <a className="docs-next-link" href="/docs/services/melolo/"><span><small>CONTENT SERVICE</small><strong>Melolo API</strong><span>Read endpoint-specific parameters, examples and streaming behavior.</span></span><b>→</b></a>
          <h2>Machine-readable contract</h2>
          <p>Download or inspect the public OpenAPI 3.1 contract for tooling and client generation.</p>
          <a className="docs-external-link" href="https://github.com/ninjaarara/lightweight-api/blob/main/shared/openapi/openapi.yaml" target="_blank" rel="noreferrer">Public OpenAPI specification ↗</a>
        </article>
      </div>
    </main>
  );
}
