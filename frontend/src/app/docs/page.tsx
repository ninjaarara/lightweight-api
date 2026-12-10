import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Documentation",
  description: "Learn how to use Lightweight API services, authenticate requests and integrate the Melolo and MyDrama APIs.",
};

const sections = [
  { href: "/docs/getting-started/", number: "01", title: "Getting started", description: "Base URL, authentication, request headers and your first API call." },
  { href: "/docs/services/", number: "02", title: "All services", description: "Browse all integrated API services available on this platform." },
  { href: "/docs/services/melolo/", number: "03", title: "Melolo API", description: "For You, trending, latest, genres, search, series detail and MP4 proxy streaming." },
  { href: "/docs/services/mydrama/", number: "04", title: "MyDrama API", description: "Populer, eksklusif, rank, latest, search, HLS (.m3u8) streams and 22-language VTT subtitles." },
  { href: "/docs/services/pinedrama/", number: "05", title: "PineDrama API", description: "Most Popular, New Release, 440+ short drama catalog, search and public MP4 preview streams." },
  { href: "/docs/api-reference/", number: "06", title: "API reference", description: "Endpoint paths, query parameters, headers and HTTP status codes." },
  { href: "/docs/api-reference/#playground", number: "07", title: "API playground", description: "Send live requests, play MP4/HLS streams and inspect JSON responses in your browser." },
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
          <a href="/docs/services/mydrama/">MyDrama API</a>
          <a href="/docs/services/pinedrama/">PineDrama API</a>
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
            <li>When API-key enforcement is enabled, send a managed key in the <code>Authorization: Bearer</code> header.</li>
            <li>Use the versioned <code>/api/v1</code> routes for service integrations.</li>
            <li>Handle non-2xx HTTP status codes and upstream service errors.</li>
            <li>Do not expose server-side credentials in public frontend code or mobile application bundles.</li>
          </ul>
          <div className="docs-callout docs-callout-info"><strong>Public API access</strong><span>Managed consumer API keys are issued and managed in Admin → API Security. The administrator can enable or disable the credential requirement and create, disable, rotate or revoke keys. The legacy server-side bootstrap token remains accepted during migration and must never be distributed to clients.</span></div>
        </article>
      </div>
    </main>
  );
}
