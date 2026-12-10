import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Getting started",
  description: "Make your first authenticated request to Lightweight API.",
};

const baseUrl = "https://api.suraweb.tech";

export default function GettingStartedPage() {
  return (
    <main className="docs-page">
      <div className="container docs-shell">
        <aside className="docs-sidebar" aria-label="Documentation navigation">
          <small>DOCUMENTATION</small>
          <a href="/docs/">Overview</a>
          <a className="active" href="/docs/getting-started/">Getting started</a>
          <small>API SERVICES</small>
          <a href="/docs/services/">All services</a>
          <a href="/docs/services/melolo/">Melolo API</a>
          <a href="/docs/services/mydrama/">MyDrama API</a>
          <a href="/docs/services/pinedrama/">PineDrama API</a>
          <small>REFERENCE</small>
          <a href="/docs/api-reference/">API reference</a>
          <a href="/docs/changelog/">Changelog</a>
        </aside>
        <article className="docs-content">
          <div className="eyebrow">DOCUMENTATION / GETTING STARTED</div>
          <h1>Make your first request.</h1>
          <p className="docs-lead">Use the API base URL, include your Bearer credential, and call a service endpoint. This guide is written for API consumers—not for deploying the platform source code.</p>
          <h2>1. API base URL</h2>
          <div className="docs-inline-value"><span>Production</span><code>{baseUrl}</code></div>
          <p>All service endpoints are versioned under <code>/api/v1</code>. For example, the Melolo search endpoint is <code>/api/v1/melolo/search</code>.</p>
          <h2>2. Authentication</h2>
          <p>Protected endpoints expect a Bearer credential in the HTTP Authorization header.</p>
          <pre className="code-block">{`Authorization: Bearer YOUR_API_TOKEN`}</pre>
          <div className="docs-callout docs-callout-info"><strong>Get a consumer API key</strong><span>When API-key enforcement is enabled, request a managed key from the administrator through Admin → API Security. The key secret is shown only once after creation or rotation. Never use or share the private administrator bootstrap token with API consumers.</span></div>
          <h2>3. Your first request</h2>
          <p>Check the API identity endpoint. It does not require authentication.</p>
          <pre className="code-block">{`curl -i ${baseUrl}/api/v1`}</pre>
          <p>Then request Melolo genres using an authorized service credential:</p>
          <pre className="code-block">{`curl -i \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Accept: application/json" \\
  ${baseUrl}/api/v1/melolo/genres?language=id`}</pre>
          <h2>4. Search a service catalog</h2>
          <pre className="code-block">{`curl -G "${baseUrl}/api/v1/melolo/search" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Accept: application/json" \\
  --data-urlencode "q=drama" \\
  --data-urlencode "limit=10" \\
  --data-urlencode "offset=0"`}</pre>
          <h2>5. Handle responses</h2>
          <div className="docs-status-list">
            <div><code>200</code><span>Request succeeded.</span></div>
            <div><code>400</code><span>Invalid query, identifier or request parameter.</span></div>
            <div><code>401</code><span>Missing or invalid Bearer credential.</span></div>
            <div><code>404</code><span>Requested series, episode or content was not found.</span></div>
            <div><code>416</code><span>Requested video byte range is not satisfiable.</span></div>
            <div><code>502</code><span>Upstream content service failed or returned an invalid response.</span></div>
          </div>
          <h2>Next step</h2>
          <a className="docs-next-link" href="/docs/services/melolo/"><span><small>SERVICE GUIDE</small><strong>Explore the Melolo API</strong><span>Endpoints, parameters, streaming and examples.</span></span><b>→</b></a>
        </article>
      </div>
    </main>
  );
}
