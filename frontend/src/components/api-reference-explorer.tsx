"use client";

import { useMemo, useState } from "react";
import {
  ApiPlayground,
  PLAYGROUND_ENDPOINTS,
  SERVICE_GROUPS,
  type EndpointId,
  type ServiceGroup,
} from "./api-playground";

const BASE_URL = "https://api.suraweb.tech";

export function ApiReferenceExplorer() {
  const [selectedEndpointId, setSelectedEndpointId] = useState<EndpointId>("dramaboxHome");
  const [serviceFilter, setServiceFilter] = useState<"All" | ServiceGroup>("All");
  const [searchTerm, setSearchTerm] = useState("");
  const [copiedKey, setCopiedKey] = useState("");

  const filteredEndpoints = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return PLAYGROUND_ENDPOINTS.filter((ep) => {
      if (serviceFilter !== "All" && ep.service !== serviceFilter) return false;
      if (!q) return true;
      return (
        ep.path.toLowerCase().includes(q) ||
        ep.label.toLowerCase().includes(q) ||
        ep.service.toLowerCase().includes(q) ||
        ep.hint.toLowerCase().includes(q)
      );
    });
  }, [serviceFilter, searchTerm]);

  async function handleCopy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(""), 1500);
    } catch { /* ignore */ }
  }

  function handleTry(id: EndpointId) {
    setSelectedEndpointId(id);
    const el = document.getElementById("playground");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <>
      <div className="ref-stat-strip">
        <div className="ref-stat-card">
          <small>INTEGRATED SERVICES</small>
          <strong>{SERVICE_GROUPS.length - 1} Services</strong>
        </div>
        <div className="ref-stat-card">
          <small>PUBLIC ENDPOINTS</small>
          <strong>{PLAYGROUND_ENDPOINTS.length} Routes</strong>
        </div>
        <div className="ref-stat-card ref-stat-url">
          <small>PRODUCTION BASE URL</small>
          <div className="ref-stat-url-row">
            <code>{BASE_URL}</code>
            <button type="button" className="ref-mini-btn" onClick={() => handleCopy("base", BASE_URL)}>
              {copiedKey === "base" ? "Copied ✓" : "Copy"}
            </button>
          </div>
        </div>
      </div>

      <ApiPlayground
        selectedEndpointId={selectedEndpointId}
        onSelectEndpointId={setSelectedEndpointId}
      />

      <div className="ref-index-head">
        <div>
          <h2>Endpoint index</h2>
          <p className="ref-index-sub">Showing <strong>{filteredEndpoints.length}</strong> of {PLAYGROUND_ENDPOINTS.length} endpoints. Click <strong>Try →</strong> on any row to load it directly into the Playground.</p>
        </div>
        <input
          className="ref-search-input"
          type="search"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Filter by path, service, or description…"
          aria-label="Filter endpoints"
        />
      </div>

      <div className="ref-filter-pills" role="tablist" aria-label="Filter by service">
        <button
          type="button"
          className={serviceFilter === "All" ? "active" : undefined}
          onClick={() => setServiceFilter("All")}
        >
          All <span>{PLAYGROUND_ENDPOINTS.length}</span>
        </button>
        {SERVICE_GROUPS.map((group) => {
          const count = PLAYGROUND_ENDPOINTS.filter((ep) => ep.service === group).length;
          return (
            <button
              key={group}
              type="button"
              className={serviceFilter === group ? "active" : undefined}
              onClick={() => setServiceFilter(group)}
            >
              {group} <span>{count}</span>
            </button>
          );
        })}
      </div>

      <div className="ref-endpoint-list">
        {filteredEndpoints.map((ep) => (
          <div key={ep.id} className="ref-endpoint-row">
            <div className="ref-endpoint-top">
              <div className="ref-endpoint-main">
                <span className="method-chip method-get">{ep.method}</span>
                <code className="ref-endpoint-path">{ep.path}</code>
                <button
                  type="button"
                  className="ref-copy-icon"
                  title="Copy endpoint path"
                  aria-label={`Copy ${ep.path}`}
                  onClick={() => handleCopy(ep.id, ep.path)}
                >
                  {copiedKey === ep.id ? "✓" : "Copy"}
                </button>
              </div>
              <div className="ref-endpoint-actions">
                <span className="ref-service-tag">{ep.service}</span>
                <span className={`ref-format-badge ref-format-${ep.format.toLowerCase()}`}>{ep.format}</span>
                <button type="button" className="ref-try-btn" onClick={() => handleTry(ep.id)}>
                  Try →
                </button>
              </div>
            </div>
            <p className="ref-endpoint-desc">{ep.hint}</p>
          </div>
        ))}
        {filteredEndpoints.length === 0 && (
          <div className="ref-empty-response">
            No endpoints match &ldquo;{searchTerm}&rdquo;.
          </div>
        )}
      </div>
    </>
  );
}
