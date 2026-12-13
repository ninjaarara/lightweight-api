import type { Metadata } from "next";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards, Card } from "fumadocs-ui/components/card";
import { PlaygroundClient } from "../../../components/playground-client";

export const metadata: Metadata = {
  title: "API Playground",
  description:
    "Interactive API Studio to test live /api/v1/* endpoints, MP4/HLS streams, comic chapter galleries, and universal downloaders.",
};

export default function ApiPlaygroundPage() {
  return (
    <DocsPage full>
      <DocsTitle>API Playground</DocsTitle>
      <DocsDescription>
        Send live HTTP requests to any Lightweight API v1 endpoint directly in your browser — with inline MP4/HLS video playback, comic chapter image galleries, and one-click download links.
      </DocsDescription>
      <DocsBody>
        <PlaygroundClient />

        <Callout title="Authentication">
          When API-key enforcement is enabled, paste your managed Bearer key into the Authorization field above. Requests are executed live against the API gateway.
        </Callout>

        <Cards>
          <Card
            title="API Reference"
            description="Browse the complete searchable index of all public /api/v1/* endpoints."
            href="/docs/api-reference"
          />
          <Card
            title="Unified Content Catalog"
            description="Explore per-service documentation across Drama, Comics, Novels, and Downloader."
            href="/docs/services"
          />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
