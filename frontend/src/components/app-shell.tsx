"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { SiteHeader } from "./site-header";
import { SiteFooter } from "./site-footer";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isFumaPage =
    pathname === "/" ||
    pathname.startsWith("/docs") ||
    pathname.startsWith("/pricing") ||
    pathname === "/login" ||
    pathname === "/register" ||
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/admin");

  // Public Home, Docs, and Developer Portal use Fumadocs layouts.
  // Admin Console keeps its dedicated <SiteHeader> & <SiteFooter>.
  if (isFumaPage) {
    return <>{children}</>;
  }

  return (
    <div className="site-shell">
      <SiteHeader />
      {children}
      <SiteFooter />
    </div>
  );
}
