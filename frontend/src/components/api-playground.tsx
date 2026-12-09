"use client";

import { useEffect, useMemo, useState } from "react";

type EndpointId = "identity" | "categories" | "search" | "catalog" | "series" | "episodes" | "stream" | "book" | "directory" | "appSeries";

const endpoints: { id: EndpointId; label: string; method: "GET"; path: string; auth: boolean; hint: string }[] = [
  { id: "identity", label: "API identity", method: "GET", path: "/api/v1", auth: false, hint: "Public endpoint. No credential required." },
  { id: "categories", label: "Melolo · Categories", method: "GET", path: "/api/v1/melolo/categories", auth: true, hint: "Retrieve category data from the upstream service." },
  { id: "search", label: "Melolo · Search", method: "GET", path: "/api/v1/melolo/search", auth: true, hint: "Search the catalog. The q parameter is required." },
  { id: "catalog", label: "Melolo · Catalog", method: "GET", path: "/api/v1/melolo/catalog", auth: true, hint: "Discover drama slugs from the public sitemap." },
  { id: "series", label: "Melolo · Series detail", method: "GET", path: "/api/v1/melolo/series/{slug}", auth: true, hint: "Replace the slug with a valid series slug." },
  { id: "episodes", label: "Melolo · Episodes", method: "GET", path: "/api/v1/melolo/series/{slug}/episodes", auth: true, hint: "Retrieve series information and its episode list with /stream proxy URLs." },
  { id: "stream", label: "Melolo · Episode video stream", method: "GET", path: "/api/v1/melolo/series/{slug}/episodes/{episode_id}/stream", auth: true, hint: "Stream MP4 video via the API proxy (attaches upstream Referer automatically)." },
  { id: "book", label: "Melolo · Book detail", method: "GET", path: "/api/v1/melolo/books/{book_id}", auth: true, hint: "Retrieve book metadata using its identifier." },
  { id: "directory", label: "Melolo · Book directory", method: "GET", path: "/api/v1/melolo/books/{book_id}/directory", auth: true, hint: "Retrieve the episode directory for a book." },
  { id: "appSeries", label: "Melolo · App series metadata", method: "GET", path: "/api/v1/melolo/app/series/{series_id}", auth: true, hint: "Retrieve app player metadata using a series ID." },
];

