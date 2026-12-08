import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Getting started",
  description: "Configure and run the public API and private Admin listener locally.",
};

export default function GettingStartedPage() {
  return (
    <main className="container docs-layout">
      <aside className="docs-sidebar" aria-label="Documentation navigation">
        <small>GET STARTED</small>
        <a href="/docs/">Introduction</a>
        <a className="active" href="/docs/getting-started/">Quickstart</a>
        <small>DEVELOPERS</small>
        <a href="/docs/api-reference/">API reference</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/authentication.md">Authentication ↗</a>
        <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/resources.md">Resource management ↗</a>
        <small>OPERATIONS</small>
        <a href="/docs/architecture/">Architecture</a>
        <a href="/docs/security/">Security model</a>
      </aside>
      <article className="docs-content">
        <div className="eyebrow">GET STARTED / QUICKSTART</div>
        <h1>Run the platform locally.</h1>
        <p className="docs-lead">The Rust process starts two loopback listeners: a public API on port <code>8080</code> and a private Admin API on port <code>8082</code>. Nginx status uses port <code>8081</code> and is unrelated to the Rust service.</p>
        <h2>Prerequisites</h2>
        <ul>
          <li>Rust stable with Rust 2024 edition support.</li>
          <li>PostgreSQL 16 or later and a dedicated application database role.</li>
          <li>Node.js and npm for the Next.js frontend.</li>
          <li>Git and a terminal with environment-variable support.</li>
        </ul>
        <h2>1. Clone the repository</h2>
        <pre className="code-block">{`git clone https://github.com/ninjaarara/lightweight-api.git
cd lightweight-api`}</pre>
        <h2>2. Configure the backend</h2>
        <p>Create the PostgreSQL database and role, then copy the example environment file. Set unique secrets; do not use the example values in a real environment.</p>
        <pre className="code-block">{`cp .env.example .env

# Required backend values
DATABASE_URL=postgres://lightweight_api:...@127.0.0.1:5432/lightweight_api
ADMIN_API_TOKEN=<random-secret-at-least-32-characters>
ADMIN_USERNAME=admin
ADMIN_PASSWORD=<unique-password-at-least-12-characters>

# Keep both Rust listeners private
APP_HOST=127.0.0.1
APP_PORT=8080
ADMIN_APP_HOST=127.0.0.1
ADMIN_APP_PORT=8082

# Local HTTP only; use true behind HTTPS
COOKIE_SECURE=false`}</pre>
        <div className="callout"><strong>Bootstrap behavior:</strong> the first administrator is provisioned only when the administrator table is empty. Store the bootstrap password securely and remove it from the runtime environment after initial provisioning where your deployment process allows.</div>
        <h2>3. Start the Rust service</h2>
        <pre className="code-block">{`# Run from the repository root after replacing the example values:
set -a
. ./.env
set +a

cd backend
cargo run`}</pre>
        <p>Database migrations run at startup. The process fails to start if either Rust listener is configured on a non-loopback interface.</p>
        <h2>4. Verify the public API</h2>
        <pre className="code-block">{`curl http://127.0.0.1:8080/health
curl http://127.0.0.1:8080/ready
curl http://127.0.0.1:8080/api/v1`}</pre>
        <p>Health and readiness do not require authentication. The API identity route returns the service name, package version and API version.</p>
        <h2>5. Configure the Admin web application</h2>
        <p>Configure the Next.js server with the private listener URL and the same server-side bootstrap Bearer secret. Never prefix the token with <code>NEXT_PUBLIC_</code>.</p>
        <pre className="code-block">{`# Use a second terminal from the repository root:
cd frontend
npm install

export API_INTERNAL_URL=http://127.0.0.1:8082
export ADMIN_API_TOKEN="<same-server-side-token>"
npm run dev`}</pre>
        <p>Open <code>http://localhost:3000/admin/login/</code>. The browser communicates only with the same-origin <code>/api/admin/*</code> BFF. It must never call port <code>8082</code> directly.</p>
        <h2>6. Explore the API</h2>
        <p>Use the <a href="/docs/api-reference/">API reference</a> for the public Melolo endpoints and Admin BFF contract. The machine-readable definitions are available as the <a href="https://github.com/ninjaarara/lightweight-api/blob/main/shared/openapi/openapi.yaml">Public OpenAPI document ↗</a> and the separately maintained <a href="https://github.com/ninjaarara/lightweight-api/blob/main/shared/openapi/internal-admin.openapi.yaml">Private Admin OpenAPI document ↗</a>.</p>
        <div className="docs-next-step">
          <div><strong>Before production</strong><p>Configure TLS, firewall boundaries, monitoring exporters and encrypted backups.</p></div>
          <a className="button button-primary" href="/docs/security/">Review security <span>→</span></a>
        </div>
      </article>
    </main>
  );
}
