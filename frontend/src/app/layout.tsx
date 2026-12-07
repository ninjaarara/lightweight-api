import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lightweight API",
  description: "Operations console for the Lightweight API platform",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
