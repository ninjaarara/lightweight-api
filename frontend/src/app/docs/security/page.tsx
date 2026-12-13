import type { Metadata } from "next";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards, Card } from "fumadocs-ui/components/card";

export const metadata: Metadata = {
  title: "Security & Auth",
  description: "API authentication, transport encryption, key hygiene, and platform safeguards.",
};

const controls = [
  {
    title: "Encrypted Transport (HTTPS / TLS)",
    detail: "All production API requests and Bearer credentials must be transmitted exclusively over HTTPS.",
  },
  {
    title: "Managed Bearer API Keys",
    detail: "Consumer keys are stored using one-way cryptographic hashes. Full secrets are displayed only once at creation and can be rotated or revoked at any time.",
  },
  {
    title: "Isolated Control Plane",
    detail: "Administrative key management and audit controls are isolated from the public /api/v1/* surface.",
  },
  {
    title: "Rate Limiting & Abuse Protection",
    detail: "Edge throttling and request validation protect service availability against traffic spikes and malformed queries.",
  },
];

const toc = [
  { title: "Platform Safeguards", url: "#safeguards", depth: 2 },
  { title: "Consumer Best Practices", url: "#best-practices", depth: 2 },
];

export default function SecurityPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>Security &amp; Authentication</DocsTitle>
      <DocsDescription>
        How Lightweight API protects API traffic and how to keep your Bearer credentials secure in client and server applications.
      </DocsDescription>
      <DocsBody>
        <h2 id="safeguards">Platform Safeguards</h2>
        <div className="space-y-3">
          {controls.map((c, idx) => (
            <div key={c.title} className="docs-endpoint-card">
              <div className="docs-endpoint-heading">
                <span className="method-chip method-get">{String(idx + 1).padStart(2, "0")}</span>
                <strong>{c.title}</strong>
              </div>
              <p>{c.detail}</p>
            </div>
          ))}
        </div>

        <h2 id="best-practices">Consumer Best Practices</h2>
        <ul>
          <li>Always send credentials via the <code>Authorization: Bearer &lt;token&gt;</code> header — never pass API keys in query strings or URLs.</li>
          <li>Store API keys in server-side environment variables and proxy requests through your backend rather than exposing keys in public browser bundles.</li>
          <li>Never commit live tokens to Git repositories, logs, or issue trackers.</li>
          <li>Rotate credentials immediately if a key is suspected to be leaked.</li>
        </ul>

        <Callout title="Key Rotation">
          Need a new key or want to revoke an old credential? Issue a fresh key first, deploy it to your services, then revoke the previous key for zero-downtime rotation.
        </Callout>

        <Cards>
          <Card
            title="Getting Started"
            description="Send your first authenticated request to /api/v1/*."
            href="/docs/getting-started"
          />
          <Card
            title="Platform Architecture"
            description="Explore the high-level request flow and streaming topology."
            href="/docs/architecture"
          />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
