import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Architecture",
  description: "Runtime topology and trust boundaries of Lightweight API.",
};

const layers = [
  { number: "01", title: "Edge and gateway", detail: "DNS, provider-side DDoS controls and Nginx TLS termination, rate limiting and request routing." },
  { number: "02", title: "Web and BFF", detail: "Next.js serves public pages and the same-origin Admin BFF. Browser traffic never receives the internal Bearer token." },
  { number: "03", title: "Public Rust API", detail: "Axum listens on 127.0.0.1:8080 and exposes health, readiness, API identity and the documented product integrations." },
  { number: "04", title: "Private Admin API", detail: "A separate Axum listener on 127.0.0.1:8082 handles administrator sessions, resources, audit and monitoring." },
  { number: "05", title: "Persistence and telemetry", detail: "PostgreSQL stores application and administrator state. Prometheus and exporters remain on private interfaces." },
];

export default function ArchitecturePage() {
  return (
    <main className="container docs-layout">
      <aside className="docs-sidebar" aria-label="Documentation navigation">
        <small>GET STARTED</small><a href="/docs/">Introduction</a><a href="/docs/getting-started/">Quickstart</a>
        <small>DEVELOPERS</small><a href="/docs/api-reference/">API reference</a>
        <small>OPERATIONS</small><a className="active" href="/docs/architecture/">Architecture</a><a href="/docs/security/">Security model</a>
      </aside>
      <article className="docs-content">
        <div className="eyebrow">OPERATIONS / SYSTEM DESIGN</div>
        <h1>One process. Two API boundaries.</h1>
        <p className="docs-lead">The Rust service hosts separate public and private routers on distinct loopback listeners. Network isolation, server-side proxying and backend authorization work together; a private-looking URL prefix is not treated as a security boundary by itself.</p>
        <div className="api-surface-card">
          <div><span className="surface-label">PUBLIC LISTENER</span><strong>127.0.0.1:8080</strong><p>Public API routes are proxied by Nginx. Product endpoints are described in the public OpenAPI contract.</p></div>
          <div><span className="surface-label">PRIVATE LISTENER</span><strong>127.0.0.1:8082</strong><p>Admin routes are reachable by the server-side BFF only. Startup rejects non-loopback binding.</p></div>
        </div>
        <h2>Request path</h2>
        <div className="architecture-steps">
          {layers.map((layer) => <section className="architecture-step" key={layer.number}><span>{layer.number}</span><div><h3>{layer.title}</h3><p>{layer.detail}</p></div></section>)}
        </div>
        <h2>Trust boundaries</h2>
        <ul>
          <li><strong>Browser to BFF:</strong> same-origin <code>/api/admin/*</code> requests use the administrator session cookie. Mutations require Origin and CSRF validation.</li>
          <li><strong>BFF to private Admin API:</strong> the BFF forwards the session cookie and server-only Bearer token to loopback port <code>8082</code>.</li>
          <li><strong>Private Admin middleware:</strong> admin/resource handlers independently validate the Bearer token, active session and CSRF token for state-changing methods.</li>
          <li><strong>Data layer:</strong> PostgreSQL and Prometheus are not public-facing services. Resource mutations and audit writes share a transaction.</li>
        </ul>
        <div className="callout"><strong>Important:</strong> port <code>8081</code> belongs to the loopback Nginx status endpoint for its exporter. It is not the Rust Admin API. The private Admin listener uses port <code>8082</code>.</div>
        <p>For module ownership, scaling limits and deployment details, read the <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/architecture.md">full architecture document ↗</a>.</p>
      </article>
    </main>
  );
}
