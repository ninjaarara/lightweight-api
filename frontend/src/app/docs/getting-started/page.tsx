import type { Metadata } from "next";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { Callout } from "fumadocs-ui/components/callout";
import { Cards, Card } from "fumadocs-ui/components/card";
import { CodeBlock } from "../../../components/code-block";

export const metadata: Metadata = {
  title: "Getting Started",
  description: "Make your first authenticated request to Lightweight API.",
};

const baseUrl = "https://api.suraweb.tech";

const toc = [
  { title: "1. API Base URL", url: "#base-url", depth: 2 },
  { title: "2. Authentication", url: "#authentication", depth: 2 },
  { title: "3. Your First Request", url: "#first-request", depth: 2 },
  { title: "4. Search a Service Catalog", url: "#search", depth: 2 },
  { title: "5. Status Codes", url: "#status-codes", depth: 2 },
];

export default function GettingStartedPage() {
  return (
    <DocsPage toc={toc}>
      <DocsTitle>Getting Started</DocsTitle>
      <DocsDescription>
        Use the API base URL, include your Bearer credential, and call any v1 service endpoint in under a minute.
      </DocsDescription>
      <DocsBody>
        <h2 id="base-url">1. API Base URL</h2>
        <div className="docs-inline-value">
          <span>Production</span>
          <code>{baseUrl}</code>
        </div>
        <p>
          All service endpoints are versioned under <code>/api/v1</code>. For example, the Melolo search endpoint is{" "}
          <code>/api/v1/melolo/search</code>.
        </p>

        <h2 id="authentication">2. Authentication</h2>
        <p>Protected endpoints expect a Bearer credential in the HTTP Authorization header.</p>
        <CodeBlock title="HTTP Header">{`Authorization: Bearer YOUR_API_TOKEN`}</CodeBlock>
        <Callout title="Keep your API key private">
          Store your Bearer key in server-side environment variables and never expose live tokens in client-side browser bundles or public repositories.
        </Callout>

        <h2 id="first-request">3. Your First Request</h2>
        <p>Check the public API identity endpoint (no authentication required):</p>
        <CodeBlock title="cURL · Health / Identity">{`curl -i ${baseUrl}/api/v1`}</CodeBlock>
        <p>Then request Melolo genres using an authorized Bearer token:</p>
        <CodeBlock title="cURL · Authenticated Request">{`curl -i \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Accept: application/json" \\
  "${baseUrl}/api/v1/melolo/genres?language=id"`}</CodeBlock>

        <h2 id="search">4. Search a Service Catalog</h2>
        <CodeBlock title="cURL · Search Catalog">{`curl -G "${baseUrl}/api/v1/melolo/search" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Accept: application/json" \\
  --data-urlencode "q=drama" \\
  --data-urlencode "limit=10" \\
  --data-urlencode "offset=0"`}</CodeBlock>

        <h2 id="status-codes">5. Status Codes</h2>
        <div className="docs-status-list">
          <div><code>200</code><span>Request succeeded.</span></div>
          <div><code>400</code><span>Invalid query, identifier, or request parameter.</span></div>
          <div><code>401</code><span>Missing or invalid Bearer credential.</span></div>
          <div><code>404</code><span>Requested series, episode, or content was not found.</span></div>
          <div><code>416</code><span>Requested video byte range is not satisfiable.</span></div>
          <div><code>502</code><span>Content gateway returned an invalid or unavailable response.</span></div>
        </div>

        <Cards>
          <Card
            title="Explore Drama & Novel Services"
            description="Browse endpoints, language options, and streaming formats across all 9 Drama services."
            href="/docs/services/melolo"
          />
          <Card
            title="Open API Playground"
            description="Send live requests and inspect JSON, video streams, and comic galleries directly in your browser."
            href="/docs/playground"
          />
        </Cards>
      </DocsBody>
    </DocsPage>
  );
}
