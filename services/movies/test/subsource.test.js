import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSubsourceList } from "../src/subsource.js";

function page(items) {
  const payload = JSON.stringify(items);
  return `<script>self.__next_f.push(${JSON.stringify([1, payload])})</script>`;
}
const entry = (id, language, release) => ({ id, language, release_type: "web", release_info: release, link: `title/${language}/${id}` });

test("keeps all languages, puts Indonesian first, and groups releases", () => {
  const html = page([entry(1, "english", "Movie.WEB"), entry(2, "indonesian", "Movie.BluRay"), entry(2, "indonesian", "Movie.WEB")]);
  const result = parseSubsourceList(html, "movie");
  assert.deepEqual(result.map(x => x.language), ["id", "en"]);
  assert.deepEqual(result[0].releases, ["Movie.BluRay", "Movie.WEB"]);
});

test("rejects other episodes and unidentified season packs", () => {
  const html = page([entry(1, "indonesian", "Show.S01E01.WEB"), entry(2, "english", "Show.S01E02.WEB"), entry(3, "english", "Show.S01.WEB")]);
  const result = parseSubsourceList(html, "tv", 1, 1);
  assert.equal(result.length, 1);
  assert.match(result[0].url, /\/1$/);
});
