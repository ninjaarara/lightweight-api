"use client";

import { useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  Cpu,
  Globe,
  KeyRound,
  Layers,
  Radio,
  ShieldCheck,
} from "lucide-react";

type FlowId = "api" | "stream" | "auth";

interface FlowSpec {
  id: FlowId;
  label: string;
  badge: string;
  summary: string;
  activeNodes: string[];
  hops: {
    step: string;
    from: string;
    to: string;
    detail: string;
  }[];
}

const FLOWS: FlowSpec[] = [
  {
    id: "api",
    label: "REST API Request",
    badge: "GET /api/v1/*",
    summary:
      "Client applications call versioned /api/v1/* routes over HTTPS and receive normalized JSON responses across all 33+ integrated services.",
    activeNodes: ["edge", "gateway", "normalizer", "services"],
    hops: [
      {
        step: "01",
        from: "Client / SDK",
        to: "Edge TLS Gateway",
        detail: "Encrypted HTTPS transport with automatic rate limiting and request validation.",
      },
      {
        step: "02",
        from: "Edge Gateway",
        to: "Unified API Core",
        detail: "Routes the request to the target Drama, Comic, Novel, or Downloader module.",
      },
      {
        step: "03",
        from: "Unified API Core",
        to: "Normalized JSON",
        detail: "Returns predictable fields, pagination metadata, and consistent error codes.",
      },
    ],
  },
  {
    id: "stream",
    label: "Media Range Stream",
    badge: "HTTP 206 Partial Content",
    summary:
      "Video playback requests forward HTTP Range headers through the streaming proxy for instant seeking without buffering entire files.",
    activeNodes: ["edge", "gateway", "stream-proxy", "services"],
    hops: [
      {
        step: "01",
        from: "Video Player",
        to: "Edge TLS Gateway",
        detail: "Requests byte ranges (e.g. Range: bytes=0-1048575) with Bearer authentication.",
      },
      {
        step: "02",
        from: "Streaming Proxy",
        to: "Media Delivery",
        detail: "Streams media chunks with low memory overhead and required playback headers.",
      },
      {
        step: "03",
        from: "Streaming Proxy",
        to: "Video Player",
        detail: "Responds with 206 Partial Content, Content-Range, and Accept-Ranges headers.",
      },
    ],
  },
  {
    id: "auth",
    label: "Bearer Key Verification",
    badge: "Authorization: Bearer",
    summary:
      "Protected endpoints verify API keys at the gateway boundary using hashed credential checks before executing service handlers.",
    activeNodes: ["edge", "auth-guard", "gateway"],
    hops: [
      {
        step: "01",
        from: "Client App",
        to: "Edge TLS Gateway",
        detail: "Attaches Authorization: Bearer <token> over encrypted HTTPS.",
      },
      {
        step: "02",
        from: "Auth Guard",
        to: "Credential Store",
        detail: "Validates active key status against one-way hashed key records.",
      },
      {
        step: "03",
        from: "Auth Guard",
        to: "Unified API Core",
        detail: "Allows authorized traffic through or rejects invalid tokens with HTTP 401.",
      },
    ],
  },
];

