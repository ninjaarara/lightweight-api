"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export function SiteHeader() {
  const pathname = usePathname();
  const isAdmin = pathname.startsWith("/admin");
  const isLogin = pathname.startsWith("/admin/login");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const stored = window.localStorage.getItem("lightweight-api-theme");
    const preferred = stored === "light" || stored === "dark"
      ? stored
      : window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    setTheme(preferred);
    document.documentElement.dataset.theme = preferred;
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("lightweight-api-theme", next);
  }

  const publicLinks = [
    { href: "/#features", label: "Platform" },
    { href: "/docs/", label: "Documentation" },
    { href: "/docs/api-reference/", label: "API Reference" },
    { href: "/admin/", label: "Admin" },
  ];

  const adminLinks = [
    { href: "/admin/", label: "Dashboard" },
    { href: "/docs/", label: "Documentation" },
    { href: "/", label: "Public website" },
  ];

  const links = isAdmin ? adminLinks : publicLinks;

  return (
    <header className={`site-header ${isAdmin ? "site-header-admin" : ""}`}>
      <div className="container header-inner">
        {isLogin ? <span className="header-spacer" /> : (
          <a className="brand" href={isAdmin ? "/admin/" : "/"} aria-label="Lightweight API home">
            <span className="brand-mark">L</span>
            <span>Lightweight API<small>{isAdmin ? "CONTROL PLANE" : "PLATFORM"}</small></span>
          </a>
        )}
        {!isLogin && (
          <nav className="nav-links" aria-label={isAdmin ? "Admin navigation" : "Main navigation"}>
            {links.map((link) => <a href={link.href} key={link.href} aria-current={pathname === link.href || (link.href === "/admin/" && isAdmin) ? "page" : undefined}>{link.label}</a>)}
          </nav>
        )}
        <div className="header-actions">
          <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`} title="Toggle theme">
            {theme === "dark" ? "☼" : "☾"}
          </button>
          {isLogin ? (
            <a className="button button-quiet" href="/">Back to site <span>↗</span></a>
          ) : (
            <a className="button button-quiet header-primary-link" href={isAdmin ? "/" : "/docs/getting-started/"}>
              {isAdmin ? "Website" : "Get started"} <span>↗</span>
            </a>
          )}
          {!isLogin && (
            <button
              className="mobile-menu-toggle"
              type="button"
              aria-label={menuOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span>{menuOpen ? "×" : "☰"}</span>
            </button>
          )}
        </div>
      </div>
      {menuOpen && !isLogin && (
        <nav className="mobile-nav" aria-label="Mobile navigation">
          {links.map((link) => <a href={link.href} key={link.href}>{link.label}<span>→</span></a>)}
        </nav>
      )}
    </header>
  );
}
