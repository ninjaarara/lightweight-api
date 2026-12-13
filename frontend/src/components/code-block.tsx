"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

interface CodeBlockProps {
  children: string;
  lang?: string;
  title?: string;
}

export function CodeBlock({ children, lang = "bash", title }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(children.trim());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="my-4 overflow-hidden rounded-xl border border-fd-border bg-fd-card">
      <div className="flex items-center justify-between border-b border-fd-border bg-fd-secondary/60 px-3.5 py-2">
        <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-fd-muted-foreground">
          {title ?? lang}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code snippet"
          className="inline-flex items-center gap-1.5 rounded-md border border-fd-border bg-fd-background px-2.5 py-1 font-mono text-[11px] font-medium text-fd-foreground transition-colors hover:bg-fd-accent"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-500" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3 opacity-70" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="m-0 overflow-x-auto bg-transparent p-4 font-mono text-[12.5px] leading-relaxed text-fd-foreground">
        <code>{children.trim()}</code>
      </pre>
    </div>
  );
}
