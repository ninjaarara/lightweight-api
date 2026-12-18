import { Router } from "express";
import { tmdb } from "../tmdb.js";
import { fetchSubtitles } from "../subtitles.js";
import { fetchSubsource } from "../subsource.js";
import { addQualities } from "../qualities.js";
import { PROVIDERS, scrapeAll } from "../providers.js";
import { listPstream, pstreamTasks } from "../pstream.js";

const router = Router();

router.get("/sources", (_req, res) => {
  res.json({
    custom: PROVIDERS.map(({ id, name }) => ({ id, name })),
    ...listPstream(),
  });
});

router.get("/search/:type", async (req, res) => {
  const { type } = req.params;
  if (!["multi", "movie", "tv"].includes(type)) return res.status(400).json({ error: "invalid type" });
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
  if (!["all", "movie", "tv"].includes(type) || !["day", "week"].includes(window)) return res.status(400).json({ error: "invalid trending parameters" });
  const page = Number(req.query.page) || 1;
  const region = String(req.query.region || "").trim().toUpperCase();
  if (!region || region === "GLOBAL") {
    return res.json(await tmdb(`/trending/${type}/${window}`, { page }));
  }
  if (!/^[A-Z]{2}$/.test(region)) {
    return res.status(400).json({ error: "invalid region code" });
  }
  if (type === "movie") {
    const data = await tmdb("/discover/movie", {
      sort_by: "popularity.desc",
      with_origin_country: region,
      region,
      page,
    });
    return res.json({
      ...data,
      region,
      results: (data.results || []).map((item) => ({ ...item, media_type: "movie" })),
    });
  }
  if (type === "tv") {
    const data = await tmdb("/discover/tv", {
      sort_by: "popularity.desc",
      with_origin_country: region,
      page,
    });
    return res.json({
      ...data,
      region,
      results: (data.results || []).map((item) => ({ ...item, media_type: "tv" })),
    });
  }
  const [movies, tv] = await Promise.all([
    tmdb("/discover/movie", { sort_by: "popularity.desc", with_origin_country: region, region, page }),
    tmdb("/discover/tv", { sort_by: "popularity.desc", with_origin_country: region, page }),
  ]);
  const merged = [
    ...(movies.results || []).map((item) => ({ ...item, media_type: "movie" })),
    ...(tv.results || []).map((item) => ({ ...item, media_type: "tv" })),
  ]
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
    .slice(0, 20);
  res.json({
    page,
    region,
    results: merged,
    total_pages: Math.max(movies.total_pages || 1, tv.total_pages || 1),
    total_results: (movies.total_results || 0) + (tv.total_results || 0),
  });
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

export default router;
