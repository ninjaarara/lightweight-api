import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Documentation",
  description: "Learn how to use Lightweight API services, authenticate requests and integrate the Melolo API.",
};

const sections = [
  { href: "/docs/getting-started/", number: "01", title: "Getting started", description: "Base URL, authentication, request headers and your first API call." },
  { href: "/docs/services/", number: "02", title: "Services", description: "Browse the API services currently available on this platform." },
  { href: "/docs/services/melolo/", number: "03", title: "Melolo API", description: "Search catalogs, retrieve series and episodes, and stream video." },
  { href: "/docs/api-reference/", number: "04", title: "API reference", description: "Endpoint paths, query parameters, headers and HTTP status codes." },
  { href: "/docs/api-reference/#playground", number: "05", title: "API playground", description: "Send live requests and inspect HTTP responses directly in your browser." },
];

export default function DocsPage() {
  return (
    <main className="docs-page">
      <div className="container docs-shell">
        <aside className="docs-sidebar" aria-label="Documentation navigation">
          <small>DOCUMENTATION</small>
          <a className="active" href="/docs/">Overview</a>
          <a href="/docs/getting-started/">Getting started</a>
          <small>API SERVICES</small>
          <a href="/docs/services/">All services</a>
          <a href="/docs/services/melolo/">Melolo API</a>
          <small>REFERENCE</small>
          <a href="/docs/api-reference/">API reference</a>
          <a href="/docs/changelog/">Changelog</a>
        </aside>
        <article className="docs-content docs-overview">
          <div className="eyebrow">DEVELOPER DOCUMENTATION</div>
          <h1>Build with our APIs.</h1>
          <p className="docs-lead">Everything you need to connect your application to Lightweight API services: how to authenticate, which endpoints are available, and how to handle responses.</p>
          <div className="docs-callout docs-callout-info"><strong>API base URL</strong><code>https://api.suraweb.tech</code><span>Current production API host. All versioned service endpoints use the <code>/api/v1</code> prefix.</span></div>
          <h2>Start here</h2>
          <div className="docs-guide-grid">
            {sections.map((item) => (
              <a className="docs-guide-card" href={item.href} key={item.href}>
                <span>{item.number}</span><div><strong>{item.title}</strong><p>{item.description}</p></div><b>→</b>
              </a>
            ))}
          </div>
          <h2>Available services</h2>
          <a className="docs-service-feature" href="/docs/services/melolo/">
            <span className="docs-service-mark">M</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>Melolo API</strong><span>Search, discover and retrieve drama content metadata with an HTTP video streaming endpoint.</span></span>
            <span className="service-status"><i />Integrated</span>
          </a>
          <h2>Before you integrate</h2>
          <ul>
            <li>Send your credential in the <code>Authorization: Bearer</code> header.</li>
            <li>Use the versioned <code>/api/v1</code> routes for service integrations.</li>
            <li>Handle non-2xx HTTP status codes and upstream service errors.</li>
            <li>Do not expose server-side credentials in public frontend code or mobile application bundles.</li>
          </ul>
          <div className="docs-callout docs-callout-warning"><strong>Current access model</strong><span>The current deployment uses a single operator-configured Bearer credential for protected service endpoints. Per-customer API keys, quotas and self-service key management are not implemented yet. Do not distribute the administrator bootstrap credential. Separate consumer API keys must be implemented before opening this service to untrusted public users.</span></div>
        </article>
      </div>
    </main>
  );
}
