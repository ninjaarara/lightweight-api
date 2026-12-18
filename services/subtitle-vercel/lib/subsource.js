import { tmdb } from "./tmdb.js";

const BASE = "https://subsource.net";
const API = "https://api.subsource.net";
const languageCodes = {
  indonesian: "id", english: "en", arabic: "ar", bengali: "bn", brazilian_portuguese: "pt-BR",
  czech: "cs", danish: "da", dutch: "nl", farsi_persian: "fa", finnish: "fi", french: "fr",
  german: "de", hebrew: "he", hindi: "hi", italian: "it", japanese: "ja", korean: "ko",
  malay: "ms", malayalam: "ml", norwegian: "no", polish: "pl", portuguese: "pt", romanian: "ro",
  russian: "ru", spanish: "es", swedish: "sv", thai: "th", turkish: "tr", ukrainian: "uk", vietnamese: "vi",
  chinese: "zh", chinese_simplified: "zh-Hans", chinese_traditional: "zh-Hant", greek: "el", hungarian: "hu",
};
const languageNames = new Intl.DisplayNames(["en"], { type: "language" });
const cache = new Map();
const normal = (value) => String(value || "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function parseSubsourceList(html, type, season, episode) {
  let payload = "";
  for (const match of html.matchAll(/self\.__next_f\.push\((\[1,"(?:\\.|[^"\\])*"])\)/g)) {
    try { payload += JSON.parse(match[1])[1]; } catch { /* skip malformed chunks */ }
  }
  const entries = new Map();
  for (const match of payload.matchAll(/\{"id":\d+,"language":"[^"\\]+"[^{}]*?\}/g)) {
    let item;
    try { item = JSON.parse(match[0]); } catch { continue; }
    if (!/^\d+$/.test(String(item.id)) || !/^[a-z0-9/_-]+$/i.test(item.link || "")) continue;
    if (type === "tv") {
      const marker = String(item.release_info || "").match(/(?:s(\d{1,2})[ ._-]*e(\d{1,3})|\b(\d{1,2})x(\d{1,3})\b)/i);
      // Do not serve an unidentified season pack or another episode as this episode.
      if (!marker || Number(marker[1] || marker[3]) !== Number(season) || Number(marker[2] || marker[4]) !== Number(episode)) continue;
    }
    const lang = languageCodes[item.language] || "und";
    const existing = entries.get(item.id);
    if (existing) { if (item.release_info && !existing.releases.includes(item.release_info)) existing.releases.push(item.release_info); continue; }
    let label = item.language.replaceAll("_", " ");
    try { label = lang === "und" ? label : languageNames.of(lang) || label; } catch { /* retain name */ }
    entries.set(item.id, {
      url: `${BASE}/subtitle/${item.link}`, language: lang, label,
      encoding: type === "tv" ? `subsource-zip-s${String(season).padStart(2, "0")}e${String(episode).padStart(2, "0")}` : "subsource-zip", releases: item.release_info ? [item.release_info] : [],
      fps: null, release_type: item.release_type || null,
    });
  }
  return [...entries.values()].sort((a, b) => Number(b.language === "id") - Number(a.language === "id"));
}

export async function fetchSubsource(type, tmdbId, season, episode) {
  const key = [type, tmdbId, season, episode].join(":");
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.data;
  const metadata = await tmdb(`/${type}/${tmdbId}`);
  const title = type === "movie" ? metadata.title : metadata.name;
  const year = Number((type === "movie" ? metadata.release_date : metadata.first_air_date)?.slice(0, 4));
  if (!title || !year) return [];
  const response = await fetch(`${API}/v1/movie/search`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: title, includeSeasons: true, limit: 50 }), signal: AbortSignal.timeout(10000) });
  let path;
  if (response.ok) {
    const results = (await response.json()).results || [];
    const selected = results.find((item) => normal(item.title) === normal(title) && Number(item.releaseYear) === year && (type === "movie" ? item.type === "movie" : item.type === "tvseries"));
    if (!selected || typeof selected.link !== "string" || !selected.link.startsWith("/")) return [];
    path = type === "tv" ? selected.link.replace(/^\/series\//, "/subtitles/") + `/season-${Number(season)}` : selected.link;
  } else {
    // The public website can remain available when its search API rejects a cloud IP.
    // Only accept the candidate after checking its rendered title and year below.
    const slug = normal(title).replaceAll(" ", "-");
    if (!slug) throw new Error(`SubSource search HTTP ${response.status}`);
    path = type === "movie" ? `/subtitles/${slug}-${year}` : `/subtitles/${slug}/season-${Number(season)}`;
  }
  const page = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(12000) });
  if (!page.ok) throw new Error(`SubSource title page HTTP ${page.status}`);
  const pageHtml = await page.text();
  if (/<title>\s*Too Many Requests/i.test(pageHtml)) throw new Error("SubSource rate limited");
  const pageTitle = pageHtml.match(/<title>([^<]+)<\/title>/i)?.[1] || "";
  if (!normal(pageTitle).includes(normal(title)) || !pageTitle.includes(String(year))) throw new Error("SubSource title verification failed");
  const data = parseSubsourceList(pageHtml, type, season, episode);
  // Detail pages contain FPS; cap requests to keep playback responsive and avoid
  // flooding the site. Other entries remain available with an explicitly unknown FPS.
  const sample = [...data.filter((item) => item.language === "id").slice(0, 3), ...data.filter((item) => item.language !== "id").slice(0, 2)];
  await Promise.allSettled(sample.map(async (item) => {
    const detail = await fetch(item.url, { signal: AbortSignal.timeout(5000) });
    if (!detail.ok) return;
    const text = await detail.text();
    const fps = text.match(/\\"framerate\\":\\"([0-9.]+)\\"/);
    if (fps && Number(fps[1]) > 0) item.fps = Number(fps[1]);
  }));
  cache.set(key, { data, expires: Date.now() + 20 * 60 * 1000 });
  if (cache.size > 100) cache.delete(cache.keys().next().value);
  return data;
}
