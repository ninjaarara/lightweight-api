import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Getting started",
  description: "Run Lightweight API locally with Rust and PostgreSQL.",
};

export default function GettingStartedPage() {
  return (
    <main className="container docs-layout">
      <aside className="docs-sidebar" aria-label="Documentation navigation">
        <small>GET STARTED</small>
        <a href="/docs/">Introduction</a>
        <a className="active" href="/docs/getting-started/">Quickstart</a>
        <small>API</small>
        <a href="/docs/api-reference/">API reference</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/authentication.md">Authentication ↗</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/resources.md">Resources ↗</a>
      </aside>
      <article className="docs-content">
        <div className="eyebrow">GET STARTED / QUICKSTART</div>
        <h1>Run it locally.</h1>
        <p>Start the Rust API against a PostgreSQL database. The service listens on <code>127.0.0.1:8080</code> by default.</p>
        <h2>Prerequisites</h2>
        <ul>
          <li>Stable Rust toolchain (edition 2024 support).</li>
          <li>PostgreSQL 16 or later.</li>
          <li>Git and a terminal with environment-variable support.</li>
        </ul>
        <h2>1. Clone the repository</h2>
        <pre className="code-block">{`git clone https://github.com/ninjaarara/lightweight-api.git
cd lightweight-api`}</pre>
        <h2>2. Configure the environment</h2>
        <p>Create a database and a dedicated application role. Copy the example environment file and replace the database URL and administrator token with private values.</p>
        <pre className="code-block">{`cp .env.example .env
# Edit .env:
DATABASE_URL=postgres://lightweight_api:...@127.0.0.1:5432/lightweight_api
ADMIN_API_TOKEN=<generate-a-random-secret-of-32-or-more-characters>`}</pre>
        <div className="callout">Never commit <code>.env</code>, expose the bootstrap token in frontend code, or send it in a URL. The current token is a single-admin bootstrap mechanism—not a multi-user identity system.</div>
        <h2>3. Start the API</h2>
        <pre className="code-block">{`cd backend
# Export variables from your protected environment file first.
cargo run`}</pre>
        <p>Database migrations are applied by the service during startup. Keep the API bound to loopback and place it behind a TLS-terminating reverse proxy for remote access.</p>
        <h2>4. Verify service readiness</h2>
        <pre className="code-block">{`curl http://127.0.0.1:8080/health
curl http://127.0.0.1:8080/ready`}</pre>
        <h2>5. Make an authenticated API request</h2>
        <pre className="code-block">{`curl http://127.0.0.1:8080/api/v1/resources \\
  -H "Authorization: Bearer $ADMIN_API_TOKEN"`}</pre>
        <h2>Next steps</h2>
        <p>Read the <a href="/docs/api-reference/">API reference</a>, review <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/authentication.md">authentication guidance</a>, and inspect the <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/architecture/overview.md">architecture overview</a>.</p>
      </article>
    </main>
  );
}
