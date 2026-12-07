import type { Metadata } from "next";
import "../app/globals.css";
import { SiteHeader } from "../components/site-header";
import { SiteFooter } from "../components/site-footer";

export const metadata: Metadata = {
  title: {
    default: "Lightweight API — A focused API platform",
    template: "%s · Lightweight API",
  },
  description:
    "A resource-efficient API platform built with Rust, Axum and PostgreSQL. Clear documentation, operational visibility and a dependable foundation.",
  applicationName: "Lightweight API",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <div className="site-shell">
          <SiteHeader />
          {children}
          <SiteFooter />
        </div>
      </body>
    </html>
  );
}
