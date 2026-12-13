import type { Metadata } from "next";
import { Geist, Geist_Mono, Noto_Serif_Display } from "next/font/google";
import { RootProvider } from "fumadocs-ui/provider";
import "./globals.css";
import { AppShell } from "../components/app-shell";

const fontSans = Geist({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const fontSerif = Noto_Serif_Display({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Lightweight API — REST API Service Platform",
    template: "%s · Lightweight API",
  },
  description:
    "One unified, versioned REST API for 9 short-drama platforms, 5 Indonesian comic & manga catalogs, web novels, and a 19-platform universal downloader.",
  applicationName: "Lightweight API",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${fontSans.variable} ${fontMono.variable} ${fontSerif.variable}`}
      suppressHydrationWarning
    >
      <body className="flex min-h-screen flex-col">
        <RootProvider>
          <AppShell>{children}</AppShell>
        </RootProvider>
      </body>
    </html>
  );
}
