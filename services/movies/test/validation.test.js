import { test } from "node:test";
import assert from "node:assert/strict";
import { durationMatches, scrapeAll } from "../src/providers.js";
test("rejects a complete playlist far shorter or longer than the title", () => {
 const playlist=(seconds, end=true)=>`#EXTM3U\n#EXTINF:${seconds},\nsegment.ts\n${end?'#EXT-X-ENDLIST':''}`;
 assert.equal(durationMatches(playlist(1600),8000),false); assert.equal(durationMatches(playlist(8100),8000),true);
 assert.equal(durationMatches(playlist(1600,false),8000),true); assert.equal(durationMatches(playlist(1600),null),true);
});
test("removes identical sources only after first and midpoint segments agree", async () => {
 const original=globalThis.fetch;
 globalThis.fetch=async (url)=>{
   const u=new URL(url);
   if(u.pathname.endsWith('.m3u8')) return new Response('#EXTM3U\n#EXTINF:10,\nfirst.ts\n#EXTINF:10,\nmid.ts\n#EXT-X-ENDLIST\n');
   const body=Buffer.alloc(40000, u.pathname.includes('mid') && u.hostname==='different.example' ? 4 : 3);
   return new Response(body);
 };
 try {
  const tasks=['a.example','b.example','different.example'].map((host)=>({id:host,extract:async()=>[{type:'hls',url:`https://${host}/media.m3u8`}]}));
  const result=await scrapeAll('movie','1',undefined,undefined,tasks,20);
  assert.equal(result.length,2); assert.equal(new URL(result[1].url).hostname,'different.example');
  assert.ok(result.every((s)=>!('_validation' in s)));
 } finally { globalThis.fetch=original; }
});
