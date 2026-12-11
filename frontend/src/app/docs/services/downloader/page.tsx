import type { Metadata } from "next";
import { DocsSidebar } from "../../../../components/docs-sidebar";

export const metadata: Metadata = {
  title: "Universal Downloader API",
  description: "Download media metadata and direct links across 19 platforms including TikTok, YouTube, Instagram, Facebook, Twitter/X, Pinterest, Spotify, and Terabox.",
};

const platforms = [
  ["TikTok", "/api/v1/downloader/tiktok?url=", "No-watermark HD/SD MP4, MP3 audio, and photo slides"],
  ["YouTube", "/api/v1/downloader/youtube?url=", "Video & audio streams with quality and file size"],
  ["Twitter / X", "/api/v1/downloader/twitter?url=", "MP4 video variants (highest to lowest) & images"],
  ["Instagram", "/api/v1/downloader/instagram?url=", "Reels, posts, and public media downloads"],
  ["Facebook", "/api/v1/downloader/facebook?url=", "Public video & reel download links"],
  ["Pinterest", "/api/v1/downloader/pinterest?url=", "Direct video and high-resolution pin images"],
  ["Threads", "/api/v1/downloader/threads?url=", "Photos and MP4 videos from Threads posts"],
  ["Bluesky", "/api/v1/downloader/bluesky?url=", "Photos and MP4 videos from Bluesky posts"],
  ["Douyin", "/api/v1/downloader/douyin?url=", "Douyin video metadata and download links"],
  ["Kuaishou", "/api/v1/downloader/kuaishou?url=", "Kuaishou video metadata and direct links"],
  ["CapCut", "/api/v1/downloader/capcut?url=", "CapCut template and video download info"],
  ["Dailymotion", "/api/v1/downloader/dailymotion?url=", "Dailymotion video streams"],
  ["LinkedIn", "/api/v1/downloader/linkedin?url=", "Public LinkedIn post media"],
  ["Reddit", "/api/v1/downloader/reddit?url=", "Direct Reddit video download link"],
  ["Snapchat", "/api/v1/downloader/snapchat?url=", "Public Snapchat Spotlight video"],
  ["SoundCloud", "/api/v1/downloader/soundcloud?url=", "SoundCloud audio stream info"],
  ["Spotify", "/api/v1/downloader/spotify?url=", "Spotify track metadata and audio lookup"],
  ["Terabox", "/api/v1/downloader/terabox?url=", "Public Terabox share link resolver"],
  ["Tumblr", "/api/v1/downloader/tumblr?url=", "Tumblr post video/media info"],
];

export default function DownloaderServiceDocsPage() {
  return (
    <main className="docs-page">
      <div className="container docs-shell">
        <DocsSidebar />
        <article className="docs-content">
          <div className="eyebrow">API SERVICES / UNIVERSAL DOWNLOADER</div>
          <h1>Universal Downloader API.</h1>
          <p className="docs-lead">
            Resolve public media metadata and direct download links across <strong>19 platforms</strong> through a single
            auto-detect endpoint (<code>/api/v1/downloader?url=...</code>) or explicit per-platform routes.
          </p>

          <div className="docs-service-summary">
            <div><small>AUTO-DETECT ROUTE</small><strong>/api/v1/downloader?url=</strong></div>
            <div><small>PLATFORMS</small><strong>19 Supported</strong></div>
            <div><small>RESPONSE FORMAT</small><strong>JSON</strong></div>
          </div>

          <h2>Auto-detect endpoint</h2>
          <p>Pass any supported public URL to <code>/api/v1/downloader</code> and the API automatically detects the domain and routes it to the right parser.</p>
          <pre className="code-block">{`curl -sS "https://api.suraweb.tech/api/v1/downloader?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</pre>

          <h2>List supported platforms</h2>
          <pre className="code-block">{`GET /api/v1/downloader/platforms`}</pre>

          <h2>Per-platform endpoints</h2>
          <div className="endpoint-table-wrap">
            <table className="endpoint-table">
              <thead>
                <tr>
                  <th>Platform</th>
                  <th>Endpoint</th>
                  <th>Capabilities</th>
                </tr>
              </thead>
              <tbody>
                {platforms.map(([name, path, desc]) => (
                  <tr key={path}>
                    <td><strong>{name}</strong></td>
                    <td><code>{path}</code></td>
                    <td>{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="docs-callout docs-callout-info">
            <strong>Try it live</strong>
            <span>
              Select <strong>Downloader</strong> inside the{" "}
              <a href="/docs/api-reference/#playground">API Playground</a> to test any URL live.
            </span>
          </div>
        </article>
      </div>
    </main>
  );
}
