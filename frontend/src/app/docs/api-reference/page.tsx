import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "API reference",
  description: "Public API endpoints and same-origin administrator BFF routes.",
};

const publicEndpoints = [
  ["GET", "/health", "Public", "Process liveness. No authentication."],
  ["GET", "/ready", "Public", "Readiness check including PostgreSQL connectivity."],
  ["GET", "/api/v1", "Public", "Service identity, package version and API version."],
  ["GET", "/api/v1/melolo/categories", "Bearer", "Melolo category metadata."],
  ["GET", "/api/v1/melolo/search", "Bearer", "Search the Melolo catalog."],
  ["GET", "/api/v1/melolo/catalog", "Bearer", "Discover catalog entries from the supported sitemap."],
  ["GET", "/api/v1/melolo/series/{slug}", "Bearer", "Read series metadata."],
  ["GET", "/api/v1/melolo/series/{slug}/episodes", "Bearer", "List episodes for a series."],
  ["GET", "/api/v1/melolo/series/{slug}/episodes/{episode_id}/stream", "Bearer", "Proxy a stream with HTTP Range support."],
  ["GET", "/api/v1/melolo/books/{book_id}", "Bearer", "Read book metadata."],
  ["GET", "/api/v1/melolo/books/{book_id}/directory", "Bearer", "Read a book episode directory."],
  ["GET", "/api/v1/melolo/app/series/{series_id}", "Bearer", "Read player video metadata."],
  ["GET", "/metrics", "Collector only", "Prometheus exposition. Keep this endpoint private at the network boundary."],
];

const adminEndpoints = [
  ["POST", "/api/admin/login", "Public browser entry", "Same-origin login; Nginx rate-limited."],
  ["GET", "/api/admin/me", "Session", "Return the current administrator identity."],
  ["POST", "/api/admin/logout", "Session + CSRF", "Revoke the current session."],
  ["POST", "/api/admin/password", "Session + CSRF", "Change the current administrator password."],
  ["GET", "/api/admin/resources", "Session", "List administrator-managed resources."],
  ["POST", "/api/admin/resources", "Session + CSRF", "Create a resource."],
  ["PATCH", "/api/admin/resources/{uuid}", "Session + CSRF", "Update a resource."],
  ["DELETE", "/api/admin/resources/{uuid}", "Session + CSRF", "Delete a resource."],
  ["GET", "/api/admin/overview", "Session", "Read the administrator overview."],
  ["GET", "/api/admin/audit", "Session", "Read recent audit events."],
  ["GET", "/api/admin/monitoring", "Session", "Read application request and database telemetry."],
  ["GET", "/api/admin/host-metrics", "Session", "Read host metrics from private Prometheus."],
  ["GET", "/api/admin/sessions", "Session", "List active administrator sessions."],
  ["DELETE", "/api/admin/sessions/{uuid}", "Session + CSRF", "Revoke another administrator session."],
];

function EndpointTable({ rows }: { rows: string[][] }) {
  return (
    <div className="endpoint-table-wrap">
      <table className="endpoint-table">
        <thead><tr><th>Method</th><th>Path</th><th>Access</th><th>Description</th></tr></thead>
        <tbody>
          {rows.map(([method, path, access, description]) => (
            <tr key={`${method}-${path}`}>
              <td><span className={`method-chip method-${method.toLowerCase()}`}>{method}</span></td>
              <td><code>{path}</code></td>
              <td>{access}</td>
              <td>{description}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ApiReferencePage() {
  return (
    <main className="container docs-layout">
      <aside className="docs-sidebar" aria-label="Documentation navigation">
        <small>GET STARTED</small>
        <a href="/docs/">Introduction</a>
        <a href="/docs/getting-started/">Quickstart</a>
        <small>DEVELOPERS</small>
        <a className="active" href="/docs/api-reference/">API reference</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/authentication.md">Authentication ↗</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/resources.md">Resource management ↗</a>
        <small>OPERATIONS</small>
        <a href="/docs/architecture/">Architecture</a>
        <a href="/docs/security/">Security model</a>
      </aside>
      <article className="docs-content">
        <div className="eyebrow">API / REFERENCE</div>
        <h1>Know which surface you are calling.</h1>
        <p className="docs-lead">Product integrations and administrator workflows use separate entry points, authentication rules and network boundaries.</p>
        <div className="api-surface-card">
          <div><span className="surface-label">PUBLIC RUST API</span><strong>127.0.0.1:8080</strong><p>Versioned product-facing routes. The public OpenAPI file documents this contract.</p></div>
          <div><span className="surface-label">PRIVATE ADMIN API</span><strong>127.0.0.1:8082</strong><p>Loopback-only upstream used by the Next.js BFF. Not proxied by Nginx and not for browser clients.</p></div>
        </div>
        <h2>Public API endpoints</h2>
        <p>Health and identity endpoints are unauthenticated. The Melolo integration requires the configured Bearer token. Prometheus metrics must remain restricted to a private collector.</p>
        <EndpointTable rows={publicEndpoints} />
        <div className="docs-links-row">
          <a href="https://github.com/ninjaarara/lightweight-api/blob/main/shared/openapi/openapi.yaml">Public OpenAPI 3.1 ↗</a>
          <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/integrations/melolo.md">Melolo integration guide ↗</a>
        </div>
        <h2>Administrator BFF endpoints</h2>
        <p>Browser code calls only same-origin <code>/api/admin/*</code> routes. The BFF validates the administrator session, checks Origin and CSRF for state-changing requests, and attaches the server-only Bearer token when contacting the private Rust listener.</p>
        <EndpointTable rows={adminEndpoints} />
        <div className="callout"><strong>Security boundary:</strong> do not expose <code>127.0.0.1:8082</code>, publish the private Admin OpenAPI document as the public contract, or send <code>ADMIN_API_TOKEN</code> to browser code.</div>
        <div className="docs-links-row">
          <a href="https://github.com/ninjaarara/lightweight-api/blob/main/shared/openapi/internal-admin.openapi.yaml">Private Admin OpenAPI 3.1 ↗</a>
          <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/authentication.md">Authentication details ↗</a>
          <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/resources.md">Resource API details ↗</a>
        </div>
      </article>
    </main>
  );
}
