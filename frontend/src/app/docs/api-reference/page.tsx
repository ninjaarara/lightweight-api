import type { Metadata } from "next";
import { ApiReferenceExplorer } from "../../../components/api-reference-explorer";
import { DocsSidebar } from "../../../components/docs-sidebar";

export const metadata: Metadata = {
  title: "API reference",
  description: "Public API v1 endpoint reference and interactive playground for all Lightweight API services.",
};

export default function ApiReferencePage() {
  return (
    <main className="docs-page">
      <div className="container docs-shell">
        <DocsSidebar />
        <article className="docs-content">
          <div className="eyebrow">API V1 / REFERENCE</div>
          <h1>Public API endpoints.</h1>
          <p className="docs-lead">
            The public API is organized under <code>/api/v1</code> across all integrated short-drama and novel services.
            Filter endpoints below, copy paths or cURL snippets, or click <strong>Try →</strong> to test live requests directly in the Playground.
          </p>

          <ApiReferenceExplorer />

          <div className="docs-callout docs-callout-info">
            <strong>Authentication note</strong>
            <span>
              Credential enforcement is configurable in Admin → API Security. When enabled, pass a managed API key via{" "}
              <code>Authorization: Bearer &lt;token&gt;</code>. The <code>/api/v1</code> identity route is always public, and the private administrator API is intentionally excluded.
            </span>
          </div>
          <div className="docs-callout docs-callout-info">
            <strong>Playground coverage</strong>
            <span>
              Supports all JSON metadata, search, catalog, and novel endpoints, plus inline MP4 and adaptive HLS (<code>.m3u8</code>) playback with quality switching and subtitles.
            </span>
          </div>

          <h2>Service-specific guides</h2>
          <a className="docs-next-link" href="/docs/services/">
            <span>
              <small>ALL SERVICES</small>
              <strong>Drama &amp; Novel Service Guides</strong>
              <span>Explore per-service parameters, language codes, and streaming behavior across all 9 platforms.</span>
            </span>
            <b>→</b>
          </a>

          <h2>Machine-readable contract</h2>
          <p>Download or inspect the public OpenAPI 3.1 contract for tooling and client generation.</p>
          <a
            className="docs-external-link"
            href="https://github.com/ninjaarara/lightweight-api/blob/main/shared/openapi/openapi.yaml"
            target="_blank"
            rel="noreferrer"
          >
            Public OpenAPI specification ↗
          </a>
        </article>
      </div>
    </main>
  );
}
