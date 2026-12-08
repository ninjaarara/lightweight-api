import "server-only";

import { NextRequest, NextResponse } from "next/server";

const API_BASE = (process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8081").replace(/\/$/, "");

export function cookieValue(request: NextRequest, name: string): string | undefined {
  return request.cookies.get(name)?.value;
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
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  }
}

export function unauthorized() {
  return NextResponse.json({ error: "unauthorized" }, {
    status: 401,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function csrfValid(request: NextRequest): Promise<boolean> {
  const headerToken = request.headers.get("x-csrf-token");
  const origin = request.headers.get("origin");
  if (!headerToken || !origin) return false;
  try {
    if (new URL(origin).origin !== new URL(request.url).origin) return false;
  } catch {
    return false;
  }

  const response = await fetch(`${API_BASE}/internal/admin/v1/auth/verify`, {
    method: "POST",
    headers: {
      cookie: request.headers.get("cookie") ?? "",
      "x-csrf-token": headerToken,
      "x-request-id": request.headers.get("x-request-id") ?? "not-provided",
    },
    cache: "no-store",
  }).catch(() => null);
  return response?.ok ?? false;
}

export async function backendAdminRequest(
  request: NextRequest,
  path: string,
  method: string,
): Promise<NextResponse> {
  const session = await validateSession(request);
  if (!session.ok) {
    if (session.status >= 500) {
      return NextResponse.json({ error: "authentication service unavailable" }, {
        status: 502,
        headers: { "Cache-Control": "no-store" },
      });
    }
    return unauthorized();
  }
  const identity = await session.clone().json().catch(() => null) as { id?: string } | null;

  if (!["GET", "HEAD"].includes(method) && !(await csrfValid(request))) {
    return NextResponse.json({ error: "csrf validation failed" }, {
      status: 403,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const token = process.env.ADMIN_API_TOKEN;
  if (!token || token.length < 32) {
    return NextResponse.json({ error: "admin service is not configured" }, { status: 503 });
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    Cookie: request.headers.get("cookie") ?? "",
    "X-Request-ID": request.headers.get("x-request-id") ?? "not-provided",
  };
  const csrf = request.headers.get("x-csrf-token");
  if (csrf) headers["X-CSRF-Token"] = csrf;
  if (identity?.id) headers["X-Admin-Actor"] = identity.id;
  if (method !== "GET" && method !== "HEAD") headers["Content-Type"] = "application/json";

  const target = `${API_BASE}${path}`;
  const upstream = await fetch(target, {
    method,
    headers,
    body: ["GET", "HEAD"].includes(method) ? undefined : await request.text(),
    cache: "no-store",
  }).catch(() => null);

  if (!upstream) {
    return NextResponse.json({ error: "API service unavailable" }, { status: 502 });
  }
  const body = upstream.status === 204 ? null : await upstream.text();
  return new NextResponse(body, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/json",
      "Cache-Control": "no-store",
    },
  });
}
