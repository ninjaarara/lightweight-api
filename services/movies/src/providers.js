import { createHash } from "node:crypto";
import { cinesrcExtract } from "./cinesrc.js";
import { vidsparkExtract } from "./vidspark.js";
import { vixsrcExtract } from "./vixsrc.js";
import { vidzeeExtract } from "./vidzee.js";
import { vidrockExtract } from "./vidrock.js";
import { twoembedExtract } from "./twoembed.js";
import { vidfastExtract } from "./vidfast.js";
import { vidcoreExtract } from "./vidcore.js";
import { vidupExtract } from "./vidup.js";
import { vidnestExtract } from "./vidnest.js";
import { vidlinkExtract } from "./vidlink.js";
import { vidprimeExtract } from "./vidprime.js";
import { hexaExtract } from "./hexa.js";
import { xpassExtract } from "./xpass.js";
import { autoembedExtract } from "./autoembed.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const wasmCache = new Map();

async function getWasmModule(vs) {
  if (vs.wasm_url) {
    const key = `u:${vs.w ?? vs.wasm_url}`;
    if (!wasmCache.has(key)) {
      wasmCache.set(
        key,
        fetch(vs.wasm_url, { credentials: "omit" })
          .then((r) => r.arrayBuffer())
          .then((b) => WebAssembly.compile(b)),
      );
    }
    return wasmCache.get(key);
  }
  if (vs.wasm) {
    const key = `b:${vs.w ?? Math.random()}`;
    if (!wasmCache.has(key)) {
      const bin = Buffer.from(vs.wasm, "base64");
      wasmCache.set(key, WebAssembly.compile(bin));
    }
    return wasmCache.get(key);
  }
  return null;
}

async function decryptStreamUrls(encB64, vs) {
  const mod = await getWasmModule(vs);
  if (!mod) return null;
  const inst = await WebAssembly.instantiate(mod, {});
  const { alloc, decrypt, memory } = inst.exports;
  const enc = Buffer.from(encB64, "base64");
  const ptr = alloc(enc.length);
  new Uint8Array(memory.buffer, ptr, enc.length).set(enc);
  const outLen = decrypt(ptr, enc.length);
  const text = new TextDecoder().decode(
    new Uint8Array(memory.buffer, ptr + 12, outLen),
  );
  return text.split("\n").filter(Boolean);
}

async function vidsrcFetch(url, referer) {
  return fetch(url, {
    headers: { "User-Agent": UA, Referer: referer },
  });
}

