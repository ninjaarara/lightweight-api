import type { Metadata } from "next";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards, Card } from "fumadocs-ui/components/card";
import { ArchitectureDiagram } from "../../../components/architecture-diagram";

export const metadata: Metadata = {
  title: "Platform Architecture",
  description:
    "High-level request lifecycle, API design principles, and reliability architecture of Lightweight API.",
};

const toc = [
  { title: "Request Topology", url: "#topology", depth: 2 },
  { title: "Core Design Principles", url: "#principles", depth: 2 },
  { title: "Request Lifecycle", url: "#lifecycle", depth: 2 },
];

const layers = [
  {
    number: "01",
    title: "Edge TLS & Traffic Protection",
    badge: "HTTPS · Rate Limits",
    detail:
      "All public traffic enters over encrypted HTTPS with edge rate limiting and malformed request filtering before reaching the API core.",
  },
  {
    number: "02",
    title: "Bearer Auth & Access Policy",
    badge: "Managed API Keys",
    detail:
      "When API key enforcement is active, requests are validated against hashed credentials at the gateway boundary with instant key revocation support.",
  },
  {
    number: "03",
    title: "Unified Async API Core",
    badge: "Versioned /api/v1/*",
    detail:
      "High-concurrency async workers resolve catalog, search, chapter, and media requests while normalizing payloads into consistent JSON structures.",
  },
  {
    number: "04",
    title: "Range-Enabled Media Delivery",
    badge: "MP4 · HLS · Galleries",
    detail:
      "Supports HTTP 206 Partial Content byte-range streaming for smooth seeking, adaptive HLS playlists, and ordered comic image arrays.",
  },
];

export default function ArchitecturePage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>Platform Architecture</DocsTitle>
      <DocsDescription>
        A high-level overview of how Lightweight API routes, authenticates, normalizes, and streams media across 33+ integrated services.
      </DocsDescription>
      <DocsBody>
        {/* Top Highlights Strip */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-fd-border bg-fd-card p-4">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-fd-muted-foreground">
              API Contract
            </div>
            <div className="mt-1 text-base font-bold text-fd-foreground">Versioned v1</div>
            <div className="mt-0.5 text-xs text-fd-muted-foreground">Consistent JSON &amp; OpenAPI 3.1</div>
          </div>
          <div className="rounded-xl border border-fd-border bg-fd-card p-4">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-fd-muted-foreground">
              Concurrency
            </div>
            <div className="mt-1 text-base font-bold text-fd-foreground">Async Core</div>
            <div className="mt-0.5 text-xs text-fd-muted-foreground">Low-overhead concurrent I/O</div>
          </div>
          <div className="rounded-xl border border-fd-border bg-fd-card p-4">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-fd-muted-foreground">
              Media Playback
            </div>
            <div className="mt-1 text-base font-bold text-fd-foreground">HTTP Range</div>
            <div className="mt-0.5 text-xs text-fd-muted-foreground">206 Partial Content seeking</div>
          </div>
          <div className="rounded-xl border border-fd-border bg-fd-card p-4">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-fd-muted-foreground">
              Control Plane
            </div>
            <div className="mt-1 text-base font-bold text-fd-foreground">Isolated</div>
            <div className="mt-0.5 text-xs text-fd-muted-foreground">Separated from public API</div>
          </div>
        </div>

        <h2 id="topology">Request Topology</h2>
        <p>
          Select a request pattern below to inspect how public API traffic, video streams, and Bearer authentication flow through the platform:
        </p>
        <ArchitectureDiagram />

        <h2 id="principles">Core Design Principles</h2>
        <div className="my-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-fd-border bg-fd-card p-5">
            <h3 className="!mt-0 !mb-2 text-base font-semibold text-fd-foreground">
              Predictable REST Conventions
            </h3>
            <p className="text-xs leading-relaxed text-fd-muted-foreground">
              Every service follows the same URL pattern (<code>/api/v1/&lt;service&gt;/*</code>), standardized query parameters (<code>q</code>, <code>page</code>, <code>language</code>), and clear HTTP status codes.
            </p>
          </div>

          <div className="rounded-xl border border-fd-border bg-fd-card p-5">
            <h3 className="!mt-0 !mb-2 text-base font-semibold text-fd-foreground">
              Strict Surface Separation
            </h3>
            <p className="text-xs leading-relaxed text-fd-muted-foreground">
              Public API endpoints are strictly separated from administrative management controls, ensuring consumer traffic only interacts with documented public routes.
            </p>
          </div>
        </div>

        <h2 id="lifecycle">Request Lifecycle</h2>
        <div className="space-y-3">
          {layers.map((layer) => (
            <div key={layer.number} className="docs-endpoint-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="docs-endpoint-heading !mb-0">
                  <span className="method-chip method-get">{layer.number}</span>
                  <strong>{layer.title}</strong>
                </div>
                <span className="font-mono text-[11px] text-fd-muted-foreground">
                  {layer.badge}
                </span>
              </div>
              <p className="mt-2">{layer.detail}</p>
            </div>
          ))}
        </div>

        <Callout title="Built for Reliability">
          Public endpoints are stateless and designed for clean horizontal scaling behind HTTPS edge proxies, with consistent JSON error envelopes when an upstream media provider is temporarily unavailable.
        </Callout>

        <Cards>
          <Card
            title="Security & Authentication"
            description="Best practices for Bearer API keys, HTTPS transport, and credential rotation."
            href="/docs/security"
          />
          <Card
            title="API Reference & Playground"
            description="Test live /api/v1/* endpoints, MP4/HLS streams, and comic galleries directly in your browser."
            href="/docs/api-reference"
          />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
