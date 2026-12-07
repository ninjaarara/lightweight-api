import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Documentation",
  description: "Guides and technical documentation for the Lightweight API platform.",
};

export default function DocsPage() {
  return (
    <main className="container docs-layout">
      <aside className="docs-sidebar" aria-label="Documentation navigation">
        <small>GET STARTED</small>
        <a className="active" href="/docs/">Introduction</a>
        <a href="/docs/getting-started/">Quickstart</a>
        <small>API</small>
        <a href="/docs/api-reference/">API reference</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/authentication.md">Authentication ↗</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/resources.md">Resources ↗</a>
        <small>OPERATIONS</small>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/architecture/overview.md">Architecture ↗</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/security/hardening.md">Security ↗</a>
      </aside>
      <article className="docs-content">
        <div className="eyebrow">DOCUMENTATION / OVERVIEW</div>
        <h1>Build with confidence.</h1>
        <p>Welcome to Lightweight API: a focused, resource-efficient REST API foundation built with Rust, Axum and PostgreSQL. This documentation helps you understand the platform, run it locally and integrate with its API.</p>
        <div className="callout"><strong>Project status:</strong> The API foundation is implemented. The public documentation experience is being expanded; the authenticated operations console and richer telemetry are planned implementation milestones.</div>
        <h2>Start here</h2>
        <p>New to the project? Follow the quickstart to configure PostgreSQL, set the bootstrap administrator token and run the API locally.</p>
        <div className="doc-link-grid">
          <a className="doc-link" href="/docs/getting-started/"><strong>Quickstart →</strong><span>Run the service and make your first request.</span></a>
          <a className="doc-link" href="/docs/api-reference/"><strong>API reference →</strong><span>Explore the currently documented HTTP endpoints.</span></a>
          <a className="doc-link" href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/architecture/overview.md"><strong>Architecture →</strong><span>Understand the application and infrastructure layers.</span></a>
          <a className="doc-link" href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/security/hardening.md"><strong>Security →</strong><span>Review deployment boundaries and hardening guidance.</span></a>
        </div>
        <h2>Platform principles</h2>
        <ul>
          <li><strong>Explicit boundaries:</strong> public API traffic, administrative access and telemetry have different exposure requirements.</li>
          <li><strong>Small operational footprint:</strong> resource limits and bounded connections are part of the architecture.</li>
          <li><strong>Contract-driven development:</strong> OpenAPI is the canonical API description and should evolve with implementation.</li>
          <li><strong>Incremental delivery:</strong> public experience, secure administration and observability are delivered in verifiable stages.</li>
        </ul>
      </article>
    </main>
  );
}
