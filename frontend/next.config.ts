import type { NextConfig } from "next";

const apiPublicUrl = (process.env.API_PUBLIC_URL ?? "http://127.0.0.1:8080").replace(/\/$/, "");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: true,
  experimental: { proxyTimeout: 180000 },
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
