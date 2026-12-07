import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "API reference",
  description: "Overview of the Lightweight API HTTP endpoints.",
};

const endpoints = [
  ["GET", "/health", "Public", "Liveness probe."],
  ["GET", "/ready", "Public", "Readiness probe including PostgreSQL connectivity."],
  ["GET", "/metrics", "Private", "Prometheus text exposition. Restrict to a private collector network."],
  ["GET", "/api/v1", "Public", "API identity and version metadata."],
  ["GET", "/api/v1/resources", "Admin token", "List resources with bounded pagination."],
  ["POST", "/api/v1/resources", "Admin token", "Create a resource."],
  ["PATCH", "/api/v1/resources/{id}", "Admin token", "Update a resource."],
  ["DELETE", "/api/v1/resources/{id}", "Admin token", "Delete a resource."],
  ["GET", "/api/v1/admin/overview", "Admin token", "Current administrative overview."],
];

export default function ApiReferencePage() {
  return (
    <main className="container docs-layout">
      <aside className="docs-sidebar" aria-label="Documentation navigation">
        <small>GET STARTED</small>
        <a href="/docs/">Introduction</a>
        <a href="/docs/getting-started/">Quickstart</a>
        <small>API</small>
        <a className="active" href="/docs/api-reference/">API reference</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/authentication.md">Authentication ↗</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/resources.md">Resources ↗</a>
      </aside>
      <article className="docs-content">
        <div className="eyebrow">API / REFERENCE</div>
        <h1>HTTP endpoints.</h1>
        <p>This page is a concise route overview. The machine-readable contract lives in <a href="https://github.com/ninjaarara/lightweight-api/blob/main/shared/openapi/openapi.yaml">shared/openapi/openapi.yaml ↗</a> and is intended to remain the canonical source for generated reference documentation.</p>
        <div className="callout">Authentication is currently a single bootstrap Bearer token for resource and admin endpoints. Do not expose the token in browser JavaScript. The future Admin UI will use a dedicated secure session boundary.</div>
        <h2>Core endpoints</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, textAlign: "left" }}>
            <thead><tr>{["Method", "Path", "Access", "Description"].map((label) => <th key={label} style={{ padding: "12px 10px", borderBottom: "1px solid var(--line-strong)", color: "var(--subtle)", fontSize: 10, textTransform: "uppercase", letterSpacing: ".08em" }}>{label}</th>)}</tr></thead>
            <tbody>{endpoints.map(([method, path, access, description]) => <tr key={`${method}-${path}`}><td style={{ padding: "12px 10px", borderBottom: "1px solid var(--line)", color: method === "GET" ? "var(--success)" : "var(--accent)", fontFamily: "DM Mono, monospace", whiteSpace: "nowrap" }}>{method}</td><td style={{ padding: "12px 10px", borderBottom: "1px solid var(--line)", fontFamily: "DM Mono, monospace", fontSize: 10, whiteSpace: "nowrap" }}>{path}</td><td style={{ padding: "12px 10px", borderBottom: "1px solid var(--line)", color: "var(--muted)", whiteSpace: "nowrap" }}>{access}</td><td style={{ padding: "12px 10px", borderBottom: "1px solid var(--line)", color: "var(--muted)" }}>{description}</td></tr>)}</tbody>
          </table>
        </div>
        <h2>Melolo integration</h2>
        <p>The API also includes authenticated catalog, search, series and book endpoints, plus a direct stream proxy route. Review the complete OpenAPI contract for parameters and response details.</p>
        <h2>Contract and examples</h2>
        <p>Use the OpenAPI 3.1 file to generate client SDKs or import the API into tools such as Bruno, Postman and Insomnia. Contract validation and generated interactive reference are planned as part of the documentation milestone.</p>
      </article>
    </main>
  );
}
