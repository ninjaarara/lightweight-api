import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrapeAll } from '../src/providers.js';
test('reports validated early sources while slow providers continue', async () => {
 const fetchBefore=globalThis.fetch;
 globalThis.fetch=async (url)=>new Response(new URL(url).pathname.endsWith('.m3u8') ? '#EXTM3U\n#EXTINF:10,\nsegment.ts\n#EXT-X-ENDLIST\n' : Buffer.alloc(4096,42));
 try {
  const seen=[]; let release;
  const gate=new Promise((resolve)=>{ release=resolve; });
  const task=(host,wait)=>({id:host,extract:async()=>{if(wait) await gate; return [{type:'hls',url:`https://${host}/x.m3u8`}];}});
  const pending=scrapeAll('movie','1',undefined,undefined,[task('fast.example',false),task('slow.example',true)],10,(ready)=>seen.push(...ready));
  await new Promise((resolve)=>setTimeout(resolve,50));
  assert.equal(seen.length,1); assert.equal(new URL(seen[0].url).hostname,'fast.example');
  assert.equal('_validation' in seen[0],false);
  release(); assert.equal((await pending).length,2);
 } finally { globalThis.fetch=fetchBefore; }
});
