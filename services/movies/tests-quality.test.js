import { test, expect } from "bun:test";
import { playlistQualities, dimensionsFromFfmpeg, addQualities } from "./src/qualities.js";
import { scrapeAll } from "./src/providers.js";

test("parses manifest and probed cropped dimensions", () => {
  expect(playlistQualities("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=1920x800\nx\n")).toEqual([{label:"1080p", resolution:"1920x800"}]);
  expect(dimensionsFromFfmpeg("Stream #0:0: Video: h264, yuv420p, 1280x528, 24 fps")).toEqual([{label:"720p", resolution:"1280x528"}]);
  expect(dimensionsFromFfmpeg("Stream #0:0: Video: h264, 852x480, 24 fps")).toEqual([{label:"480p", resolution:"852x480"}]);
  expect(dimensionsFromFfmpeg("unrelated 1920x1080")).toEqual([]);
});

test("preserves quality when decoder is unavailable", async () => {
  const old = process.env.STREAMING_FFMPEG_PATH;
  process.env.STREAMING_FFMPEG_PATH = "missing-ffmpeg-test-executable";
  try {
    const result = await addQualities({ type:"file", url:"https://example.com/test.mp4", quality:"720p" });
    expect(result.quality).toBe("720p");
    expect(result.qualities).toEqual([{label:"720p", resolution:null}]);
  } finally {
    if (old === undefined) delete process.env.STREAMING_FFMPEG_PATH; else process.env.STREAMING_FFMPEG_PATH = old;
  }
});

test("retains sources found after the previous early return", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(new Uint8Array(2048), {status:200, headers:{"content-type":"video/mp4"}});
  try {
    const task = (id, delay) => ({id, timeout:12000, extract:async () => { await Bun.sleep(delay); return [{type:"file", url:`https://example.com/${id}.mp4`}]; }});
    const sources = await scrapeAll("movie", "550", undefined, undefined, [task("fast", 0), task("slow", 6800)]);
    expect(sources.map((s) => s.url)).toEqual(["https://example.com/fast.mp4", "https://example.com/slow.mp4"]);
  } finally { globalThis.fetch = original; }
}, 15000);
