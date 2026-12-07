"use client";

import { useEffect, useState } from "react";

export function SiteHeader() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  useEffect(() => {
    const stored = window.localStorage.getItem("lightweight-api-theme");
    const preferred = stored === "light" || stored === "dark"
      ? stored
      : window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    setTheme(preferred);
    document.documentElement.dataset.theme = preferred;
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("lightweight-api-theme", next);
  }

  return (
    <header className="site-header">
      <div className="container header-inner">
        <a className="brand" href="/" aria-label="Lightweight API home">
          <span className="brand-mark">L</span>
          <span>Lightweight API<small>PLATFORM</small></span>
        </a>
        <nav className="nav-links" aria-label="Main navigation">
          <a href="/#features">Platform</a>
          <a href="/docs/">Documentation</a>
          <a href="/docs/api-reference/">API Reference</a>
          <a href="/admin/">Admin</a>
        </nav>
        <div className="header-actions">
          <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`} title="Toggle theme">
            {theme === "dark" ? "☼" : "☾"}
          </button>
          <a className="button button-quiet" href="/docs/getting-started/">Get started <span>↗</span></a>
        </div>
      </div>
    </header>
  );
}
