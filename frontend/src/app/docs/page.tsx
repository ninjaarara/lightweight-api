import type { Metadata } from "next";
import Link from "next/link";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Cards, Card } from "fumadocs-ui/components/card";
import { Callout } from "fumadocs-ui/components/callout";
import { CodeBlock } from "../../components/code-block";

export const metadata: Metadata = {
  title: "Documentation",
  description:
    "Overview of Lightweight API v1 — 9 Drama services, 5 Comic catalogs, Web Novels, and a 19-platform Universal Downloader.",
};

const toc = [
  { title: "What is Lightweight API?", url: "#what-is-lightweight-api", depth: 2 },
  { title: "Core Service Categories", url: "#core-service-categories", depth: 2 },
  { title: "Quick Start", url: "#quick-start", depth: 2 },
];

export default function DocsOverviewPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>Introduction</DocsTitle>
      <DocsDescription>
        Unified, versioned REST API platform for short dramas, Indonesian comics &amp; manga, web novels, and a 19-platform universal media downloader.
      </DocsDescription>
      <DocsBody>
        <h2 id="what-is-lightweight-api">What is Lightweight API?</h2>
        <p>
          Lightweight API exposes a clean, predictable <code>/api/v1</code> HTTP interface built for speed and reliability.
          Every service shares consistent authentication, error handling, and response conventions — testable directly from the built-in{" "}
          <Link href="/docs/playground">Interactive API Playground</Link>.
        </p>

        <Callout title="Base URL & Authentication">
          Production Base URL: <code>https://api.suraweb.tech</code>. Pass your managed API key via{" "}
          <code>Authorization: Bearer &lt;token&gt;</code> when API key enforcement is enabled.
        </Callout>

        <h2 id="core-service-categories">Core Service Categories</h2>
        <Cards>
          <Card
            title="Getting Started"
            description="Configure your Bearer token, inspect base URLs, and send your first API v1 request."
            href="/docs/getting-started"
          />
          <Card
            title="API Reference"
            description="Browse the complete searchable index of all public /api/v1/* endpoints."
            href="/docs/api-reference"
          />
          <Card
            title="API Playground"
            description="Interactive split-pane Studio with live MP4/HLS video playback, comic page galleries, and cURL generator."
            href="/docs/playground"
          />
          <Card
            title="Streaming API"
            description="Search movies & TV series, browse seasons/episodes, and retrieve HLS streams with VTT subtitles."
            href="/docs/services/streaming"
          />
          <Card
            title="Universal Downloader (19)"
            description="Single auto-detect endpoint and 19 dedicated platform routes for TikTok, Spotify MP3, Twitter/X, Instagram, Terabox & more."
            href="/docs/services/downloader"
          />
        </Cards>

        <h2 id="quick-start">Quick Start</h2>
        <CodeBlock title="cURL · Quick Start">{`# Verify API identity
curl -sS "https://api.suraweb.tech/api/v1"

# Fetch trending dramas (DramaBox)
curl -sS "https://api.suraweb.tech/api/v1/dramabox/home?language=id" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"

# Fetch latest Indonesian comics (Komiku)
curl -sS "https://api.suraweb.tech/api/v1/komiku/latest?page=1" \\
  -H "Authorization: Bearer YOUR_API_TOKEN"`}</CodeBlock>
      </DocsBody>
    </DocsPage>
  );
}
