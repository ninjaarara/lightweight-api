const services = [
  {
    name: "Melolo API",
    category: "CONTENT SERVICE",
    description: "Search drama titles, explore trending recommendations and the catalog, retrieve series/book metadata, and relay MP4 video streams.",
    href: "/docs/services/melolo/",
    status: "Integrated",
    code: "GET /api/v1/melolo",
    mark: "M",
  },
  {
    name: "MyDrama API",
    category: "CONTENT SERVICE",
    description: "Discover MyDrama series and genres, fetch localized Indonesian/English metadata, and inspect HLS episode streams with multi-language VTT subtitles.",
    href: "/docs/services/mydrama/",
    status: "Integrated",
    code: "GET /api/v1/mydrama",
    mark: "D",
  },
];

const capabilities = [
  { number: "01", mark: "↗", title: "Predictable REST interface", description: "Versioned routes, standard HTTP methods, and JSON responses make integrations easier to build and maintain." },
  { number: "02", mark: "{ }", title: "Developer-ready docs", description: "Clear endpoint references, authentication guidance, and an interactive playground for testing requests." },
  { number: "03", mark: "⌁", title: "Content discovery", description: "Search catalogs, inspect series metadata, and retrieve episode information from supported services." },
  { number: "04", mark: "▶", title: "Media delivery", description: "Streaming endpoints support HTTP Range forwarding for compatible playback and seeking workflows." },
];

const workflow = [
  { number: "01", title: "Choose a service", description: "Explore the service catalog and find the endpoints your application needs." },
  { number: "02", title: "Authenticate", description: "Send your authorized Bearer credential in the request header." },
  { number: "03", title: "Build your integration", description: "Use the API reference and playground to validate requests and handle responses." },
];

export default function Home() {
  return (
    <main className="home-page">
      <section className="product-hero">
        <div className="container product-hero-grid">
          <div className="product-hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> DEVELOPER API PLATFORM</div>
            <h1>One API surface.<br /><span>More ways to build.</span></h1>
            <p>Connect your applications to content and digital services through a unified, versioned REST API. Start with the services available today, with a consistent developer experience across the platform.</p>
            <div className="hero-actions">
              <a className="button button-primary" href="/docs/getting-started/">Get started <span>→</span></a>
              <a className="button button-quiet" href="/docs/api-reference/">Explore API reference</a>
            </div>
            <div className="product-hero-meta" aria-label="Platform characteristics">
              <span><i /> Versioned API v1</span><span>HTTP + JSON</span><span>Bearer authentication</span>
            </div>
          </div>
          <div className="product-code-card" aria-label="Example API request">
            <div className="product-code-top"><span><i /><i /><i /></span><span>REQUEST PREVIEW</span><span>REST</span></div>
            <div className="product-code-body">
              <p className="code-comment"># Find content in the catalog</p>
              <p><b>GET</b> /api/v1/melolo/search?q=drama</p>
              <p className="code-comment"># Pass your API credential</p>
              <p>Authorization: Bearer YOUR_API_TOKEN</p>
              <div className="code-response"><span>200 · OK</span><span>application/json</span></div>
              <pre>{`{
  "data": {
    "items": [
      { "title": "..." }
    ]
  }
}`}</pre>
              <small>Illustrative response. Actual upstream fields may vary.</small>
            </div>
            <div className="product-code-foot"><span><i /> Example request</span><span>API v1</span></div>
          </div>
        </div>
      </section>

      <section className="product-facts" aria-label="Platform overview">
        <div className="container product-facts-inner">
          <div><strong>API v1</strong><span>Versioned endpoints</span></div>
          <div><strong>REST</strong><span>Standard HTTP interface</span></div>
          <div><strong>JSON</strong><span>Structured responses</span></div>
          <div><strong>Growing</strong><span>Service catalog</span></div>
        </div>
      </section>

      <section className="section product-services-section" id="services">
        <div className="container">
          <div className="section-heading product-section-heading">
            <div className="eyebrow">SERVICE CATALOG</div>
            <h2>One platform. Useful services.</h2>
            <p>Explore the integrations currently available. Each service includes its own endpoint guide and implementation details.</p>
          </div>
          <div className="service-grid">
            {services.map((service) => (
              <article className="service-card" key={service.name}>
                <div className="service-card-top"><span className="service-icon">{service.mark}</span><span className="service-status"><i />{service.status}</span></div>
                <small>{service.category} · API V1</small>
                <h3>{service.name}</h3>
                <p>{service.description}</p>
                <code>{service.code}</code>
                <a href={service.href}>Explore service <span>→</span></a>
              </article>
            ))}
            <article className="service-coming-card">
              <span className="service-coming-mark">＋</span>
              <div><small>PLATFORM ROADMAP</small><h3>More services, one interface.</h3><p>New integrations will appear here when they are implemented and ready for use.</p></div>
              <span className="service-coming-label">In development</span>
            </article>
          </div>
        </div>
      </section>

      <section className="section product-capabilities-section">
        <div className="container">
          <div className="section-heading product-section-heading">
            <div className="eyebrow">BUILT FOR DEVELOPERS</div>
            <h2>Everything has a clear path.</h2>
            <p>A practical foundation for integrating services without learning a different interface for every capability.</p>
          </div>
          <div className="capability-grid">
            {capabilities.map((item) => (
              <article className="capability-card" key={item.number}>
                <div className="capability-card-top"><span className="capability-icon">{item.mark}</span><span>{item.number}</span></div>
                <h3>{item.title}</h3><p>{item.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section product-workflow-section">
        <div className="container">
          <div className="workflow-heading">
            <div><div className="eyebrow">QUICK INTEGRATION</div><h2>From first call to working integration.</h2></div>
            <a href="/docs/" className="text-link">Browse documentation <span>→</span></a>
          </div>
          <div className="workflow-grid">
            {workflow.map((item) => (
              <article className="workflow-step" key={item.number}>
                <span>{item.number}</span><div><h3>{item.title}</h3><p>{item.description}</p></div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section product-cta-section">
        <div className="container">
          <div className="cta-panel">
            <div><div className="eyebrow">READY TO BUILD?</div><h2>Make your first API request.</h2><p>Start with the setup guide, then test an endpoint in the interactive API playground.</p></div>
            <div className="cta-actions">
              <a className="button button-primary" href="/docs/getting-started/">Start building <span>→</span></a>
              <a className="cta-secondary-link" href="/docs/api-reference/#playground">Open API playground</a>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