export function ApiPlayground() {
  const [endpointId, setEndpointId] = useState<EndpointId>("identity");
  const [token, setToken] = useState("");
  const [query, setQuery] = useState("wolf");
  const [slug, setSlug] = useState("becoming-the-wolf");
  const [episodeId, setEpisodeId] = useState("1");
  const [identifier, setIdentifier] = useState("1775358225453558601");
  const [limit, setLimit] = useState("10");
  const [offset, setOffset] = useState("0");
  const [language, setLanguage] = useState("en");
  const [region, setRegion] = useState("ID");
  const [dubbedOnly, setDubbedOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [status, setStatus] = useState<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [requestUrl, setRequestUrl] = useState("");
  const [error, setError] = useState("");

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  const endpoint = endpoints.find((item) => item.id === endpointId) ?? endpoints[0];
  const ready = useMemo(() => {
    if (["series", "episodes"].includes(endpointId)) return /^[a-z0-9-]{1,180}$/.test(slug);
    if (endpointId === "stream") return /^[a-z0-9-]{1,180}$/.test(slug) && /^[A-Za-z0-9_-]{1,128}$/.test(episodeId);
    if (["book", "directory", "appSeries"].includes(endpointId)) return /^[A-Za-z0-9_-]{1,128}$/.test(identifier);
    if (endpointId === "search") {
      return query.trim().length > 0 && query.trim().length <= 120
        && Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 30
        && offset.trim().length > 0 && Number.isInteger(Number(offset)) && Number(offset) >= 0 && Number(offset) <= 10000;
    }
    if (endpointId === "catalog") return Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 100;
    return true;
  }, [endpointId, slug, episodeId, identifier, query, limit, offset]);

  function buildRequest() {
    let path = endpoint.path;
    if (endpointId === "series" || endpointId === "episodes" || endpointId === "stream") path = path.replace("{slug}", encodeURIComponent(slug.trim()));
    if (endpointId === "stream") path = path.replace("{episode_id}", encodeURIComponent(episodeId.trim()));
    if (endpointId === "book" || endpointId === "directory") path = path.replace("{book_id}", encodeURIComponent(identifier.trim()));
    if (endpointId === "appSeries") path = path.replace("{series_id}", encodeURIComponent(identifier.trim()));

    const params = new URLSearchParams();
    if (endpointId === "search") {
      params.set("q", query.trim());
      params.set("limit", limit);
      params.set("offset", offset);
      params.set("language", language);
      params.set("region", region);
    }
    if (endpointId === "catalog") {
      params.set("limit", limit);
      params.set("dubbed_only", String(dubbedOnly));
      if (query.trim()) params.set("q", query.trim());
    }
    if (endpointId === "series" || endpointId === "episodes" || endpointId === "stream") params.set("language", language);
    const search = params.toString();
    return search ? `${path}?${search}` : path;
  }

  async function sendRequest() {
    if (!ready || loading) return;
    const path = buildRequest();
    setLoading(true);
    setError("");
    setResult("");
    if (videoUrl) { URL.revokeObjectURL(videoUrl); setVideoUrl(""); }
    setStatus(null);
    setDuration(null);
    setRequestUrl(path);
    const started = performance.now();
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), endpointId === "stream" ? 60000 : 25000);
    try {
      const headers = new Headers({ Accept: endpointId === "stream" ? "video/mp4, */*" : "application/json" });
      if (endpoint.auth && token.trim()) headers.set("Authorization", `Bearer ${token.trim()}`);
      const response = await fetch(path, { method: "GET", headers, signal: controller.signal, cache: "no-store" });
      const elapsed = Math.round(performance.now() - started);
      setStatus(response.status);
      setDuration(elapsed);
      const contentType = response.headers.get("content-type") ?? "";
      if (response.ok && contentType.startsWith("video/")) {
        const blob = await response.blob();
        setVideoUrl(URL.createObjectURL(blob));
        setResult(`Loaded ${contentType} (${(blob.size / 1024 / 1024).toFixed(2)} MB) via /stream proxy.`);
      } else {
        const body = await response.text();
        const clipped = body.length > 65536 ? `${body.slice(0, 65536)}\n\n… Response preview truncated at 64 KB.` : body;
        try {
          setResult(JSON.stringify(JSON.parse(clipped), null, 2));
        } catch {
          setResult(clipped || "(empty response)");
        }
      }
    } catch (cause) {
      setDuration(Math.round(performance.now() - started));
      setError(cause instanceof Error && cause.name === "AbortError"
        ? "Request timed out after 20 seconds."
        : "Request failed. Check your connection and try again.");
    } finally {
      window.clearTimeout(timeout);
      setLoading(false);
    }
  }

  return (
    <section className="api-playground" id="playground" aria-labelledby="playground-title">
      <div className="playground-heading">
        <div><span className="eyebrow">INTERACTIVE API EXPLORER</span><h2 id="playground-title">API Playground</h2></div>
        <span className="playground-live"><i />Live request</span>
      </div>
      <p className="playground-description">Build a request, send it to the current API host, and inspect the HTTP response without leaving the documentation.</p>
      <div className="playground-form">
        <label className="playground-field"><span>Endpoint</span>
          <select value={endpointId} onChange={(event) => { setEndpointId(event.target.value as EndpointId); setResult(""); setError(""); }}>
            {endpoints.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <div className="playground-request-line"><span className="method-chip method-get">GET</span><code>{endpoint.path}</code><span className="playground-auth">{endpoint.auth ? "AUTH REQUIRED" : "PUBLIC"}</span></div>
        <p className="playground-hint">{endpoint.hint}</p>
        {(endpointId === "search" || endpointId === "catalog") && (
          <label className="playground-field"><span>{endpointId === "search" ? "Search query (q)" : "Slug filter (q, optional)"}</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} maxLength={120} placeholder="Enter search term" />
          </label>
        )}
        {(endpointId === "series" || endpointId === "episodes" || endpointId === "stream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Series slug</span><input value={slug} onChange={(event) => setSlug(event.target.value)} placeholder="becoming-the-wolf" /></label>
            {endpointId === "stream" && (
              <label className="playground-field"><span>Episode ID</span><input value={episodeId} onChange={(event) => setEpisodeId(event.target.value)} maxLength={128} placeholder="1" /></label>
            )}
            <label className="playground-field"><span>Language</span><input value={language} onChange={(event) => setLanguage(event.target.value)} maxLength={16} placeholder="en or id" /></label>
          </div>
        )}
        {(["book", "directory", "appSeries"].includes(endpointId)) && (
          <label className="playground-field"><span>{endpointId === "appSeries" ? "Series ID" : "Book ID"}</span><input value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="Enter identifier" /></label>
        )}
        {(endpointId === "search" || endpointId === "catalog") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Limit</span><input type="number" min="1" max={endpointId === "search" ? "30" : "100"} value={limit} onChange={(event) => setLimit(event.target.value)} /></label>
            {endpointId === "search" && <label className="playground-field"><span>Offset</span><input type="number" min="0" max="10000" value={offset} onChange={(event) => setOffset(event.target.value)} /></label>}
            {endpointId === "search" && <label className="playground-field"><span>Language</span><input value={language} onChange={(event) => setLanguage(event.target.value)} maxLength={16} /></label>}
            {endpointId === "search" && <label className="playground-field"><span>Region</span><input value={region} onChange={(event) => setRegion(event.target.value)} maxLength={8} /></label>}
            {endpointId === "catalog" && <label className="playground-checkbox"><input type="checkbox" checked={dubbedOnly} onChange={(event) => setDubbedOnly(event.target.checked)} /><span>Dubbed only</span></label>}
          </div>
        )}
        {(endpoint.auth) && (
          <label className="playground-field"><span>Bearer token <small>Required for protected endpoints</small></span>
            <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(event) => setToken(event.target.value)} placeholder="Paste your API credential" />
          </label>
        )}
        <div className="playground-actions">
          <button type="button" className="button button-primary" onClick={sendRequest} disabled={!ready || loading}>
            {loading ? "Sending request…" : "Send request"} <span aria-hidden="true">↗</span>
          </button>
          <button type="button" className="button button-quiet" onClick={() => { if (videoUrl) URL.revokeObjectURL(videoUrl); setVideoUrl(""); setToken(""); setResult(""); setError(""); setStatus(null); setDuration(null); setRequestUrl(""); }}>Clear</button>
          {!ready && <span className="playground-validation">Enter a valid parameter to continue.</span>}
        </div>
      </div>
      {(requestUrl || result || error) && (
        <div className="playground-response" aria-live="polite">
          <div className="playground-response-head"><strong>Response</strong><div>{status !== null && <span className={status >= 200 && status < 300 ? "response-success" : "response-error"}>{status}</span>}{duration !== null && <span>{duration} ms</span>}</div></div>
          {requestUrl && <code className="playground-response-url">{requestUrl}</code>}
          {videoUrl && (
            <div style={{ padding: "16px", borderBottom: "1px solid var(--line)", background: "#000", display: "flex", justifyContent: "center" }}>
              <video src={videoUrl} controls playsInline style={{ maxHeight: "480px", maxWidth: "100%", borderRadius: "8px" }} />
            </div>
          )}
          {error ? <p className="playground-error">{error}</p> : <pre className="playground-output">{loading ? "Waiting for response…" : result}</pre>}
        </div>
      )}
      <p className="playground-security-note">Security: requests are sent only to this documentation host. Credentials stay in this page&apos;s memory, are not saved to browser storage, and are never sent to a third-party service. Use only a credential explicitly issued for API consumption; never enter or distribute the administrator bootstrap secret.</p>
    </section>
  );
}
