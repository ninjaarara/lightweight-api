const features = [
  {
    icon: "01",
    title: "Lean Rust core",
    description:
      "A focused Axum service with bounded PostgreSQL connections, predictable request handling and a deliberately small runtime footprint.",
  },
  {
    icon: "02",
    title: "Contract-first API",
    description:
      "A dedicated public OpenAPI contract keeps product-facing endpoints clear, versioned and separate from private administration.",
  },
  {
    icon: "03",
    title: "Operational visibility",
    description:
      "Prometheus metrics, request latency, in-flight traffic and host telemetry give operators a foundation for observing the service.",
  },
  {
    icon: "04",
    title: "Isolated administration",
    description:
      "A same-origin Next.js BFF fronts a loopback-only Rust Admin API, with session validation, CSRF protection and server-side credentials.",
  },
  {
    icon: "05",
    title: "PostgreSQL foundation",
    description:
      "Versioned migrations, transactional resource workflows and atomic audit events keep persistence consistent and maintainable.",
  },
  {
    icon: "06",
    title: "Operator control plane",
    description:
      "A private dashboard brings resource management, administrator sessions, audit history and live application monitoring together.",
  },
];

export default function Home() {
  return (
    <main>
      <section className="hero">
        <div className="container hero-grid">
          <div>
            <div className="eyebrow"><span className="eyebrow-dot" /> API PLATFORM · RUST POWERED</div>
            <h1>Build APIs.<br /><span>Operate with clarity.</span></h1>
            <p className="hero-copy">
              A resource-efficient API platform with a clear public contract, a separately protected
              administration plane and the operational visibility needed to run services confidently.
            </p>
            <div className="hero-actions">
              <a className="button button-primary" href="/docs/">Explore documentation <span>↗</span></a>
              <a className="button button-quiet" href="/docs/getting-started/">Get started <span>→</span></a>
            </div>
            <p className="hero-note">Rust · Axum · PostgreSQL · Next.js · Self-hostable</p>
          </div>
          <div className="terminal" aria-label="Example public API request">
            <div className="terminal-top">
              <div className="terminal-dots"><i /><i /><i /></div>
              <span>PUBLIC API / RESPONSE</span>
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
              <div className="comment"># Public API identity</div>
              <div><span className="command">GET</span> /api/v1</div>
              <div className="comment"># Admin operations use a separate private listener.</div>
            </div>
            <div className="terminal-footer">RUST · AXUM · POSTGRESQL · OPENAPI 3.1</div>
          </div>
        </div>
      </section>

      <section className="trust-strip">
        <div className="container trust-inner">
          <span className="trust-label">Technology foundation</span>
          <div className="stack-items"><span>Rust</span><span>Axum</span><span>PostgreSQL</span><span>Next.js</span><span>OpenAPI</span><span>Prometheus</span></div>
        </div>
      </section>

      <section className="section" id="features">
        <div className="container">
          <div className="section-heading">
            <div className="eyebrow">BUILT FOR DEVELOPMENT AND OPERATIONS</div>
            <h2>A dependable core.<br />A deliberate control plane.</h2>
            <p>Keep product traffic, administrator access, persistence and infrastructure telemetry in clearly defined boundaries.</p>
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
            <h2>Separate concerns.<br />Protect the boundaries.</h2>
            <p>Public API consumers never need access to the administrator control plane or its credentials.</p>
          </div>
          <div className="architecture-flow">
            <div className="arch-node"><small>01 / EDGE</small><strong>Client &amp; Edge</strong><span>DNS · CDN · DDoS controls</span></div>
            <div className="arch-node"><small>02 / GATEWAY</small><strong>Nginx</strong><span>TLS · limits · routing</span></div>
            <div className="arch-node"><small>03 / WEB</small><strong>Next.js BFF</strong><span>Admin session · CSRF</span></div>
            <div className="arch-node"><small>04 / CORE</small><strong>Rust / Axum</strong><span>Public API · Private Admin</span></div>
            <div className="arch-node"><small>05 / DATA</small><strong>PostgreSQL</strong><span>Storage · migrations · audit</span></div>
            <div className="arch-node"><small>06 / OPS</small><strong>Observability</strong><span>Metrics · logs · alerts</span></div>
          </div>
          <p className="arch-note">Public Rust API: loopback port 8080. Private Admin API: loopback port 8082. Neither listener is intended to bind directly to a public interface.</p>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="cta-panel">
            <div>
              <h2>Start with a platform you can understand.</h2>
              <p>Follow the quickstart, inspect the public contract and learn how the private control plane is protected.</p>
            </div>
            <a className="button button-primary" href="/docs/getting-started/">Read the quickstart <span>→</span></a>
          </div>
        </div>
      </section>
    </main>
  );
}
