const services = [
  {
    name: "Melolo API",
    category: "CONTENT SERVICE",
    description: "Discover For You, Trending & Latest dramas, browse 22 drama/novel genres, search by Indonesian or English title, and stream MP4 episodes via proxy.",
    href: "/docs/services/melolo/",
    playgroundHref: "/docs/api-reference/#playground",
    status: "Live · 12 endpoints",
    code: "GET /api/v1/melolo/trending",
    tags: ["For You & Trending", "22 Genres", "MP4 Proxy"],
    mark: "M",
  },
  {
    name: "MyDrama API",
    category: "CONTENT SERVICE",
    description: "Explore Populer, Eksklusif, Rank & Latest feeds, search 200+ dramas, and play HLS (.m3u8) episodes with 22-language VTT subtitles including Indonesian.",
    href: "/docs/services/mydrama/",
    playgroundHref: "/docs/api-reference/#playground",
    status: "Live · 9 endpoints",
    code: "GET /api/v1/mydrama/populer",
    tags: ["Populer & Eksklusif", "HLS .m3u8", "Sub Indo .vtt"],
    mark: "D",
  },
  {
    name: "PineDrama API",
    category: "CONTENT SERVICE",
    description: "Browse Most Popular & New Release short dramas from Pine Dramas, search 440+ titles with posters, and play public MP4 preview episodes.",
    href: "/docs/services/pinedrama/",
    playgroundHref: "/docs/api-reference/#playground",
    status: "Live · 6 endpoints",
    code: "GET /api/v1/pinedrama/populer",
    tags: ["440+ Dramas", "Most Popular", "MP4 Stream"],
    mark: "P",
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
          <div><strong>3 Services</strong><span>Melolo, MyDrama & PineDrama</span></div>
          <div><strong>27 Endpoints</strong><span>Feeds, search & streams</span></div>
          <div><strong>MP4 + HLS</strong><span>Proxy & VTT subtitles</span></div>
          <div><strong>API v1</strong><span>Versioned REST + JSON</span></div>
        </div>
      </section>

      <section className="section product-services-section" id="services">
        <div className="container">
          <div className="section-heading product-section-heading">
            <div className="eyebrow">API SERVICES</div>
            <h2>Production-ready content APIs.</h2>
            <p>Each service exposes a consistent REST contract with curated feeds, search, metadata, and media delivery—testable live in the API Playground.</p>
          </div>
          <div className="service-grid">
            {services.map((service) => (
              <article className="service-card" key={service.name}>
                <div className="service-card-top"><span className="service-icon">{service.mark}</span><span className="service-status"><i />{service.status}</span></div>
                <small>{service.category} · API V1</small>
                <h3>{service.name}</h3>
                <p>{service.description}</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "14px" }}>
                  {service.tags.map((tag) => (
                    <span key={tag} style={{ fontSize: "12px", padding: "3px 10px", borderRadius: "999px", border: "1px solid var(--line)", color: "var(--muted)", background: "var(--surface-2)" }}>{tag}</span>
                  ))}
                </div>
                <code>{service.code}</code>
                <div style={{ display: "flex", gap: "18px", alignItems: "center", flexWrap: "wrap" }}>
                  <a href={service.href}>Read docs <span>→</span></a>
                  <a href={service.playgroundHref} style={{ color: "var(--muted)" }}>Playground <span>↗</span></a>
                </div>
              </article>
            ))}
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