export function ArchitectureDiagram() {
  const [flowId, setFlowId] = useState<FlowId>("api");
  const flow = FLOWS.find((f) => f.id === flowId) ?? FLOWS[0];

  const isActive = (node: string) => flow.activeNodes.includes(node);

  const nodeClass = (node: string) =>
    `rounded-xl border p-4 transition-all duration-200 ${
      isActive(node)
        ? "border-fd-primary bg-fd-card shadow-sm ring-1 ring-fd-primary/35"
        : "border-fd-border bg-fd-background/70 opacity-80"
    }`;

  return (
    <div className="my-6 rounded-2xl border border-fd-border bg-fd-card/50 p-4 sm:p-6">
      {/* Interactive Flow Selector */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-fd-border pb-4">
        <div>
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-fd-muted-foreground">
            Interactive Topology
          </div>
          <div className="mt-0.5 text-sm font-semibold text-fd-foreground">
            Explore Public Request Flows
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Select architecture flow">
          {FLOWS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={flowId === f.id}
              onClick={() => setFlowId(f.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                flowId === f.id
                  ? "border-fd-primary bg-fd-primary text-fd-primary-foreground"
                  : "border-fd-border bg-fd-background text-fd-muted-foreground hover:text-fd-foreground"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Active Flow Banner */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-fd-border bg-fd-secondary/60 px-4 py-3 text-xs">
        <span className="text-fd-foreground">{flow.summary}</span>
        <code className="shrink-0 rounded-md border border-fd-border bg-fd-background px-2 py-0.5 font-mono text-[11px] text-fd-foreground">
          {flow.badge}
        </code>
      </div>

      {/* Visual System Topology Grid */}
      <div className="space-y-4">
        {/* Tier 1: Edge */}
        <div className={nodeClass("edge")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-fd-border bg-fd-secondary text-fd-foreground">
                <Globe className="h-4 w-4" />
              </span>
              <div>
                <div className="text-sm font-semibold text-fd-foreground">
                  Edge TLS &amp; Rate-Limiting Gateway
                </div>
                <div className="font-mono text-[11px] text-fd-muted-foreground">
                  HTTPS / TLS · DDoS Protection · Request Filtering
                </div>
              </div>
            </div>
            <span className="rounded-full border border-fd-border bg-fd-secondary px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-fd-muted-foreground">
              Public Entry
            </span>
          </div>
        </div>

        <div className="flex justify-center text-fd-muted-foreground/60">
          <ArrowDown className="h-4 w-4" />
        </div>

        {/* Tier 2: Core Processing */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className={nodeClass("auth-guard")}>
            <div className="mb-2 flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-fd-foreground" />
              <span className="text-sm font-semibold text-fd-foreground">Auth &amp; Policy Guard</span>
            </div>
            <div className="font-mono text-[11px] text-fd-muted-foreground">Bearer Token Verification</div>
            <p className="mt-2 text-xs leading-relaxed text-fd-muted-foreground">
              Validates active API keys and enforces access policies before routing to content modules.
            </p>
          </div>

          <div className={nodeClass("gateway")}>
            <div className="mb-2 flex items-center gap-2">
              <Cpu className="h-4 w-4 text-fd-foreground" />
              <span className="text-sm font-semibold text-fd-foreground">Unified API Core</span>
            </div>
            <div className="font-mono text-[11px] text-fd-muted-foreground">Versioned /api/v1/*</div>
            <p className="mt-2 text-xs leading-relaxed text-fd-muted-foreground">
              High-concurrency async router executing 100+ endpoints with predictable JSON schemas.
            </p>
          </div>

          <div className={nodeClass("stream-proxy")}>
            <div className="mb-2 flex items-center gap-2">
              <Layers className="h-4 w-4 text-fd-foreground" />
              <span className="text-sm font-semibold text-fd-foreground">Range Streaming Proxy</span>
            </div>
            <div className="font-mono text-[11px] text-fd-muted-foreground">MP4 / HLS · HTTP 206</div>
            <p className="mt-2 text-xs leading-relaxed text-fd-muted-foreground">
              Forwards byte-range requests for instant video seeking and adaptive playback compatibility.
            </p>
          </div>
        </div>

        <div className="flex justify-center text-fd-muted-foreground/60">
          <ArrowDown className="h-4 w-4" />
        </div>

        {/* Tier 3: Normalization & Services */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className={nodeClass("normalizer")}>
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-fd-foreground" />
                <span className="text-sm font-semibold text-fd-foreground">Response Normalizer</span>
              </div>
              <span className="font-mono text-[10px] text-fd-muted-foreground">OpenAPI 3.1</span>
            </div>
            <p className="text-xs leading-relaxed text-fd-muted-foreground">
              Standardizes metadata, pagination, language localization, and error envelopes across every service.
            </p>
          </div>

          <div className={nodeClass("services")}>
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-fd-foreground" />
                <span className="text-sm font-semibold text-fd-foreground">33+ Integrated Services</span>
              </div>
              <span className="font-mono text-[10px] text-fd-muted-foreground">Drama · Komik · Media</span>
            </div>
            <p className="text-xs leading-relaxed text-fd-muted-foreground">
              Unified catalog spanning 9 Drama services, 5 Indonesian Comic catalogs, Web Novels, and 19 Downloaders.
            </p>
          </div>
        </div>
      </div>

      {/* Step-by-step Hop Trace */}
      <div className="mt-6 border-t border-fd-border pt-5">
        <div className="mb-3 flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-fd-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5" />
          Request Flow — {flow.label}
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {flow.hops.map((hop) => (
            <div
              key={hop.step}
              className="rounded-xl border border-fd-border bg-fd-background p-4"
            >
              <div className="flex items-center gap-2 font-mono text-[11px] text-fd-muted-foreground">
                <span className="inline-flex h-5 items-center rounded bg-fd-secondary px-1.5 font-semibold text-fd-foreground">
                  {hop.step}
                </span>
                <span>{hop.from}</span>
              </div>
              <div className="mt-1.5 flex items-center gap-1.5 font-mono text-xs font-semibold text-fd-foreground">
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-fd-muted-foreground" />
                <span>{hop.to}</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-fd-muted-foreground">{hop.detail}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
