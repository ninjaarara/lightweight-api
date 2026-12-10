"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";

type EndpointId = "identity" | "foryou" | "trending" | "latest" | "genres" | "search" | "catalog" | "series" | "stream" | "book" | "directory" | "appSeries" | "mydramaPopuler" | "mydramaEksklusif" | "mydramaRank" | "mydramaLatest" | "mydramaSearch" | "mydramaCatalog" | "mydramaGenres" | "mydramaSeries" | "mydramaStream" | "pinedramaPopuler" | "pinedramaLatest" | "pinedramaSearch" | "pinedramaCatalog" | "pinedramaSeries" | "pinedramaStream";

const endpoints: { id: EndpointId; label: string; method: "GET"; path: string; auth: boolean; hint: string }[] = [
  { id: "identity", label: "API identity", method: "GET", path: "/api/v1", auth: false, hint: "Public endpoint. No credential required." },
  { id: "foryou", label: "Melolo · For You", method: "GET", path: "/api/v1/melolo/foryou", auth: true, hint: "Retrieve recommended For You dramas with cover, rating, genres and series_endpoint." },
  { id: "trending", label: "Melolo · Trending", method: "GET", path: "/api/v1/melolo/trending", auth: true, hint: "Retrieve top-ranked trending dramas from Melolo's public ranking page." },
  { id: "latest", label: "Melolo · Latest", method: "GET", path: "/api/v1/melolo/latest", auth: true, hint: "Retrieve the newest Melolo dramas from the public catalog." },
  { id: "genres", label: "Melolo · Genres", method: "GET", path: "/api/v1/melolo/genres", auth: true, hint: "Retrieve all 22 Melolo drama & novel genres with localized names (e.g. id or en)." },
  { id: "search", label: "Melolo · Search", method: "GET", path: "/api/v1/melolo/search", auth: true, hint: "Search dramas by Indonesian or English title (e.g. Guru Surgawi Penakluk Dunia)." },
  { id: "catalog", label: "Melolo · Catalog", method: "GET", path: "/api/v1/melolo/catalog", auth: true, hint: "Discover drama slugs from the public sitemap." },
  { id: "series", label: "Melolo · Series detail", method: "GET", path: "/api/v1/melolo/series/{slug}", auth: true, hint: "Retrieve series metadata and episode_list (with /stream proxy URLs) for a slug." },
  { id: "stream", label: "Melolo · Episode video stream", method: "GET", path: "/api/v1/melolo/series/{slug}/episodes/{episode_id}/stream", auth: true, hint: "Stream MP4 video via the API proxy (attaches upstream Referer automatically)." },
  { id: "book", label: "Melolo · Book detail", method: "GET", path: "/api/v1/melolo/books/{book_id}", auth: true, hint: "Retrieve book metadata using a novel slug (e.g. cinta-lima-belas-tahun) or numeric app ID." },
  { id: "directory", label: "Melolo · Book directory", method: "GET", path: "/api/v1/melolo/books/{book_id}/directory", auth: true, hint: "Retrieve chapter directory and previews using a novel slug (e.g. cinta-lima-belas-tahun)." },
  { id: "appSeries", label: "Melolo · App series metadata", method: "GET", path: "/api/v1/melolo/app/series/{series_id}", auth: true, hint: "Retrieve player episode metadata using a series slug (e.g. married-by-fate-feared-by-all) or numeric app ID." },
  { id: "mydramaPopuler", label: "MyDrama · Populer", method: "GET", path: "/api/v1/mydrama/populer", auth: true, hint: "Retrieve popular MyDrama series (Pilihan Teratas & Eksklusif)." },
  { id: "mydramaEksklusif", label: "MyDrama · Eksklusif", method: "GET", path: "/api/v1/mydrama/eksklusif", auth: true, hint: "Retrieve MyDrama exclusive series from the public homepage." },
  { id: "mydramaRank", label: "MyDrama · Rank", method: "GET", path: "/api/v1/mydrama/rank", auth: true, hint: "Retrieve top-ranked MyDrama series (Pilihan Teratas)." },
  { id: "mydramaLatest", label: "MyDrama · Latest", method: "GET", path: "/api/v1/mydrama/latest", auth: true, hint: "Retrieve the newest MyDrama series from the public catalog." },
  { id: "mydramaSearch", label: "MyDrama · Search", method: "GET", path: "/api/v1/mydrama/search", auth: true, hint: "Search MyDrama series by keyword (e.g. rescue, married, secret)." },
  { id: "mydramaCatalog", label: "MyDrama · Catalog", method: "GET", path: "/api/v1/mydrama/catalog", auth: true, hint: "List all MyDrama series slugs from the public sitemap (optional q filter)." },
  { id: "mydramaGenres", label: "MyDrama · Genres", method: "GET", path: "/api/v1/mydrama/genres", auth: true, hint: "Retrieve all available MyDrama genres." },
  { id: "mydramaSeries", label: "MyDrama · Series detail", method: "GET", path: "/api/v1/mydrama/series/{slug}", auth: true, hint: "Retrieve localized series metadata, HLS (.m3u8) episodes and selected-language (.vtt) subtitle." },
  { id: "mydramaStream", label: "MyDrama · Episode video stream", method: "GET", path: "/api/v1/mydrama/series/{slug}/episodes/{episode}/stream", auth: true, hint: "Play HLS (.m3u8) video with Indonesian/localized VTT subtitles directly in the Playground." },
  { id: "pinedramaPopuler", label: "PineDrama · Populer", method: "GET", path: "/api/v1/pinedrama/populer", auth: true, hint: "Retrieve Most Popular short dramas from pine-dramas.com." },
  { id: "pinedramaLatest", label: "PineDrama · Latest", method: "GET", path: "/api/v1/pinedrama/latest", auth: true, hint: "Retrieve New Release short dramas from pine-dramas.com." },
  { id: "pinedramaSearch", label: "PineDrama · Search", method: "GET", path: "/api/v1/pinedrama/search", auth: true, hint: "Search 440+ Pine Dramas titles by keyword (e.g. billionaire, heiress, archmage)." },
  { id: "pinedramaCatalog", label: "PineDrama · Catalog", method: "GET", path: "/api/v1/pinedrama/catalog", auth: true, hint: "Browse all 440+ Pine Dramas entries with poster URLs from the public sitemap." },
  { id: "pinedramaSeries", label: "PineDrama · Series detail", method: "GET", path: "/api/v1/pinedrama/series/{slug}", auth: true, hint: "Retrieve drama metadata, total episodes and public preview MP4 links." },
  { id: "pinedramaStream", label: "PineDrama · Episode video stream", method: "GET", path: "/api/v1/pinedrama/series/{slug}/episodes/{episode}/stream", auth: true, hint: "Play a public MP4 preview episode directly in the Playground." },
];

