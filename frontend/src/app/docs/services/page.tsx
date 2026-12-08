import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "API services",
  description: "Browse the API services currently available on Lightweight API.",
};

export default function ServicesPage() {
  return (
    <main className="docs-page">
      <div className="container docs-shell">
        <aside className="docs-sidebar" aria-label="Documentation navigation">
          <small>DOCUMENTATION</small><a href="/docs/">Overview</a><a href="/docs/getting-started/">Getting started</a>
          <small>API SERVICES</small><a className="active" href="/docs/services/">All services</a><a href="/docs/services/melolo/">Melolo API</a>
          <small>REFERENCE</small><a href="/docs/api-reference/">API reference</a>
        </aside>
        <article className="docs-content">
          <div className="eyebrow">API SERVICES / CATALOG</div>
          <h1>Explore our services.</h1>
          <p className="docs-lead">Each service groups related API endpoints around a specific capability. This catalog lists only services that are currently implemented.</p>
          <div className="docs-service-feature docs-service-feature-large">
            <span className="docs-service-mark">M</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>Melolo API</strong><span>Search and discover the Melolo catalog, retrieve series and episode metadata, access book details, and relay supported video streams.</span><span className="docs-service-tags"><i>Search</i><i>Catalog</i><i>Metadata</i><i>Streaming</i></span><a href="/docs/services/melolo/">Read Melolo API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
          <div className="docs-callout docs-callout-info"><strong>One service today, designed to expand.</strong><span>Melolo is the first integrated service. Additional services will be listed here only after their API routes, authentication and documentation are implemented.</span></div>
        </article>
      </div>
    </main>
  );
}
