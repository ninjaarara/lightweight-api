import { tmdb } from "./tmdb.js";

const LANGUAGES = {
  eng: "en", spa: "es", spl: "es", por: "pt", pob: "pt-BR", fre: "fr", fra: "fr",
  ger: "de", deu: "de", ita: "it", rus: "ru", ara: "ar", jpn: "ja", kor: "ko",
  zho: "zh", chi: "zh", dut: "nl", nld: "nl", pol: "pl", tur: "tr", swe: "sv",
  nor: "no", dan: "da", fin: "fi", hun: "hu", ron: "ro", rum: "ro", ell: "el", gre: "el",
  ukr: "uk", bul: "bg", hrv: "hr", srp: "sr", slv: "sl", slo: "sk", slk: "sk",
  cze: "cs", ces: "cs", heb: "he", hin: "hi", tha: "th", vie: "vi", ind: "id",
  may: "ms", msa: "ms", fil: "fil", per: "fa", fas: "fa", est: "et", bos: "bs",
  mac: "mk", mkd: "mk", alb: "sq", sqi: "sq", ben: "bn", sin: "si", khm: "km",
};
const displayNames = new Intl.DisplayNames(["en"], { type: "language" });

const cache = new Map();
const inFlight = new Map();
export async function fetchSubtitles(type, tmdbId, season, episode) {
  const key = [type, tmdbId, season, episode].join(":");
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  if (inFlight.has(key)) return inFlight.get(key);
  const job = fetchSubtitlesUncached(type, tmdbId, season, episode).then((value) => {
    if (value.length) {
      cache.set(key, { value, expires: Date.now() + 20 * 60 * 1000 });
      if (cache.size > 100) cache.delete(cache.keys().next().value);
    }
    return value;
  });
  inFlight.set(key, job);
  try { return await job; } finally { if (inFlight.get(key) === job) inFlight.delete(key); }
}
async function fetchSubtitlesUncached(type, tmdbId, season, episode) {
  const details = await tmdb(`/${type}/${tmdbId}/external_ids`);
  const imdb = details.imdb_id;
  if (!imdb || !/^tt\d+$/.test(imdb)) return [];
  const target = type === "tv" ? `series/${imdb}:${season}:${episode}` : `movie/${imdb}`;
  const response = await fetch(`https://opensubtitles-v3.strem.io/subtitles/${target}.json`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("subtitle service unavailable");
  const data = await response.json();
  if (!Array.isArray(data.subtitles)) throw new Error("invalid subtitle response");
  return data.subtitles.flatMap((item) => {
    if (typeof item.url !== "string" || typeof item.lang !== "string") return [];
    let url;
    try { url = new URL(item.url); } catch { return []; }
    if (url.protocol !== "https:" || !/^subs\d+\.strem\.io$/i.test(url.hostname)) return [];
    const code = item.lang.toLowerCase();
    const language = LANGUAGES[code] || code;
    let label = language;
    try { label = displayNames.of(language) || language; } catch { /* unknown language */ }
    return [{ url: url.href, language, label, encoding: typeof item.SubEncoding === "string" ? item.SubEncoding : "UTF-8" }];
  });
}
