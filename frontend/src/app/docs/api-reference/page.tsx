import type { Metadata } from "next";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards, Card } from "fumadocs-ui/components/card";
import { ApiReferenceExplorer } from "../../../components/api-reference-explorer";

export const metadata: Metadata = {
  title: "API Reference",
  description: "Complete public API v1 endpoint directory for all Lightweight API services.",
};

export default function ApiReferencePage() {
  return (
    <DocsPage full>
      <DocsTitle>API Reference</DocsTitle>
      <DocsDescription>
        Browse every versioned /api/v1 endpoint across Drama, Comics, Novels, and Universal Downloader. Filter by service, copy paths, or launch any route directly in the Playground.
      </DocsDescription>
      <DocsBody>
        <ApiReferenceExplorer />

        <Callout title="Need to test live responses?">
          Click <strong>Try →</strong> on any endpoint above or open the dedicated{" "}
          <strong>API Playground</strong> to inspect JSON payloads, play MP4/HLS streams, and preview comic galleries.
        </Callout>

        <Cards>
          <Card
            title="Open API Playground"
            description="Launch the full-width Interactive API Studio for live request testing."
            href="/docs/playground"
          />
          <Card
            title="Unified Content Catalog"
            description="Explore per-service guides across Drama, Comics, Novels, and Downloader."
            href="/docs/services"
          />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
