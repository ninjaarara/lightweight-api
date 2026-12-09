"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function SiteHeader() {
  const pathname = usePathname();
  const currentPath = pathname.endsWith("/") ? pathname : `${pathname}/`;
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

  useEffect(() => setMenuOpen(false), [pathname]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("lightweight-api-theme", next);
  }

  const publicLinks = [
    { href: "/docs/services/", label: "Services" },
    { href: "/docs/", label: "Documentation" },
    { href: "/docs/api-reference/", label: "API reference" },
    { href: "/admin/", label: "Console" },
  ];
  const adminLinks = [
    { href: "/admin/", label: "Overview" },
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
            <span>Lightweight API<small>{isAdmin ? "CONTROL PLANE" : "API PLATFORM"}</small></span>
          </a>
        )}
        {!isLogin && (
          <nav className="nav-links" aria-label={isAdmin ? "Admin navigation" : "Main navigation"}>
            {links.map((link) => (
              <a href={link.href} key={link.href}
                aria-current={currentPath === link.href || (link.href === "/admin/" && isAdmin) ? "page" : undefined}>
                {link.label}
              </a>
            ))}
          </nav>
        )}
        <div className="header-actions">
          <button className="theme-toggle" type="button" onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            aria-pressed={theme === "light"} title={`Current theme: ${theme}. Switch theme`}>
            <span aria-hidden="true">{theme === "dark" ? "☼" : "☾"}</span>
          </button>
          {isLogin ? (
            <Link className="button button-quiet" href="/">Back to site <span>↗</span></Link>
          ) : (
            <a className="button button-quiet header-primary-link" href={isAdmin ? "/" : "/docs/getting-started/"}>
              {isAdmin ? "Website" : "Get started"} <span>↗</span>
            </a>
          )}
          {!isLogin && (
            <button className="mobile-menu-toggle" type="button"
              aria-label={menuOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={menuOpen} aria-controls="mobile-navigation"
              onClick={() => setMenuOpen((open) => !open)}>
              <span aria-hidden="true">{menuOpen ? "×" : "☰"}</span>
            </button>
          )}
        </div>
      </div>
      {menuOpen && !isLogin && (
        <nav className="mobile-nav" id="mobile-navigation" aria-label="Mobile navigation">
          {links.map((link) => (
            <a href={link.href} key={link.href}
              aria-current={pathname === link.href || (link.href === "/admin/" && isAdmin) ? "page" : undefined}>
              {link.label}<span aria-hidden="true">→</span>
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}
