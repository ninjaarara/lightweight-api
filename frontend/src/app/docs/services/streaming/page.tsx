import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";

const routes = [
  ["/search?q=batman&type=multi&page=1", "Search movies and TV"],
  ["/trending", "Trending movies and TV"],
  ["/movie/{id}", "Movie details"],
  ["/movie/{id}/stream", "Movie streams"],
  ["/tv/{id}", "TV details"],
  ["/tv/{id}/season/{season}", "Season episodes"],
  ["/tv/{id}/season/{season}/episode/{episode}/stream", "Episode streams"],
  ["/sources", "Available sources"],
];
export default function StreamingDocs() {
  return <DocsPage toc={[]}><DocsTitle>Streaming API</DocsTitle><DocsDescription>Movies and TV metadata and streams using TMDB IDs.</DocsDescription><DocsBody>
    <p>Base path <code>/api/v1/streaming</code>. Supply a bearer API key when required by the server.</p>
    <table><thead><tr><th>GET endpoint</th><th>Description</th></tr></thead><tbody>{routes.map(([path, description]) => <tr key={path}><td><code>{path}</code></td><td>{description}</td></tr>)}</tbody></table>
    <h2>Playback</h2><p>For uncached titles, <code>sources_status</code> can be <code>collecting</code>; request the same endpoint again to retrieve additional sources until it is <code>complete</code>. Early results can include duplicates that the completed search removes.</p><p>Stream responses include a relative <code>url</code> for each available source. Use it as the HLS or MP4 player URL. An opaque token refers to the upstream URL and required headers stored on the server. Playlist segments and encryption keys use opaque tokens as well. Tokens expire after two hours and are lost when the backend restarts. Each backend instance maintains its own tokens, so multi-instance deployments require requests for a stream to reach the same instance. URLs may expire when the upstream source expires. Set a private <code>MEDIA_SIGN_KEY</code> and configure <code>MEDIA_CDN_BASE</code> to your public media endpoint.</p>
    <h2>Quality</h2><p>Each source includes <code>quality</code> and <code>qualities</code>. HLS variants are read from the master playlist. FFmpeg probes video when dimensions are missing, if FFmpeg is installed. A probe detects the examined video stream, and additional variants may exist. When the source cannot be probed, <code>quality</code> is null and <code>qualities</code> is empty.</p>
    <h2>Subtitles</h2><p>Each movie or episode source includes a <code>subtitles</code> array of third-party tracks ranked for that source. Indonesian tracks are listed first. Built-in HLS subtitle tracks are removed from the proxied playlist. Each item contains a language, label, VTT format and opaque URL. SubSource tracks may include release names and FPS. The match field is release_match, fps_match, fps_mismatch, or unknown; unknown means the source did not provide enough information. Matching does not guarantee synchronization. Subtitle availability and timing depend on the title and release. <code>subtitles_status</code> is <code>partial</code> when one subtitle service fails, <code>unavailable</code> when all fail, and <code>ok</code> when both respond, including an empty result. Third-party rate limits can temporarily prevent tracks from loading.</p>
    <h2>Cache</h2><p>Search results are cached in memory for five minutes, trending for fifteen minutes and details for one hour. The engine caches nonempty streams and quality probes for twenty minutes, and the media proxy caches converted subtitles for up to one hour. Streaming JSON supports gzip compression. Caches are local to each process.</p>
    <h2>Configuration</h2><p>Start the isolated movies engine with a TMDB API key and set <code>STREAMING_BASE_URL</code> on the Rust API. See the engine README for Docker Compose setup.</p>
    <p>Search type accepts <code>multi</code>, <code>movie</code>, or <code>tv</code>. Responses contain upstream data inside <code>data</code>. Stream links can expire before the token if the upstream link expires.</p>
  </DocsBody></DocsPage>;
}
