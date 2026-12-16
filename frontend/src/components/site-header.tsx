"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CommandSearch } from "./command-search";
import { IconArrowRight, IconArrowUpRight, IconBolt, IconClose, IconMenu, IconMoon, IconSun } from "./icons";

export function SiteHeader() {
  const pathname = usePathname();
  const currentPath = pathname.endsWith("/") ? pathname : `${pathname}/`;
  const isAdmin = pathname.startsWith("/dashboard/admin");
  const isLogin = pathname.startsWith("/dashboard/admin/login");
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
    { href: "/docs/", label: "Docs" },
    { href: "/docs/api-reference/", label: "API Reference" },
    { href: "/docs/services/", label: "Catalog" },
    { href: "/dashboard/admin/", label: "Console" },
  ];
  const adminLinks = [
    { href: "/dashboard/admin/", label: "Overview" },
    { href: "/docs/", label: "Documentation" },
    { href: "/", label: "Public website" },
  ];
  const links = isAdmin ? adminLinks : publicLinks;

  return (
    <header className={`site-header fuma-header ${isAdmin ? "site-header-admin" : ""}`}>
      <div className="container header-inner fuma-header-inner">
        <div className="fuma-header-left">
          {isLogin ? <span className="header-spacer" /> : (
            <a className="brand fuma-brand" href={isAdmin ? "/dashboard/admin/" : "/"} aria-label="Lightweight API home">
              <span className="brand-mark fuma-brand-mark"><IconBolt size={14} /></span>
              <span className="brand-wordmark">Lightweight API</span>
            </a>
          )}
          {!isLogin && (
            <>
              <span className="fuma-nav-divider" aria-hidden="true" />
              <nav className="nav-links fuma-nav-links" aria-label={isAdmin ? "Admin navigation" : "Main navigation"}>
                {links.map((link) => {
                  const active =
                    currentPath === link.href ||
                    (link.href === "/docs/" && pathname === "/docs") ||
                    (link.href === "/docs/services/" && pathname.startsWith("/docs/services")) ||
                    (link.href === "/docs/api-reference/" && pathname.startsWith("/docs/api-reference")) ||
                    (link.href === "/dashboard/admin/" && isAdmin);
                  return (
                    <a href={link.href} key={link.href} aria-current={active ? "page" : undefined}>
                      {link.label}
                    </a>
                  );
                })}
              </nav>
            </>
          )}
        </div>

        <div className="header-actions fuma-header-right">
          {!isLogin && <CommandSearch />}
          <button
            className="theme-toggle fuma-icon-toggle"
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            aria-pressed={theme === "light"}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          >
            {theme === "dark" ? <IconSun size={15} /> : <IconMoon size={15} />}
          </button>
          {isLogin ? (
            <Link className="button button-quiet" href="/">Back to site <IconArrowUpRight size={13} /></Link>
          ) : (
            <a className="button button-primary header-primary-link fuma-cta-btn" href={isAdmin ? "/" : "/docs/api-reference/#playground"}>
              <span>{isAdmin ? "Website" : "Playground"}</span>
            </a>
          )}
          {!isLogin && (
            <button
              className="mobile-menu-toggle"
              type="button"
              aria-label={menuOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={menuOpen}
              aria-controls="mobile-navigation"
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <IconClose size={17} /> : <IconMenu size={17} />}
            </button>
          )}
        </div>
      </div>

      {menuOpen && !isLogin && (
        <nav className="mobile-nav" id="mobile-navigation" aria-label="Mobile navigation">
          {links.map((link) => (
            <a href={link.href} key={link.href} aria-current={currentPath === link.href ? "page" : undefined}>
              <span>{link.label}</span>
              <IconArrowRight size={14} />
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}