async function vidsrcExtract(type, tmdbId, season, episode) {
  try {
    const isTV = type !== "movie";
    const srcPath = isTV
      ? `${tmdbId}/${season}/${episode}`
      : String(tmdbId);

    const apiResp = await vidsrcFetch(
      `https://vidsrc.sh/vs_src.php?type=${isTV ? "tv" : "movie"}&id=${srcPath}`,
      "https://vidsrc.sh/",
    );
    const srcText = await apiResp.text();
    let src;
    try {
      ({ src } = JSON.parse(srcText));
    } catch {
      throw new Error(`vs_src ${apiResp.status} returned non-JSON`);
    }
    if (!src) return [];

    const landResp = await vidsrcFetch(src, "https://vidsrc.sh/");
    const landHtml = await landResp.text();
    const cfgMatch = landHtml.match(/window\.CFG\s*=\s*(\{[^}]+\})/);
    if (!cfgMatch) return [];
    const cfg = JSON.parse(cfgMatch[1]);
    const origin = new URL(src).origin;

    const playerResp = await vidsrcFetch(origin + cfg.playerUrl, origin + "/");
    const playerHtml = await playerResp.text();
    const configMatch = playerHtml.match(/window\.CONFIG\s*=\s*(\{.*?\});/s);
    if (!configMatch) return [];
    const config = JSON.parse(configMatch[1]);
    if (config.rateLimited) throw new Error("rate limited");
    if (!config.apiToken) return [];

    let streamApiUrl;
    if (isTV) {
      streamApiUrl = `https://data.vidsrc.sh/api.php?type=tv&tmdb=${tmdbId}&season=${season}&episode=${episode}&stream_urls&api_token=${encodeURIComponent(config.apiToken)}`;
    } else {
      streamApiUrl = `https://data.vidsrc.sh/api.php?type=movie&tmdb=${tmdbId}&stream_urls&api_token=${encodeURIComponent(config.apiToken)}`;
    }

    const streamResp = await vidsrcFetch(streamApiUrl, origin + "/");
    const json = await streamResp.json();
    if (String(json.status_code) !== "200" || !json.data) return [];

    let urls;
    if (typeof json.data.stream_urls === "string" && json.vs) {
      urls = await decryptStreamUrls(json.data.stream_urls, json.vs);
      if (!urls) return [];
    } else if (Array.isArray(json.data.stream_urls)) {
      urls = json.data.stream_urls;
    } else {
      return [];
    }

    // each stream host mints an IP-bound segment token; it only does so for the
    // requester that was granted stream_urls, proven by forwarding the api_token
    const hostTokens = new Map();
    for (const u of urls) {
      const host = new URL(u).origin;
      if (!hostTokens.has(host)) {
        hostTokens.set(
          host,
          fetch(`${host}/generate.php?api_token=${encodeURIComponent(config.apiToken)}`, {
            headers: { "User-Agent": UA, Accept: "application/json", Origin: origin, Referer: origin + "/" },
          })
            .then((r) => (r.ok ? r.text() : ""))
            .then((t) => {
              try {
                const j = JSON.parse(t);
                return typeof j === "string"
                  ? j
                  : j.token || j.data || j.string || j.result || "";
              } catch {
                return t.trim();
              }
            })
            .catch(() => ""),
        );
      }
    }

    const results = [];
    for (const rawUrl of urls) {
      const host = new URL(rawUrl).origin;
      const token = await hostTokens.get(host);
      let url = rawUrl;
      if (token && url.includes("__TOKEN__")) url = url.split("__TOKEN__").join(token);
      else if (token) url += (url.includes("?") ? "&" : "?") + "token=" + token;
      results.push({
        url,
        // static playlists live at suffix-less /pl/<id> paths
        type: /\.(mp4|mkv)(\?|$)/i.test(rawUrl) ? "file" : "hls",
        provider: "vidsrc",
        providerName: "VidSrc",
        headers: { Referer: origin + "/", Origin: origin },
      });
    }
    return results;
  } catch (e) {
    console.log("[vidsrc] error:", e.message);
    return [];
  }
}

// Wait for every provider within a bounded timeout.
const PROVIDER_TIMEOUT = 40000;
const HARD_DEADLINE = 60000;
const CHECK_TIMEOUT = 6000;
// smaller than any real media segment; dead hosts often swap segments for 1x1 PNGs
const MIN_SEGMENT_BYTES = 1024;

function collectAll(...extractors) {
  return async (...args) => {
    const found = [];
    for (const extract of extractors) {
      try { found.push(...await withTimeout(Promise.resolve().then(() => extract(...args)), 18000)); } catch { /* Continue to the next provider. */ }
    }
    return found;
  };
}

