const features = [
  {
    icon: "01",
    title: "Lean by design",
    description:
      "A focused Rust and Axum core with bounded database connections, predictable resource usage and a small operational footprint.",
  },
  {
    icon: "02",
    title: "A clear API contract",
    description:
      "OpenAPI-first documentation gives developers a discoverable contract and a reliable place to understand endpoints and payloads.",
  },
  {
    icon: "03",
    title: "Operational visibility",
    description:
      "Health, readiness and Prometheus-compatible metrics provide the foundation for monitoring latency, traffic and service health.",
  },
  {
    icon: "04",
    title: "Security at the edge",
    description:
      "Designed to sit behind Nginx, TLS and rate controls, with private metrics and explicit boundaries around administrative access.",
  },
  {
    icon: "05",
    title: "PostgreSQL foundation",
    description:
      "Transactional storage, versioned migrations and a bounded connection pool keep data access straightforward and maintainable.",
  },
  {
    icon: "06",
    title: "Built to evolve",
    description:
      "A modular roadmap makes room for secure admin sessions, audit events, richer observability and future role-based access.",
  },
];

export default function Home() {
  return (
    <main>
      <section className="hero">
        <div className="container hero-grid">
          <div>
            <div className="eyebrow"><span className="eyebrow-dot" /> API PLATFORM · OPEN FOUNDATION</div>
            <h1>APIs should be <span>simple.</span><br />Operations should not.</h1>
            <p className="hero-copy">
              A resource-efficient API platform for teams that value predictable performance,
              clear contracts and practical operational control. Built on Rust, Axum and PostgreSQL.
            </p>
            <div className="hero-actions">
              <a className="button button-primary" href="/docs/">Explore documentation <span>↗</span></a>
              <a className="button button-quiet" href="/docs/getting-started/">Get started <span>→</span></a>
            </div>
            <p className="hero-note">Open foundation · Self-hostable · Developer and internal use</p>
          </div>
          <div className="terminal" aria-label="Example API request">
            <div className="terminal-top">
              <div className="terminal-dots"><i /><i /><i /></div>
              <span>REQUEST / RESPONSE</span>
              <span>HTTP</span>
            </div>
            <div className="terminal-body">
              <div className="comment"># Check service readiness</div>
              <div><span className="command">GET</span> /ready</div>
              <br />
              <div className="success">HTTP/1.1 200 OK</div>
              <div>{"{"}</div>
              <div>&nbsp;&nbsp;<span className="key">"status"</span>: <span className="success">"ready"</span>,</div>
              <div>&nbsp;&nbsp;<span className="key">"database"</span>: <span className="success">"ok"</span></div>
              <div>{"}"}</div>
              <br />
              <div className="comment"># Authenticated resource request</div>
              <div><span className="command">GET</span> /api/v1/resources</div>
              <div><span className="comment">Authorization: Bearer $API_TOKEN</span></div>
            </div>
            <div className="terminal-footer">RUST · AXUM · POSTGRESQL · OPENAPI 3.1</div>
          </div>
        </div>
      </section>

      <section className="trust-strip">
        <div className="container trust-inner">
          <span className="trust-label">The foundation</span>
          <div className="stack-items"><span>Rust</span><span>Axum</span><span>PostgreSQL</span><span>Next.js</span><span>OpenAPI</span></div>
        </div>
      </section>

      <section className="section" id="features">
        <div className="container">
          <div className="section-heading">
            <div className="eyebrow">BUILT FOR REAL OPERATIONS</div>
            <h2>Small surface area.<br />Strong foundations.</h2>
            <p>Everything starts with a dependable API core, then grows into the tools developers and operators actually need.</p>
          </div>
          <div className="feature-grid">
            {features.map((feature) => (
              <article className="feature-card" key={feature.title}>
                <div className="feature-icon">{feature.icon}</div>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section architecture">
        <div className="container">
          <div className="section-heading">
            <div className="eyebrow">SYSTEM OVERVIEW</div>
            <h2>A straightforward path<br />from request to data.</h2>
            <p>Keep public traffic, application logic, persistence and private operational telemetry in clearly defined layers.</p>
          </div>
          <div className="architecture-flow">
            <div className="arch-node"><small>01 / EDGE</small><strong>Client &amp; Edge</strong><span>DNS · CDN · DDoS controls</span></div>
            <div className="arch-node"><small>02 / GATEWAY</small><strong>Nginx</strong><span>TLS · limits · routing</span></div>
            <div className="arch-node"><small>03 / CORE</small><strong>Rust / Axum</strong><span>API · validation · auth</span></div>
            <div className="arch-node"><small>04 / DATA</small><strong>PostgreSQL</strong><span>Storage · migrations</span></div>
            <div className="arch-node"><small>05 / OPS</small><strong>Observability</strong><span>Metrics · logs · alerts</span></div>
          </div>
          <p className="arch-note">Metrics and administrative interfaces are intended for authenticated or private access—not direct public exposure.</p>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="cta-panel">
            <div>
              <h2>Build on a foundation you can understand.</h2>
              <p>Start with the quickstart, inspect the API contract and shape the platform around your workload.</p>
            </div>
            <a className="button button-primary" href="/docs/getting-started/">Read the quickstart <span>→</span></a>
          </div>
        </div>
      </section>
    </main>
  );
}
