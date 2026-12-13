import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards, Card } from "fumadocs-ui/components/card";
import { CodeBlock } from "../../../../../components/code-block";
import {
  DOWNLOADER_PLATFORMS,
  getDownloaderPlatform,
} from "../../../../../lib/downloader-docs";

const BASE = "https://api.suraweb.tech";

export function generateStaticParams() {
  return DOWNLOADER_PLATFORMS.map((p) => ({ platform: p.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ platform: string }>;
}): Promise<Metadata> {
  const { platform } = await params;
  const doc = getDownloaderPlatform(platform);
  if (!doc) return { title: "Downloader not found" };
  return {
    title: doc.name,
    description: doc.lead,
  };
}

export default async function DownloaderPlatformPage({
  params,
}: {
  params: Promise<{ platform: string }>;
}) {
  const { platform } = await params;
  const doc = getDownloaderPlatform(platform);
  if (!doc) notFound();

  const toc = [
    { title: "Endpoint", url: "#endpoint", depth: 2 },
    { title: "Query Parameters", url: "#parameters", depth: 2 },
    { title: "Capabilities", url: "#capabilities", depth: 2 },
    { title: "Example Response", url: "#response", depth: 2 },
  ];

  const curlCmd = `curl -G "${BASE}${doc.endpoint}" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  --data-urlencode "url=${doc.exampleUrl}"`;

  return (
    <DocsPage toc={toc}>
      <DocsTitle>{doc.name}</DocsTitle>
      <DocsDescription>{doc.lead}</DocsDescription>
      <DocsBody>
        <div className="docs-service-summary">
          <div>
            <small>CATEGORY</small>
            <strong>{doc.category}</strong>
          </div>
          <div>
            <small>ENDPOINT</small>
            <strong>{doc.endpoint}</strong>
          </div>
          <div>
            <small>OUTPUT FORMAT</small>
            <strong>{doc.format}</strong>
          </div>
        </div>

        <h2 id="endpoint">Endpoint</h2>
        <div className="docs-endpoint-card">
          <div className="docs-endpoint-heading">
            <span className="method-chip method-get">GET</span>
            <code>{doc.endpoint}?url=&#123;media_url&#125;</code>
          </div>
          <p>{doc.lead}</p>
          <CodeBlock title="cURL">{curlCmd}</CodeBlock>
        </div>

        <h2 id="parameters">Query Parameters</h2>
        <div className="endpoint-table-wrap">
          <table className="endpoint-table">
            <thead>
              <tr>
                <th>Parameter</th>
                <th>Type</th>
                <th>Required</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>url</code>
                </td>
                <td>string</td>
                <td>Yes</td>
                <td>URL-encoded public {doc.name.replace(" Downloader", "")} link.</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h2 id="capabilities">Capabilities</h2>
        <ul>
          {doc.capabilities.map((cap) => (
            <li key={cap}>{cap}</li>
          ))}
        </ul>

        <h2 id="response">Example Response</h2>
        <CodeBlock title="JSON · 200 OK" lang="json">
          {doc.sampleResponse}
        </CodeBlock>

        <Callout title="Auto-detect Alternative">
          You can also send the same URL to <code>/api/v1/downloader?url=...</code> and the API will
          automatically route it to <code>{doc.endpoint}</code>.
        </Callout>

        <Cards>
          <Card
            title="Test in API Playground"
            description={`Run a live ${doc.name} request and inspect direct download links in your browser.`}
            href="/docs/playground"
          />
          <Card
            title="All 19 Downloader Platforms"
            description="Return to the Universal Downloader overview to browse all supported platforms."
            href="/docs/services/downloader"
          />
        </Cards>

        <p className="mt-4 text-xs text-fd-muted-foreground">
          Need another format? Browse the{" "}
          <Link href="/docs/api-reference">API Reference</Link>.
        </p>
      </DocsBody>
    </DocsPage>
  );
}