const PROVIDERS = [
  // Include both providers even when the first succeeds.
  { id: "vidsrc", name: "VidSrc", extract: collectAll(vidsrcExtract, autoembedExtract) },
  { id: "cinesrc", name: "CineSrc", extract: cinesrcExtract },
  { id: "vidspark", name: "VidSpark", extract: vidsparkExtract },
  { id: "vixsrc", name: "VixSrc", extract: vixsrcExtract },
  { id: "vidzee", name: "VidZee", extract: vidzeeExtract },
  { id: "vidrock", name: "VidRock", extract: vidrockExtract },
  { id: "twoembed", name: "2Embed", extract: twoembedExtract },
  { id: "vidnest", name: "VidNest", extract: vidnestExtract },
  { id: "hexa", name: "Hexa", extract: hexaExtract },
  { id: "vidprime", name: "VidPrime", extract: vidprimeExtract },
  { id: "xpass", name: "XPass", extract: xpassExtract },
  // vidfast/vidcore/vidup are one backend behind three domains, each needing a
  // ~150MB sandbox — try them one at a time to bound memory use.
  {
    id: "vidfast",
    name: "VidFast",
    extract: collectAll(vidfastExtract, vidcoreExtract, vidupExtract),
    timeout: HARD_DEADLINE,
  },
  // MovieBox mp4s, mostly HEVC (labelled), so they sit late in the fallback order
  { id: "vidlink", name: "VidLink", extract: vidlinkExtract },
];


function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((r) => (timer = setTimeout(() => r([]), ms))),
  ]).finally(() => clearTimeout(timer));
}

// Absolute URL for a playlist entry. Some hosts put a `token` only on the master URL and
// expect it on every child request, so it's carried over (the proxy does the same).
export function childUrl(ref, base, token) {
  let abs = new URL(ref, base).href;
  if (token && !abs.includes("token=")) abs += (abs.includes("?") ? "&" : "?") + "token=" + token;
  return abs;
}

async function looksLikeMedia(r, sampleBytes = MIN_SEGMENT_BYTES) {
  if (!r.ok || !r.body) return false;
  const reader = r.body.getReader();
  const chunks = [];
  let n = 0;
  while (n < sampleBytes) {
    const c = await reader.read();
    if (c.done) break;
    chunks.push(c.value);
    n += c.value.length;
  }
  reader.cancel().catch(() => {});
  if (n < MIN_SEGMENT_BYTES) return false;
  const buffer = Buffer.concat(chunks);
  const head = new TextDecoder().decode(buffer.subarray(0, 32)).trimStart().toLowerCase();
  if (head.startsWith("<") || head.startsWith("{")) return false;
  return { fingerprint: buffer.length >= sampleBytes ? createHash("sha256").update(buffer.subarray(0, sampleBytes)).digest("hex") : null };
}

// Headers for a request to a stream host: browser-ish defaults, overridden by the stream's
// own `headers` (case-insensitively). A null value drops the header altogether.
export function upstreamHeaders(url, extra = {}) {
  const out = { "User-Agent": UA, Referer: new URL(url).origin + "/" };
  for (const [k, v] of Object.entries(extra)) {
    for (const have of Object.keys(out)) if (have.toLowerCase() === k.toLowerCase()) delete out[have];
    if (v !== null) out[k] = v;
  }
  return out;
}

