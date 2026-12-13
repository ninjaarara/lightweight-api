import type { Metadata } from "next";
import Link from "next/link";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Cards, Card } from "fumadocs-ui/components/card";
import { Callout } from "fumadocs-ui/components/callout";
import { CodeBlock } from "../../../../components/code-block";
import { DOWNLOADER_PLATFORMS } from "../../../../lib/downloader-docs";

export const metadata: Metadata = {
  title: "Universal Downloader API",
  description:
    "Resolve public media metadata and direct download links across 19 platforms via a single auto-detect endpoint or per-platform routes.",
};

const toc = [
  { title: "Auto-detect Endpoint", url: "#auto-detect", depth: 2 },
  { title: "List Supported Platforms", url: "#list-platforms", depth: 2 },
  { title: "All 19 Platforms", url: "#all-platforms", depth: 2 },
];

export default function DownloaderServiceDocsPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>Universal Downloader API</DocsTitle>
      <DocsDescription>
        Resolve public media metadata and direct download links across 19 social, video, audio, and cloud-share platforms through a single auto-detect endpoint or dedicated per-platform routes.
      </DocsDescription>
      <DocsBody>
        <div className="docs-service-summary">
          <div>
            <small>AUTO-DETECT ROUTE</small>
            <strong>/api/v1/downloader?url=</strong>
          </div>
          <div>
            <small>PLATFORMS</small>
            <strong>19 Supported</strong>
          </div>
          <div>
            <small>RESPONSE FORMAT</small>
            <strong>JSON</strong>
          </div>
        </div>

        <h2 id="auto-detect">Auto-detect Endpoint</h2>
        <p>
          Pass any supported public URL to <code>/api/v1/downloader</code> and the API automatically detects the platform and returns normalized media links.
        </p>
        <CodeBlock title="cURL · Auto-detect">{`curl -G "https://api.suraweb.tech/api/v1/downloader" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "url=https://open.spotify.com/track/4e6TmHCC4PRUj75knNplNP"`}</CodeBlock>

        <h2 id="list-platforms">List Supported Platforms</h2>
        <CodeBlock title="cURL · Platforms">{`curl -sS "https://api.suraweb.tech/api/v1/downloader/platforms" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</CodeBlock>

        <h2 id="all-platforms">All 19 Platforms</h2>
        <p>Select any platform below to view its dedicated endpoint documentation, parameters, and example response:</p>
        <Cards>
          {DOWNLOADER_PLATFORMS.map((p) => (
            <Card
              key={p.slug}
              title={p.name}
              description={`${p.endpoint} · ${p.format}`}
              href={`/docs/services/downloader/${p.slug}`}
            />
          ))}
        </Cards>

        <Callout title="Try it live in API Playground">
          Open the <Link href="/docs/playground">API Playground</Link> and choose{" "}
          <strong>Downloader</strong> to test any of the 19 platforms directly in your browser.
        </Callout>
      </DocsBody>
    </DocsPage>
  );
}
