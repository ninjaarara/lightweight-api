"use client";

import type { ReactNode } from "react";
import { useMemo } from "react";

const JSON_TOKEN_RE = /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g;
const CURL_TOKEN_RE = /(\bcurl\b|-[a-zA-Z]+|"[^"]*")/g;
const CODE_TOKEN_RE = /(\b(?:const|await|fetch|import|from|return|async|def|headers|print|res|data|requests)\b|"[^"]*"|'[^']*')/g;

function highlightJson(code: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  JSON_TOKEN_RE.lastIndex = 0;
  while ((match = JSON_TOKEN_RE.exec(code)) !== null) {
    if (match.index > lastIndex) nodes.push(code.slice(lastIndex, match.index));
    const token = match[0];
    let cls = "tok-num";
    if (token.startsWith('"')) cls = match[2] ? "tok-key" : "tok-str";
    else if (token === "true" || token === "false") cls = "tok-bool";
    else if (token === "null") cls = "tok-null";
    nodes.push(<span key={key++} className={cls}>{token}</span>);
    lastIndex = match.index + token.length;
  }
  if (lastIndex < code.length) nodes.push(code.slice(lastIndex));
  return nodes;
}

function highlightCurl(code: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  CURL_TOKEN_RE.lastIndex = 0;
  while ((match = CURL_TOKEN_RE.exec(code)) !== null) {
    if (match.index > lastIndex) nodes.push(code.slice(lastIndex, match.index));
    const token = match[0];
    let cls = "tok-str";
    if (token === "curl") cls = "tok-cmd";
    else if (token.startsWith("-")) cls = "tok-flag";
    else if (token.startsWith('"http')) cls = "tok-url";
    nodes.push(<span key={key++} className={cls}>{token}</span>);
    lastIndex = match.index + token.length;
  }
  if (lastIndex < code.length) nodes.push(code.slice(lastIndex));
  return nodes;
}

function highlightGeneric(code: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  CODE_TOKEN_RE.lastIndex = 0;
  while ((match = CODE_TOKEN_RE.exec(code)) !== null) {
    if (match.index > lastIndex) nodes.push(code.slice(lastIndex, match.index));
    const token = match[0];
    const cls = token.startsWith('"') || token.startsWith("'") ? "tok-str" : "tok-cmd";
    nodes.push(<span key={key++} className={cls}>{token}</span>);
    lastIndex = match.index + token.length;
  }
  if (lastIndex < code.length) nodes.push(code.slice(lastIndex));
  return nodes;
}

export function CodeHighlight({
  code,
  language,
  maxHeight,
}: {
  code: string;
  language: "json" | "curl" | "js" | "python";
  maxHeight?: string;
}) {
  const rendered = useMemo(() => {
    // A large response can create hundreds of thousands of React elements.
    // Rendering it as plain text preserves the complete response and stays responsive.
    if (code.length > 100_000) return code;
    if (language === "curl") return highlightCurl(code);
    if (language === "js" || language === "python") return highlightGeneric(code);
    const trimmed = code.trimStart();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) return highlightJson(code);
    return code;
  }, [code, language]);

  return (
    <pre
      className="code-block code-highlighted"
      style={{
        margin: 0,
        borderRadius: 0,
        border: "none",
        maxHeight: maxHeight ?? undefined,
        overflow: "auto",
      }}
    >
      {rendered}
    </pre>
  );
}
