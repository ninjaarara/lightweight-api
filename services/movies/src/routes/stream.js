import { Router } from "express";
import { Readable } from "stream";
import { tmdb } from "../tmdb.js";
import { fetchSubtitles } from "../subtitles.js";
import { fetchSubsource } from "../subsource.js";
import { addQualities } from "../qualities.js";
import { PROVIDERS, childUrl, scrapeAll, upstreamHeaders } from "../providers.js";
import { listPstream, pstreamTasks } from "../pstream.js";

const router = Router();

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

router.get("/sources", (_req, res) => {
  res.json({
    custom: PROVIDERS.map(({ id, name }) => ({ id, name })),
    ...listPstream(),
  });
});

router.get("/search/:type", async (req, res) => {
  const { type } = req.params;
  const { query, page } = req.query;
  if (!query) return res.status(400).json({ error: "query required" });

  if (type === "multi") {
    res.json(await tmdb("/search/multi", { query, page }));
  } else {
    res.json(await tmdb(`/search/${type}`, { query, page }));
  }
});

router.get("/trending/:type/:window", async (req, res) => {
  const { type, window } = req.params;
  res.json(await tmdb(`/trending/${type}/${window}`, { page: req.query.page }));
});

router.get("/movie/:id", async (req, res) => {
  res.json(
    await tmdb(`/movie/${req.params.id}`, {
      append_to_response: "external_ids",
    }),
  );
});

router.get("/tv/:id", async (req, res) => {
  res.json(
    await tmdb(`/tv/${req.params.id}`, {
      append_to_response: "external_ids",
    }),
  );
});

router.get("/tv/:id/season/:season", async (req, res) => {
  res.json(await tmdb(`/tv/${req.params.id}/season/${req.params.season}`));
});

// short-lived cache: repeat plays are instant and we hit rate-limited sites less
const CACHE_TTL = 20 * 60 * 1000;
const CACHE_MAX = 200;
const cache = new Map();
const inFlight = new Map();

async function scrape(type, tmdbId, season, episode) {
  const key = [type, tmdbId, season, episode].join(":");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return { streams: hit.streams, status: "complete" };
  let state = inFlight.get(key);
  if (!state) {
    state = { partial: [], job: null };
    const current = state;
    current.job = (async () => {
      const tasks = [...PROVIDERS, ...pstreamTasks(type)];
      let expectedSeconds = null;
      try {
        const path = type === "movie" ? `/movie/${tmdbId}` : `/tv/${tmdbId}/season/${season}/episode/${episode}`;
        const details = await tmdb(path);
        if (typeof details.runtime === "number" && details.runtime > 0) expectedSeconds = details.runtime * 60;
      } catch { /* Keep sources when metadata is unavailable. */ }
      const streams = await scrapeAll(type, tmdbId, season, episode, tasks, expectedSeconds, (ready) => {
        for (const stream of ready) if (!current.partial.some((existing) => existing.url === stream.url && JSON.stringify(existing.headers || {}) === JSON.stringify(stream.headers || {}))) current.partial.push(stream);
      });
      const enriched = await Promise.all(streams.map(addQualities));
      cache.delete(key);
      cache.set(key, { at: Date.now(), streams: enriched, ttl: enriched.length ? CACHE_TTL : 30000 });
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
      return enriched;
    })();
    inFlight.set(key, current);
    current.job.finally(() => { if (inFlight.get(key) === current) inFlight.delete(key); }).catch(() => {});
  }
  const done = await Promise.race([state.job.then((streams) => ({ streams, status: "complete" })), new Promise((resolve) => setTimeout(() => resolve(null), 12000))]);
  if (done) return done;
  return { streams: state.partial.slice().map((stream) => ({ ...stream, qualities: [], quality: stream.quality || null })), status: "collecting" };
}