// Requests are made like the proxy makes them, so "alive" means playable through it.
// HLS is followed master -> media playlist -> first segment: hosts that pulled a title
// often keep serving its playlists while the segments are gone or replaced.
export function durationMatches(playlist, expectedSeconds) {
  if (!expectedSeconds || !playlist.includes("#EXT-X-ENDLIST")) return true;
  const durations = [...playlist.matchAll(/#EXTINF:([0-9.]+)/g)].map((m) => Number(m[1])).filter(Number.isFinite);
  const duration = durations.reduce((sum, value) => sum + value, 0);
  return !duration || (duration >= expectedSeconds * 0.75 && duration <= expectedSeconds * 1.35);
}

async function isAlive(stream, expectedSeconds) {
  const signal = AbortSignal.timeout(CHECK_TIMEOUT);
  const get = (url, extra) => fetch(url, { headers: { ...upstreamHeaders(url, stream.headers), ...extra }, signal });
  try {
    if (stream.type !== "hls") {
      const r = await get(stream.url, { Range: "bytes=0-0" });
      r.body?.cancel();
      return r.ok && !(r.headers.get("content-type") || "").includes("text/html");
    }
    let url = stream.url;
    let variants = "";
    for (let depth = 0; depth < 3; depth++) {
      const r = await get(url);
      const text = r.ok ? await r.text() : "";
      if (!text.trimStart().startsWith("#EXTM3U")) return false;
      if (text.includes("#EXT-X-STREAM-INF")) {
        variants = text.split("\n").filter((line) => line.startsWith("#EXT-X-STREAM-INF:")).map((line) => {
          const resolution = line.match(/(?:[:,])RESOLUTION=(\d+x\d+)/i)?.[1];
          const codecs = line.match(/(?:[:,])CODECS="([^"]+)"/i)?.[1];
          return resolution ? `${resolution}:${codecs || ""}` : line.trim();
        }).sort().join("|");
      }
      const ref = text
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l && !l.startsWith("#"));
      if (!ref) return false;
      const next = childUrl(ref, r.url || url, new URL(url).searchParams.get("token"));
      if (!text.includes("#EXT-X-STREAM-INF")) {
        if (!durationMatches(text, expectedSeconds)) return false;
        const media = await looksLikeMedia(await get(next));
        if (!media) return false;
        const duration = [...text.matchAll(/#EXTINF:([0-9.]+)/g)].reduce((sum, m) => sum + Number(m[1]), 0);
        const refs = text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
        const middleUrl = refs.length > 1 ? childUrl(refs[Math.floor(refs.length / 2)], r.url || url, new URL(url).searchParams.get("token")) : null;
        return { ...media, duration: text.includes("#EXT-X-ENDLIST") ? Math.round(duration) : 0, variants, middleUrl };
      }
      url = next;
    }
    return false;
  } catch {
    return false;
  }
}

// Collect every provider that completes within its timeout. Each returned stream
// must pass a playback check, and no early response discards slower providers.
export async function scrapeAll(type, tmdbId, season, episode, tasks = PROVIDERS, expectedSeconds = null, onProgress = null) {
  const pending = tasks.map((p) => withTimeout(
    Promise.resolve().then(() => p.extract(type, tmdbId, season, episode)).then(async (streams) => {
      const checked = await Promise.all(streams.map(async (s) => { const validation = await isAlive(s, expectedSeconds); return validation ? { ...s, _validation: validation } : null; }));
      const ready = checked.filter(Boolean);
      if (ready.length && onProgress) onProgress(ready.map(({ _validation, ...stream }) => stream));
      return ready;
    }).catch(() => []),
    p.timeout ?? PROVIDER_TIMEOUT,
  ));
  const seen = new Set();
  const streams = (await Promise.all(pending)).flat().filter((stream) => {
    const headers = Object.entries(stream.headers || {}).map(([key, value]) => [key.toLowerCase(), value]).sort(([a], [b]) => a.localeCompare(b));
    const key = JSON.stringify([stream.type, stream.url, headers]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const groups = new Map();
  for (const stream of streams) {
    const v = stream._validation;
    if (!v?.fingerprint || !v.duration || !v.middleUrl) continue;
    const key = JSON.stringify([v.fingerprint, v.duration, v.variants]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(stream);
  }
  const duplicates = new Set();
  await Promise.all([...groups.values()].filter((group) => group.length > 1).map(async (group) => {
    const samples = await Promise.all(group.map(async (stream) => {
      try {
        const url = stream._validation.middleUrl;
        const response = await fetch(url, { headers: upstreamHeaders(url, stream.headers), signal: AbortSignal.timeout(CHECK_TIMEOUT) });
        return (await looksLikeMedia(response, 32768))?.fingerprint || null;
      } catch { return null; }
    }));
    const prior = new Set();
    group.forEach((stream, index) => {
      const fingerprint = samples[index];
      if (!fingerprint) return;
      if (prior.has(fingerprint)) duplicates.add(stream); else prior.add(fingerprint);
    });
  }));
  return streams.filter((stream) => !duplicates.has(stream)).map(({ _validation, ...stream }) => stream);
}

export { PROVIDERS };
