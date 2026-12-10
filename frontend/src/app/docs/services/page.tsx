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
          <small>API SERVICES</small><a className="active" href="/docs/services/">All services</a><a href="/docs/services/melolo/">Melolo API</a><a href="/docs/services/mydrama/">MyDrama API</a><a href="/docs/services/pinedrama/">PineDrama API</a>
          <small>REFERENCE</small><a href="/docs/api-reference/">API reference</a>
        </aside>
        <article className="docs-content">
          <div className="eyebrow">API SERVICES / CATALOG</div>
          <h1>Explore our services.</h1>
          <p className="docs-lead">Each service groups related API endpoints around a specific capability. This catalog lists only services that are currently implemented.</p>
          <div className="docs-service-feature docs-service-feature-large">
            <span className="docs-service-mark">M</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>Melolo API</strong><span>Search and discover the Melolo catalog, explore trending recommendations, retrieve series and book metadata, and relay MP4 video streams.</span><span className="docs-service-tags"><i>Search</i><i>Recommend</i><i>Catalog</i><i>MP4 Stream</i></span><a href="/docs/services/melolo/">Read Melolo API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
          <div className="docs-service-feature docs-service-feature-large" style={{ marginTop: "16px" }}>
            <span className="docs-service-mark">D</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>MyDrama API</strong><span>Discover MyDrama series and genres, fetch localized Indonesian/English metadata, and inspect HLS (.m3u8) episode streams with multi-language (.vtt) subtitles.</span><span className="docs-service-tags"><i>Populer</i><i>Eksklusif</i><i>HLS</i><i>VTT Subtitles</i></span><a href="/docs/services/mydrama/">Read MyDrama API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
          <div className="docs-service-feature docs-service-feature-large" style={{ marginTop: "16px" }}>
            <span className="docs-service-mark">P</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>PineDrama API</strong><span>Browse Most Popular and New Release short dramas from Pine Dramas, search 440+ titles with posters, and stream public MP4 preview episodes.</span><span className="docs-service-tags"><i>Populer</i><i>Latest</i><i>440+ Catalog</i><i>MP4 Stream</i></span><a href="/docs/services/pinedrama/">Read PineDrama API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
        </article>
      </div>
    </main>
  );
}
