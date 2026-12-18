import "server-only";

import { NextRequest, NextResponse } from "next/server";

export const API_BASE = (process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8082").replace(/\/$/, "");
const SESSION_COOKIE = "lapi_session";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export function cookieValue(request: NextRequest, name: string): string | undefined {
  return request.cookies.get(name)?.value;
}

function firstHeaderValue(value: string | null): string | undefined {
  return value?.split(",")[0]?.trim() || undefined;
}

/**
 * The browser-visible origin of this deployment.
 *
 * Behind Nginx, Next.js receives plain HTTP on 127.0.0.1:3000, so
 * `request.url` may report `http://` even though the browser used HTTPS.
 * Prefer an explicit PUBLIC_ORIGIN, then the trusted proxy headers set by the
 * gateway, and only then fall back to the request URL.
 */
export function expectedOrigin(request: NextRequest): string | undefined {
  const configured = process.env.PUBLIC_ORIGIN?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      return undefined;
    }
  }
  if (process.env.NODE_ENV === "production") return undefined;
  try {
    const url = new URL(request.url);
    const proto = firstHeaderValue(request.headers.get("x-forwarded-proto")) ?? url.protocol.replace(/:$/, "");
    const host = firstHeaderValue(request.headers.get("x-forwarded-host"))
      ?? request.headers.get("host")
      ?? url.host;
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return undefined;
  }
}

/** Reject cross-site state-changing requests before they reach the backend. */
export function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const expected = expectedOrigin(request);
  if (!origin || !expected) return false;
  try {
    return new URL(origin).origin === expected;
  } catch {
    return false;
  }
}

export function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

export function unauthorized() {
  return jsonError("unauthorized", 401);
}

export async function validateSession(request: NextRequest): Promise<Response> {
  const cookie = request.headers.get("cookie") ?? "";
  try {
    return await fetch(`${API_BASE}/internal/admin/v1/auth/me`, {
      method: "GET",
      headers: { cookie, "x-request-id": request.headers.get("x-request-id") ?? "not-provided" },
      cache: "no-store",
    });
  } catch {
    return new Response(JSON.stringify({ error: "authentication service unavailable" }), {
      status: 503,
      headers: { "Content-Type": "application/json", ...NO_STORE },
    });
  }
}

/**
 * Proxy an authenticated admin request to the private Rust listener.
 *
 * The Rust middleware independently validates the bootstrap Bearer token,
 * the database-backed session and (for writes) the CSRF cookie/header pair,
 * and derives the audit actor from the session. The BFF therefore performs
 * only cheap local checks and forwards in a single round trip.
 */
export async function backendAdminRequest(
  request: NextRequest,
  path: string,
  method: string,
): Promise<NextResponse> {
  // Control-plane session OR dashboard (portal) session for admins.
  if (!cookieValue(request, SESSION_COOKIE) && !cookieValue(request, "lapi_user_session")) {
    return unauthorized();
  }

  const isRead = method === "GET" || method === "HEAD";
  if (!isRead) {
    const csrf = request.headers.get("x-csrf-token");
    if (!csrf || !sameOrigin(request)) return jsonError("csrf validation failed", 403);
  }

  const token = process.env.ADMIN_API_TOKEN;
  if (!token || token.length < 32) {
    return jsonError("admin service is not configured", 503);
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    Cookie: request.headers.get("cookie") ?? "",
    "X-Request-ID": request.headers.get("x-request-id") ?? "not-provided",
  };
  const csrf = request.headers.get("x-csrf-token");
  if (csrf) headers["X-CSRF-Token"] = csrf;
  if (!isRead) headers["Content-Type"] = "application/json";

  const upstream = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: isRead ? undefined : await request.text(),
    cache: "no-store",
  }).catch(() => null);

  if (!upstream) return jsonError("API service unavailable", 502);
  const body = upstream.status === 204 ? null : await upstream.text();
  return new NextResponse(body, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/json",
      ...NO_STORE,
    },
  });
}
