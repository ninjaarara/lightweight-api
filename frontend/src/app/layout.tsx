import type { Metadata } from "next";
import "./globals.css";
import { SiteHeader } from "../components/site-header";
import { SiteFooter } from "../components/site-footer";

export const metadata: Metadata = {
  title: {
    default: "Lightweight API — REST API Service Platform",
    template: "%s · Lightweight API",
  },
  description:
    "Explore and integrate Lightweight API services through a unified, versioned REST API. Start with the Melolo content API.",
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
