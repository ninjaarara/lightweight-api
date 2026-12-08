const services = [
  {
    name: "Melolo API",
    category: "CONTENT",
    description: "Discover drama catalogs, search titles, retrieve series and episode metadata, and stream supported video content.",
    href: "/docs/services/melolo/",
    status: "Integrated",
    code: "GET /api/v1/melolo",
  },
];

const capabilities = [
  ["One consistent API", "Versioned REST endpoints with predictable HTTP methods and JSON responses."],
  ["Developer-first access", "Bearer authentication, clear request examples and documented response behavior."],
  ["Content discovery", "Search, browse catalogs, inspect series metadata and retrieve episode lists."],
  ["Streaming support", "HTTP Range forwarding for compatible players, seeking and resumable playback."],
];

export default function Home() {
  return (
    <main>
      <section className="product-hero">
        <div className="container product-hero-grid">
          <div className="product-hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> REST API SERVICE PLATFORM</div>
            <h1>Useful services.<br /><span>One simple API.</span></h1>
            <p>Connect your applications to content and digital services through a unified, versioned REST API. Start with Melolo and explore more services as they become available.</p>
            <div className="hero-actions">
              <a className="button button-primary" href="/docs/">Read documentation <span>→</span></a>
              <a className="button button-quiet" href="/docs/services/melolo/">Explore Melolo API</a>
            </div>
            <div className="product-hero-meta"><span><i /> API v1</span><span>JSON responses</span><span>Bearer authentication</span></div>
          </div>
          <div className="product-code-card">
            <div className="product-code-top"><span><i /><i /><i /></span><span>EXAMPLE REQUEST</span><span>REST</span></div>
            <div className="product-code-body">
              <p className="code-comment"># Search the Melolo catalog</p>
              <p><b>GET</b> /api/v1/melolo/search?q=drama</p>
              <p className="code-comment"># Authorization</p>
              <p>Authorization: Bearer YOUR_API_TOKEN</p>
              <div className="code-response"><span>200 OK</span><span>application/json</span></div>
              <pre>{`{
  "data": {
    "items": [...]
  }
}`}</pre>
              <small>Illustrative response shape. Upstream payload fields may vary.</small>
            </div>
          </div>
        </div>
      </section>

      <section className="product-facts">
        <div className="container product-facts-inner">
          <div><strong>API v1</strong><span>Versioned endpoints</span></div>
          <div><strong>REST</strong><span>HTTP + JSON</span></div>
          <div><strong>1 service</strong><span>Available today</span></div>
          <div><strong>Extensible</strong><span>Built to grow</span></div>
        </div>
      </section>

      <section className="section product-services-section" id="services">
        <div className="container">
          <div className="section-heading product-section-heading">
            <div className="eyebrow">SERVICE CATALOG</div>
            <h2>Explore available services.</h2>
            <p>Each service has its own documentation, endpoints and integration examples. Only services marked available should be treated as active.</p>
          </div>
          <div className="service-grid">
            {services.map((service) => (
              <article className="service-card" key={service.name}>
                <div className="service-card-top"><span className="service-icon">M</span><span className="service-status"><i />{service.status}</span></div>
                <small>{service.category} · API V1</small>
                <h3>{service.name}</h3>
                <p>{service.description}</p>
                <code>{service.code}</code>
                <a href={service.href}>View service documentation <span>→</span></a>
              </article>
            ))}
          </div>
          <p className="catalog-note">More services will appear here when they are implemented and ready for use.</p>
        </div>
      </section>

      <section className="section product-capabilities-section">
        <div className="container">
          <div className="section-heading product-section-heading">
            <div className="eyebrow">BUILT FOR DEVELOPERS</div>
            <h2>Everything you need to integrate.</h2>
          </div>
          <div className="capability-grid">
            {capabilities.map(([title, description], index) => (
              <article className="capability-card" key={title}>
                <span>0{index + 1}</span><h3>{title}</h3><p>{description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section product-cta-section">
        <div className="container">
          <div className="cta-panel">
            <div><div className="eyebrow">READY TO BUILD?</div><h2>Start with your first API request.</h2><p>Read the authentication guide, choose a service and make your first request.</p></div>
            <a className="button button-primary" href="/docs/getting-started/">Get started <span>→</span></a>
          </div>
        </div>
      </section>
    </main>
  );
}
