import { upstreamHeaders } from "./providers.js";

function qualityFromDimensions(width, height) {
  const label = width >= 3840 ? "2160p" : width >= 1920 ? "1080p" : width >= 1280 ? "720p" : width >= 800 ? "480p" : width >= 640 ? "360p" : `${height}p`;
  return { label, resolution: `${width}x${height}` };
}

// Extract only dimensions the source actually reports, without guessing from a URL.
export function playlistQualities(text) {
  const result = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("#EXT-X-STREAM-INF:")) continue;
    const match = line.match(/(?:[:,])RESOLUTION=(\d+)x(\d+)/i);
    if (!match) continue;
    const width = Number(match[1]);
    const height = Number(match[2]);
    if (!width || !height) continue;
    if (!result.some((q) => q.resolution === `${width}x${height}`)) result.push(qualityFromDimensions(width, height));
  }
  return result;
}

// Limit concurrent decoders and runtime, and use argument arrays rather than a shell.
const MAX_PROBES = 8;
let activeProbes = 0;
const waiting = [];
async function acquireProbe() {
  if (activeProbes >= MAX_PROBES) { await new Promise((resolve) => waiting.push(resolve)); return; }
  activeProbes++;
}
function releaseProbe() {
  const next = waiting.shift();
  if (next) next(); else activeProbes--;
}

export function dimensionsFromFfmpeg(output) {
  const matches = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line.includes("Video:")) continue;
    for (const m of line.matchAll(/(?<![\w])(\d{3,4})x(\d{3,4})(?![\w])/g)) {
      const q = qualityFromDimensions(Number(m[1]), Number(m[2]));
      if (!matches.some((existing) => existing.resolution === q.resolution)) matches.push(q);
    }
  }
  return matches;
}

async function probeQualities(stream) {
  await acquireProbe();
  try {
    const headers = upstreamHeaders(stream.url, stream.headers);
    const headerBlock = Object.entries(headers)
      .filter(([key, value]) => /^[a-z0-9-]+$/i.test(key) && typeof value === "string" && !/[\r\n]/.test(value))
      .map(([key, value]) => `${key}: ${value}\r\n`).join("");
    const args = [process.env.STREAMING_FFMPEG_PATH || "ffmpeg", "-hide_banner", "-loglevel", "info",
      "-protocol_whitelist", "http,https,tcp,tls,crypto", "-rw_timeout", "10000000",
      "-analyzeduration", "3000000", "-probesize", "1000000"];
    if (stream.type === "hls") args.push("-allowed_extensions", "ALL", "-allowed_segment_extensions", "ALL", "-extension_picky", "0");
    if (headerBlock) args.push("-headers", headerBlock);
    args.push("-i", stream.url, "-t", "0.1", "-map", "0:v:0", "-an", "-f", "null", "-");
    const child = Bun.spawn(args, { stdout: "ignore", stderr: "pipe", stdin: "ignore" });
    const output = new Response(child.stderr).text();
    const timer = setTimeout(() => child.kill(), 15000);
    try {
      await child.exited;
      const log = await output;
      const match = log.match(/Video:[^\r\n]*?\b(\d+(?:\.\d+)?)\s*fps\b/i);
      const fps = match ? Number(match[1]) : null;
      return { qualities: dimensionsFromFfmpeg(log), fps: fps > 0 && fps < 250 ? fps : null };
    } finally { clearTimeout(timer); }
  } catch {
    return { qualities: [], fps: null };
  } finally { releaseProbe(); }
}

export async function addQualities(stream) {
  const qualities = [];
  let fps = typeof stream.fps === "number" ? stream.fps : null;
  if (stream.type === "hls") {
    try {
      const response = await fetch(stream.url, { headers: upstreamHeaders(stream.url, stream.headers), signal: AbortSignal.timeout(5000) });
      if (response.ok && response.body) {
        const reader = response.body.getReader();
        const chunks = [];
        let length = 0;
        while (length < 1024 * 1024) {
          const part = await reader.read();
          if (part.done) break;
          chunks.push(part.value);
          length += part.value.length;
        }
        await reader.cancel().catch(() => {});
        const text = new TextDecoder().decode(Buffer.concat(chunks));
        qualities.push(...playlistQualities(text));
        const rates = [...text.matchAll(/(?:[:,])FRAME-RATE=(\d+(?:\.\d+)?)/gi)].map((match) => Number(match[1])).filter((rate) => rate > 0 && rate < 250);
        if (rates.length && rates.every((rate) => Math.abs(rate - rates[0]) < 0.03)) fps = rates[0];
      }
    } catch { /* Keep the source playable even if quality detection fails. */ }
  }
  if (!qualities.length) { const probe = await probeQualities(stream); qualities.push(...probe.qualities); fps ??= probe.fps; }
  if (!qualities.length && typeof stream.quality === "string" && stream.quality.trim()) {
    qualities.push({ label: stream.quality, resolution: null });
  }
  return { ...stream, fps, quality: qualities.length > 1 ? "auto" : (qualities[0]?.label ?? null), qualities };
}