async function subsourceProvider(type, id, season, episode) {
  const configured = process.env.SUBTITLE_SERVICE_URL;
  if (!configured) return fetchSubsource(type, id, season, episode);
  const endpoint = new URL(configured);
  if (endpoint.protocol !== "https:") throw new Error("subtitle service must use HTTPS");
  const token = process.env.SUBTITLE_SERVICE_TOKEN;
  if (!token || token.length < 32) throw new Error("subtitle service token not configured");
  endpoint.searchParams.set("type", type);
  endpoint.searchParams.set("id", String(id));
  if (type === "tv") { endpoint.searchParams.set("season", String(season)); endpoint.searchParams.set("episode", String(episode)); }
  const response = await fetch(endpoint, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw new Error("subtitle service unavailable");
  const result = await response.json();
  if (!Array.isArray(result.subtitles)) throw new Error("invalid subtitle service response");
  return result.subtitles.filter((item) => {
    try { const url = new URL(item.url); return url.protocol === "https:" && url.hostname === "subsource.net" && url.pathname.startsWith("/subtitle/"); }
    catch { return false; }
  });
}

async function streamsWithSubtitles(type, id, season, episode) {
  const [streams, subtitles] = await Promise.allSettled([
    scrape(type, id, season, episode),
    Promise.allSettled([subsourceProvider(type, id, season, episode), fetchSubtitles(type, id, season, episode)]).then((results) => {
      const available = results.filter((result) => result.status === "fulfilled");
      if (!available.length) throw new Error("subtitle services unavailable");
      return { items: available.flatMap((result) => result.value).sort((a, b) => Number(b.language === "id") - Number(a.language === "id")), status: available.length === results.length ? "ok" : "partial" };
    }),
  ]);
  if (streams.status === "rejected") throw streams.reason;
  return { streams: streams.value.streams, sources_status: streams.value.status, subtitles: subtitles.status === "fulfilled" ? subtitles.value.items : [], subtitles_status: subtitles.status === "fulfilled" ? subtitles.value.status : "unavailable" };
}

router.get("/stream/movie/:tmdbId", async (req, res) => {
  try {
    res.json(await streamsWithSubtitles("movie", req.params.tmdbId));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.get("/stream/tv/:tmdbId/:season/:episode", async (req, res) => {
  const { tmdbId, season, episode } = req.params;
  try {
    res.json(await streamsWithSubtitles("tv", tmdbId, season, episode));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const BLOCKED_HEADERS = new Set(["host", "content-length", "connection", "range"]);
const PASS_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges"];
const MAX_CHUNK = 8 * 1024 * 1024;

// A stream's `headers` are sent on every upstream request; a null value removes a
// default header instead (some CDNs reject any Referer at all).
function parseHeaders(raw) {
  if (!raw) return {};
  try {
    const h = JSON.parse(raw);
    return Object.fromEntries(
      Object.entries(h).filter(
        ([k, v]) => (typeof v === "string" || v === null) && !BLOCKED_HEADERS.has(k.toLowerCase()),
      ),
    );
  } catch {
    return {};
  }
}

// Proxy endpoint — solves CORS for HLS streams
router.get("/proxy", async (req, res) => {
  const url = req.query.url;
  if (!url) return res.status(400).json({ error: "url required" });

  const ac = new AbortController();
  res.on("close", () => ac.abort());

  try {
    const headers = upstreamHeaders(url, parseHeaders(req.query.headers));
    // Bun's fetch buffers bodies without backpressure, so an open-ended range on a
    // multi-GB mp4 would pull the whole file into RAM — serve it in bounded chunks
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    if (range) {
      const start = Number(range[1]);
      const end = range[2] ? Math.min(Number(range[2]), start + MAX_CHUNK - 1) : start + MAX_CHUNK - 1;
      headers.Range = `bytes=${start}-${end}`;
    } else if (req.headers.range) {
      headers.Range = req.headers.range;
    }

    const r = await fetch(url, { headers, signal: ac.signal });
    if (!r.ok) return res.status(r.status).end();

    const ct = r.headers.get("content-type") || "";
    res.setHeader("Access-Control-Allow-Origin", "*");

    // many hosts serve playlists without .m3u8 or an mpegurl type, so sniff the first bytes
    const reader = r.body?.getReader();
    const first = reader ? await reader.read() : { done: true };
    const head = first.value ? new TextDecoder().decode(first.value.subarray(0, 16)) : "";
    const isPlaylist = ct.includes("mpegurl") || head.trimStart().startsWith("#EXTM3U");

    if (isPlaylist) {
      const chunks = first.value ? [first.value] : [];
      for (let c = await reader.read(); !c.done; c = await reader.read()) chunks.push(c.value);
      let text = new TextDecoder().decode(Buffer.concat(chunks));
      const hostToken = new URL(url).searchParams.get("token");
      const hq = req.query.headers ? `&headers=${encodeURIComponent(req.query.headers)}` : "";
      const wrap = (ref) =>
        `/api/proxy?url=${encodeURIComponent(childUrl(ref, r.url || url, hostToken))}${hq}`;
      text = text
        .replace(/^(?!#)(\S+)$/gm, (line) => wrap(line))
        .replace(/URI="([^"]+)"/g, (_m, ref) => `URI="${wrap(ref)}"`);
      res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      return res.send(text);
    }

    res.status(r.status);
    for (const h of PASS_HEADERS) {
      const v = r.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    if (!ct) res.setHeader("Content-Type", "application/octet-stream");
    if (first.done) return res.end();
    res.write(first.value);
    const rest = new ReadableStream({
      async pull(ctrl) {
        const c = await reader.read();
        c.done ? ctrl.close() : ctrl.enqueue(c.value);
      },
      cancel: () => reader.cancel(),
    });
    Readable.fromWeb(rest).on("error", () => res.destroy()).pipe(res);
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ error: e.message });
    else res.destroy();
  }
});


export default router;