export function ApiPlayground() {
  const [endpointId, setEndpointId] = useState<EndpointId>("identity");
  const [token, setToken] = useState("");
  const [query, setQuery] = useState("Guru Surgawi Penakluk Dunia");
  const [slug, setSlug] = useState("becoming-the-wolf");
  const [episodeId, setEpisodeId] = useState("1");
  const [bookId, setBookId] = useState("cinta-lima-belas-tahun");
  const [appSeriesId, setAppSeriesId] = useState("married-by-fate-feared-by-all");
  const [mydramaSlug, setMydramaSlug] = useState("rescue-mission-678bf851-9358-4d45-8e8d-39754bc2995b");
  const [pinedramaSlug, setPinedramaSlug] = useState("from-cast-off-heiress-to-the-billionaire-s-bride-31001906135");
  const [limit, setLimit] = useState("10");
  const [offset, setOffset] = useState("0");
  const [language, setLanguage] = useState("id");
  const [dubbedOnly, setDubbedOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [hlsUrl, setHlsUrl] = useState("");
  const [subtitleUrl, setSubtitleUrl] = useState("");
  const hlsVideoRef = useRef<HTMLVideoElement | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [requestUrl, setRequestUrl] = useState("");
  const [error, setError] = useState("");

  useEffect(() => () => { if (videoUrl.startsWith("blob:")) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  useEffect(() => {
    const video = hlsVideoRef.current;
    if (!hlsUrl || !video) return;
    let hls: Hls | null = null;
    if (Hls.isSupported()) {
      hls = new Hls();
      hls.loadSource(hlsUrl);
      hls.attachMedia(video);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = hlsUrl;
    }
    return () => {
      if (hls) hls.destroy();
    };
  }, [hlsUrl]);

  const endpoint = endpoints.find((item) => item.id === endpointId) ?? endpoints[0];
  const ready = useMemo(() => {
    if (endpointId === "series") return /^[a-z0-9-]{1,180}$/.test(slug);
    if (endpointId === "stream") return /^[a-z0-9-]{1,180}$/.test(slug) && /^[A-Za-z0-9_-]{1,128}$/.test(episodeId);
    if (endpointId === "book" || endpointId === "directory") return /^[a-z0-9-]{1,180}$/.test(bookId);
    if (endpointId === "appSeries") return /^[a-z0-9-]{1,180}$/.test(appSeriesId);
    if (endpointId === "search" || endpointId === "mydramaSearch" || endpointId === "pinedramaSearch") {
      return query.trim().length > 0 && query.trim().length <= 120
        && Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= (endpointId === "search" ? 30 : 50)
        && offset.trim().length > 0 && Number.isInteger(Number(offset)) && Number(offset) >= 0 && Number(offset) <= 10000;
    }
    if (endpointId === "catalog" || endpointId === "mydramaCatalog" || endpointId === "pinedramaCatalog") return Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 100;
    if (endpointId === "foryou") return Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 20;
    if (endpointId === "trending" || endpointId === "latest" || endpointId === "mydramaPopuler" || endpointId === "mydramaEksklusif" || endpointId === "mydramaRank" || endpointId === "mydramaLatest" || endpointId === "pinedramaPopuler" || endpointId === "pinedramaLatest") {
      return Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 50;
    }
    if (endpointId === "mydramaSeries") return /^[A-Za-z0-9-]{1,200}$/.test(mydramaSlug);
    if (endpointId === "mydramaStream") return /^[A-Za-z0-9-]{1,200}$/.test(mydramaSlug) && /^[1-9][0-9]*$/.test(episodeId);
    if (endpointId === "pinedramaSeries") return /^[A-Za-z0-9_-]{1,200}$/.test(pinedramaSlug);
    if (endpointId === "pinedramaStream") return /^[A-Za-z0-9_-]{1,200}$/.test(pinedramaSlug) && /^[1-9][0-9]*$/.test(episodeId);
    return true;
  }, [endpointId, slug, episodeId, bookId, appSeriesId, mydramaSlug, pinedramaSlug, query, limit, offset]);

  function buildRequest() {
    let path = endpoint.path;
    if (endpointId === "series" || endpointId === "stream") path = path.replace("{slug}", encodeURIComponent(slug.trim()));
    if (endpointId === "mydramaSeries" || endpointId === "mydramaStream") path = path.replace("{slug}", encodeURIComponent(mydramaSlug.trim()));
    if (endpointId === "pinedramaSeries" || endpointId === "pinedramaStream") path = path.replace("{slug}", encodeURIComponent(pinedramaSlug.trim()));
    if (endpointId === "stream") path = path.replace("{episode_id}", encodeURIComponent(episodeId.trim()));
    if (endpointId === "mydramaStream" || endpointId === "pinedramaStream") path = path.replace("{episode}", encodeURIComponent(episodeId.trim()));
    if (endpointId === "book" || endpointId === "directory") path = path.replace("{book_id}", encodeURIComponent(bookId.trim()));
    if (endpointId === "appSeries") path = path.replace("{series_id}", encodeURIComponent(appSeriesId.trim()));

    const params = new URLSearchParams();
    if (endpointId === "search" || endpointId === "mydramaSearch" || endpointId === "pinedramaSearch") {
      params.set("q", query.trim());
      params.set("limit", limit);
      params.set("offset", offset);
    }
    if (endpointId === "catalog") {
      params.set("limit", limit);
      params.set("dubbed_only", String(dubbedOnly));
      if (query.trim()) params.set("q", query.trim());
    }
    if (endpointId === "mydramaCatalog" || endpointId === "pinedramaCatalog") {
      params.set("limit", limit);
      params.set("offset", offset);
      if (query.trim()) params.set("q", query.trim());
    }
    if (endpointId === "genres" || endpointId === "series" || endpointId === "mydramaSeries" || endpointId === "mydramaStream") params.set("language", language);
    if (endpointId === "foryou" || endpointId === "trending" || endpointId === "latest" || endpointId === "mydramaPopuler" || endpointId === "mydramaEksklusif" || endpointId === "mydramaRank" || endpointId === "mydramaLatest") {
      params.set("language", language);
      params.set("limit", limit);
    }
    if (endpointId === "pinedramaPopuler" || endpointId === "pinedramaLatest") {
      params.set("limit", limit);
    }
    const search = params.toString();
    return search ? `${path}?${search}` : path;
  }

  async function sendRequest() {
    if (!ready || loading) return;
    const path = buildRequest();
    setLoading(true);
    setError("");
    setResult("");
    if (videoUrl.startsWith("blob:")) URL.revokeObjectURL(videoUrl);
    if (videoUrl) setVideoUrl("");
    setHlsUrl("");
    setSubtitleUrl("");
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
          const parsed = JSON.parse(body);
          if (endpointId === "mydramaStream" && response.ok && typeof parsed?.hls_url === "string") {
            setHlsUrl(parsed.hls_url);
            if (typeof parsed?.subtitle_url === "string") setSubtitleUrl(parsed.subtitle_url);
          }
          if (endpointId === "pinedramaStream" && response.ok && typeof parsed?.video_url === "string") {
            setVideoUrl(parsed.video_url);
          }
          setResult(JSON.stringify(parsed, null, 2).slice(0, 65536));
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
        {(endpointId === "search" || endpointId === "mydramaSearch" || endpointId === "pinedramaSearch" || endpointId === "catalog" || endpointId === "mydramaCatalog" || endpointId === "pinedramaCatalog") && (
          <label className="playground-field"><span>{(endpointId === "search" || endpointId === "mydramaSearch" || endpointId === "pinedramaSearch") ? "Search query (q)" : "Slug filter (q, optional)"}</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} maxLength={120} placeholder="Enter search term" />
          </label>
        )}
        {(endpointId === "pinedramaSeries" || endpointId === "pinedramaStream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>PineDrama series slug</span><input value={pinedramaSlug} onChange={(event) => setPinedramaSlug(event.target.value)} placeholder="from-cast-off-heiress-to-the-billionaire-s-bride-31001906135" /></label>
            {endpointId === "pinedramaStream" && (
              <label className="playground-field"><span>Episode</span><input type="number" min="1" value={episodeId} onChange={(event) => setEpisodeId(event.target.value)} placeholder="1" /></label>
            )}
          </div>
        )}
        {(endpointId === "mydramaSeries" || endpointId === "mydramaStream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>MyDrama series slug</span><input value={mydramaSlug} onChange={(event) => setMydramaSlug(event.target.value)} placeholder="rescue-mission-678bf851-9358-4d45-8e8d-39754bc2995b" /></label>
            {endpointId === "mydramaStream" && (
              <label className="playground-field"><span>Episode</span><input type="number" min="1" value={episodeId} onChange={(event) => setEpisodeId(event.target.value)} placeholder="1" /></label>
            )}
            <label className="playground-field"><span>Language</span><input value={language} onChange={(event) => setLanguage(event.target.value)} maxLength={8} placeholder="id or en" /></label>
          </div>
        )}
        {(endpointId === "series" || endpointId === "stream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Series slug</span><input value={slug} onChange={(event) => setSlug(event.target.value)} placeholder="becoming-the-wolf" /></label>
            {endpointId === "stream" && (
              <label className="playground-field"><span>Episode ID</span><input value={episodeId} onChange={(event) => setEpisodeId(event.target.value)} maxLength={128} placeholder="1" /></label>
            )}
            {endpointId === "series" && (
              <label className="playground-field"><span>Metadata language</span><input value={language} onChange={(event) => setLanguage(event.target.value)} maxLength={16} placeholder="id or en" /></label>
            )}
          </div>
        )}
        {(endpointId === "book" || endpointId === "directory") && (
          <label className="playground-field"><span>Book slug or numeric ID</span><input value={bookId} onChange={(event) => setBookId(event.target.value)} placeholder="cinta-lima-belas-tahun" /></label>
        )}
        {endpointId === "appSeries" && (
          <label className="playground-field"><span>Series slug or numeric ID</span><input value={appSeriesId} onChange={(event) => setAppSeriesId(event.target.value)} placeholder="married-by-fate-feared-by-all" /></label>
        )}
        {endpointId === "genres" && (
          <label className="playground-field"><span>Language</span><input value={language} onChange={(event) => setLanguage(event.target.value)} maxLength={16} placeholder="id or en" /></label>
        )}
        {(endpointId === "search" || endpointId === "mydramaSearch" || endpointId === "pinedramaSearch" || endpointId === "catalog" || endpointId === "foryou" || endpointId === "trending" || endpointId === "latest" || endpointId === "mydramaPopuler" || endpointId === "mydramaEksklusif" || endpointId === "mydramaRank" || endpointId === "mydramaLatest" || endpointId === "mydramaCatalog" || endpointId === "pinedramaPopuler" || endpointId === "pinedramaLatest" || endpointId === "pinedramaCatalog") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Limit</span><input type="number" min="1" max={endpointId === "search" ? "30" : endpointId === "foryou" ? "20" : (endpointId === "catalog" || endpointId === "mydramaCatalog" || endpointId === "pinedramaCatalog") ? "100" : "50"} value={limit} onChange={(event) => setLimit(event.target.value)} /></label>
            {(endpointId === "search" || endpointId === "mydramaSearch" || endpointId === "pinedramaSearch" || endpointId === "mydramaCatalog" || endpointId === "pinedramaCatalog") && <label className="playground-field"><span>Offset</span><input type="number" min="0" max="10000" value={offset} onChange={(event) => setOffset(event.target.value)} /></label>}
            {(endpointId === "foryou" || endpointId === "trending" || endpointId === "latest" || endpointId === "mydramaPopuler" || endpointId === "mydramaEksklusif" || endpointId === "mydramaRank" || endpointId === "mydramaLatest") && <label className="playground-field"><span>Language</span><input value={language} onChange={(event) => setLanguage(event.target.value)} maxLength={16} placeholder="id or en" /></label>}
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
          <button type="button" className="button button-quiet" onClick={() => { if (videoUrl) URL.revokeObjectURL(videoUrl); setVideoUrl(""); setHlsUrl(""); setSubtitleUrl(""); setToken(""); setResult(""); setError(""); setStatus(null); setDuration(null); setRequestUrl(""); }}>Clear</button>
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
          {hlsUrl && (
            <div style={{ padding: "16px", borderBottom: "1px solid var(--line)", background: "#000", display: "flex", justifyContent: "center" }}>
              <video ref={hlsVideoRef} controls playsInline crossOrigin="anonymous" style={{ maxHeight: "480px", maxWidth: "100%", borderRadius: "8px" }}>
                {subtitleUrl && <track kind="subtitles" src={subtitleUrl} srcLang={language} label={language.toUpperCase()} default />}
              </video>
            </div>
          )}
          {error ? <p className="playground-error">{error}</p> : <pre className="playground-output">{loading ? "Waiting for response…" : result}</pre>}
        </div>
      )}
      <p className="playground-security-note">Security: requests are sent only to this documentation host. Credentials stay in this page&apos;s memory, are not saved to browser storage, and are never sent to a third-party service. Use only a credential explicitly issued for API consumption; never enter or distribute the administrator bootstrap secret.</p>
    </section>
  );
}
