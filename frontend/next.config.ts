import type { NextConfig } from "next";

const apiPublicUrl = (process.env.API_PUBLIC_URL ?? "http://127.0.0.1:8080").replace(/\/$/, "");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  distDir: process.env.NEXT_BUILD_DIR || ".next",
  compress: true,
  experimental: { proxyTimeout: 180000 },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Content-Security-Policy", value: `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; script-src 'self' 'unsafe-inline' ${process.env.NODE_ENV === "development" ? "'unsafe-eval' " : ""}https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; connect-src 'self' https:; frame-src 'self' https:; font-src 'self' data:; worker-src 'self' blob:` },
    ] }];
  },
  async rewrites() {
    // Behind Nginx in production, /api/v1/* is routed directly to Rust (:8080).
    // These rewrites let local `next dev` / `next start` forward public API
    // routes seamlessly without requiring a local Nginx proxy.
    return [
      { source: "/api/v1", destination: `${apiPublicUrl}/api/v1` },
      { source: "/api/v1/:path*", destination: `${apiPublicUrl}/api/v1/:path*` },
      { source: "/media", destination: `${apiPublicUrl}/media` },
      { source: "/health", destination: `${apiPublicUrl}/health` },
      { source: "/ready", destination: `${apiPublicUrl}/ready` },
    ];
  },
};

export default nextConfig;
