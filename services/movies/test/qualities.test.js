import { test } from "node:test";
import assert from "node:assert/strict";
import { addQualities } from "../src/qualities.js";
test("extracts a shared FPS from a master playlist for subtitle matching", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000,RESOLUTION=1280x720,FRAME-RATE=23.976\na.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2000,RESOLUTION=1920x1080,FRAME-RATE=23.976\nb.m3u8\n');
  try { const result = await addQualities({ type: 'hls', url: 'https://example.com/master.m3u8' }); assert.equal(result.fps, 23.976); assert.equal(result.qualities.length, 2); }
  finally { globalThis.fetch = previous; }
});
