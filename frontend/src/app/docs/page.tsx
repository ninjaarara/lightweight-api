import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Documentation",
  description: "Guides, API references, architecture and security documentation for Lightweight API.",
};

const guides = [
  { href: "/docs/getting-started/", eyebrow: "START HERE", title: "Quickstart", description: "Configure PostgreSQL, start both Rust listeners and verify the service." },
  { href: "/docs/api-reference/", eyebrow: "DEVELOPERS", title: "API reference", description: "Explore the public endpoints and the same-origin Admin BFF contract." },
  { href: "/docs/architecture/", eyebrow: "SYSTEM DESIGN", title: "Architecture", description: "Understand the public API, private Admin API, BFF and data layers." },
  { href: "/docs/security/", eyebrow: "OPERATIONS", title: "Security model", description: "Review session, CSRF, network isolation and production hardening." },
];

export default function DocsPage() {
  return (
    <main className="container docs-layout">
      <aside className="docs-sidebar" aria-label="Documentation navigation">
        <small>GET STARTED</small>
        <a className="active" href="/docs/">Introduction</a>
        <a href="/docs/getting-started/">Quickstart</a>
        <small>DEVELOPERS</small>
        <a href="/docs/api-reference/">API reference</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/authentication.md">Authentication ↗</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/resources.md">Resource management ↗</a>
        <small>OPERATIONS</small>
        <a href="/docs/architecture/">Architecture</a>
        <a href="/docs/security/">Security model</a>
      </aside>
      <article className="docs-content">
        <div className="eyebrow">DOCUMENTATION / OVERVIEW</div>
        <h1>Everything starts with a clear boundary.</h1>
        <p className="docs-lead">Lightweight API is a self-hostable REST API foundation built with Rust, Axum and PostgreSQL, with a Next.js web experience and a separately isolated administrator control plane.</p>
        <div className="callout">
          <strong>Two distinct API surfaces.</strong> Product-facing endpoints run on the public Rust listener at <code>127.0.0.1:8080</code>. Administrator authentication, sessions, resource management and monitoring run on the loopback-only private listener at <code>127.0.0.1:8082</code>.
        </div>
        <h2>Choose a guide</h2>
        <div className="doc-link-grid">
          {guides.map((guide) => (
            <a className="doc-link" href={guide.href} key={guide.href}>
              <small>{guide.eyebrow}</small>
              <strong>{guide.title} <span aria-hidden="true">→</span></strong>
              <span>{guide.description}</span>
            </a>
          ))}
        </div>
        <h2>Platform principles</h2>
        <ul>
          <li><strong>Public by intent:</strong> the public OpenAPI contract contains product-facing routes, not administrator internals.</li>
          <li><strong>Private by default:</strong> the Admin API binds to loopback and is reached by the server-side BFF, not browser JavaScript.</li>
          <li><strong>Defense in depth:</strong> backend admin operations validate the Bearer secret, active administrator session and CSRF token where required.</li>
          <li><strong>Observable operations:</strong> application metrics and optional host telemetry feed the dashboard and Prometheus.</li>
        </ul>
        <div className="docs-next-step">
          <div><strong>New to the project?</strong><p>Start with the local setup guide before configuring the production reverse proxy.</p></div>
          <a className="button button-primary" href="/docs/getting-started/">Open quickstart <span>→</span></a>
        </div>
      </article>
    </main>
  );
}
