"use client";

import { useState } from "react";
import { CodeHighlight } from "./code-highlight";
import { Check, Copy } from "lucide-react";

const SNIPPETS = {
  curl: `curl -X GET "https://api.suraweb.tech/api/v1/dramabox/home?language=id" \\
  -H "Authorization: Bearer YOUR_API_TOKEN" \\
  -H "Accept: application/json"`,
  js: `const res = await fetch(
  "https://api.suraweb.tech/api/v1/dramabox/home?language=id",
  { headers: { Authorization: "Bearer YOUR_API_TOKEN" } }
);
const data = await res.json();`,
  python: `import requests

res = requests.get(
  "https://api.suraweb.tech/api/v1/dramabox/home",
  params={"language": "id"},
  headers={"Authorization": "Bearer YOUR_API_TOKEN"},
)
print(res.json())`,
} as const;

const SAMPLE_RESPONSE = `{
  "status": "success",
  "service": "dramabox",
  "language": "id",
  "items": [
    {
      "book_id": "41000119953",
      "title": "The Billionaire's Secret Contract",
      "episodes": 84,
      "stream_formats": ["720p MP4", "1080p HLS"]
    }
  ]
}`;

export function HeroCodePreview() {
  const [tab, setTab] = useState<"curl" | "js" | "python">("curl");
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(SNIPPETS[tab]);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { /* ignore */ }
  }

  return (
    <div className="overflow-hidden rounded-xl border border-fd-border bg-[#0c0c0e] text-zinc-100" aria-label="Example API request">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.02] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-400">
            GET
          </span>
          <code className="truncate font-mono text-xs text-zinc-200">/api/v1/dramabox/home</code>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            200 OK · 142ms
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/15 text-zinc-400 transition-colors hover:border-white/30 hover:text-white"
            aria-label="Copy code snippet"
            title="Copy snippet"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      <div className="flex gap-1 border-b border-white/10 px-3" role="tablist">
        {(
          [
            ["curl", "cURL"],
            ["js", "JavaScript"],
            ["python", "Python"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`border-b-2 px-2.5 py-2 text-xs font-medium transition-colors ${
              tab === id
                ? "border-white text-white"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <CodeHighlight code={SNIPPETS[tab]} language={tab} />

      <div className="flex items-center justify-between border-y border-white/10 bg-white/[0.02] px-4 py-1.5 font-mono text-[10px] tracking-wider text-zinc-400">
        <span>RESPONSE BODY</span>
        <span>application/json</span>
      </div>

      <CodeHighlight code={SAMPLE_RESPONSE} language="json" />
    </div>
  );
}
