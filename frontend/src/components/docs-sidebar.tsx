"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const dramaServices = [
  { href: "/docs/services/melolo/", label: "Melolo API" },
  { href: "/docs/services/mydrama/", label: "MyDrama API" },
  { href: "/docs/services/pinedrama/", label: "PineDrama API" },
  { href: "/docs/services/dramabox/", label: "DramaBox API" },
  { href: "/docs/services/reelshort/", label: "ReelShort API" },
  { href: "/docs/services/shortmax/", label: "ShortMax API" },
  { href: "/docs/services/goodshort/", label: "GoodShort API" },
  { href: "/docs/services/netshort/", label: "NetShort API" },
  { href: "/docs/services/flickreels/", label: "FlickReels API" },
];

export function DocsSidebar() {
  const pathname = usePathname();
  const current = pathname.endsWith("/") ? pathname : `${pathname}/`;
  const isDramaServiceActive = dramaServices.some((link) => link.href === current);
  const [dramaOpen, setDramaOpen] = useState(isDramaServiceActive);

  useEffect(() => {
    if (isDramaServiceActive) setDramaOpen(true);
  }, [isDramaServiceActive]);

  return (
    <aside className="docs-sidebar" aria-label="Documentation navigation">
      <small>DOCUMENTATION</small>
      <a className={current === "/docs/" ? "active" : undefined} href="/docs/">Overview</a>
      <a className={current === "/docs/getting-started/" ? "active" : undefined} href="/docs/getting-started/">Getting started</a>

      <small>API SERVICES</small>
      <a className={current === "/docs/services/" ? "active" : undefined} href="/docs/services/">All services</a>
      <a className={current === "/docs/services/downloader/" ? "active" : undefined} href="/docs/services/downloader/">Downloader API</a>
      <button
        type="button"
        aria-expanded={dramaOpen}
        onClick={() => setDramaOpen((open) => !open)}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          width: "100%",
          padding: "8px 12px",
          border: "1px solid transparent",
          borderRadius: "8px",
          background: isDramaServiceActive && !dramaOpen ? "rgba(99, 102, 241, 0.12)" : "transparent",
          color: isDramaServiceActive ? "var(--text)" : "var(--muted)",
          font: "inherit",
          fontSize: "0.92rem",
          fontWeight: isDramaServiceActive ? 600 : 500,
          cursor: "pointer",
          textAlign: "left",
        }}
      >
        <span>Drama <span style={{ opacity: 0.65, fontSize: "0.82em" }}>({dramaServices.length})</span></span>
        <span aria-hidden="true" style={{ fontSize: "0.8em", opacity: 0.75 }}>{dramaOpen ? "▾" : "▸"}</span>
      </button>
      {dramaOpen && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "2px",
            paddingLeft: "10px",
            marginLeft: "8px",
            borderLeft: "1px solid var(--line)",
          }}
        >
          {dramaServices.map((link) => (
            <a key={link.href} className={current === link.href ? "active" : undefined} href={link.href}>
              {link.label}
            </a>
          ))}
        </div>
      )}

      <small>REFERENCE</small>
      <a className={current === "/docs/api-reference/" ? "active" : undefined} href="/docs/api-reference/">API reference</a>
      <a href="/docs/api-reference/#playground">API playground</a>
      <a className={current === "/docs/changelog/" ? "active" : undefined} href="/docs/changelog/">Changelog</a>
    </aside>
  );
}
