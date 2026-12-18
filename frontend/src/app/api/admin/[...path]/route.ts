import { NextRequest, NextResponse } from "next/server";
import { API_BASE, backendAdminRequest, cookieValue, jsonError, sameOrigin, unauthorized, validateSession } from "../../../../lib/admin-bff";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  const target = path.join("/");

  if (target === "me") {
    const response = await validateSession(request);
    const body = await response.text();
    return new NextResponse(body, {
      status: response.status,
      headers: {
        "Content-Type": response.headers.get("content-type") ?? "application/json",
        "Cache-Control": "no-store",
      },
    });
  }

  if (target === "resources") {
    const query = request.nextUrl.searchParams.toString();
    return backendAdminRequest(request, `/internal/admin/v1/resources${query ? `?${query}` : ""}`, "GET");
  }
  if (target === "overview") {
    return backendAdminRequest(request, "/internal/admin/v1/admin/overview", "GET");
  }
  if (target === "realtime") {
    const authCheck = await validateSession(request);
    if (!authCheck.ok) {
      return new NextResponse(await authCheck.text(), {
        status: authCheck.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    const token = process.env.ADMIN_API_TOKEN;
    if (!token || token.length < 32) return jsonError("admin service is not configured", 503);
    const upstream = await fetch(`${API_BASE}/internal/realtime`, {
      method: "GET",
      headers: {
        Cookie: request.headers.get("cookie") ?? "",
        Authorization: `Bearer ${token}`,
        Accept: "text/event-stream",
        "X-Request-ID": request.headers.get("x-request-id") ?? "not-provided",
      },
      cache: "no-store",
    }).catch(() => null);
    if (!upstream || !upstream.body) {
      return NextResponse.json({ error: "realtime stream unavailable" }, { status: 502 });
    }
    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  }
  if (target === "monitoring") {
    return backendAdminRequest(request, "/internal/admin/v1/admin/monitoring", "GET");
  }
  if (target === "host-metrics") {
    return backendAdminRequest(request, "/internal/admin/v1/admin/host-metrics", "GET");
  }
  if (target === "audit") {
    const query = request.nextUrl.searchParams.toString();
    return backendAdminRequest(request, `/internal/admin/v1/admin/audit${query ? `?${query}` : ""}`, "GET");
  }
  if (target === "sessions") {
    return backendAdminRequest(request, "/internal/admin/v1/admin/sessions", "GET");
  }
  if (target === "settings/security") {
    return backendAdminRequest(request, "/internal/admin/v1/settings/security", "GET");
  }
  if (target === "settings/api-keys") {
    return backendAdminRequest(request, "/internal/admin/v1/settings/api-keys", "GET");
  }
  return NextResponse.json({ error: "not found" }, { status: 404 });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  const target = path.join("/");

  if (target === "login") {
    if (!sameOrigin(request)) return jsonError("origin validation failed", 403);
    const upstream = await fetch(`${API_BASE}/internal/admin/v1/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": request.headers.get("user-agent") ?? "",
        "X-Request-ID": request.headers.get("x-request-id") ?? "not-provided",
      },
      body: await request.text(),
      cache: "no-store",
    }).catch(() => null);

    if (!upstream) return NextResponse.json({ error: "authentication service unavailable" }, { status: 502 });
    const response = NextResponse.json(await upstream.json().catch(() => ({ error: "invalid authentication response" })), {
      status: upstream.status,
      headers: { "Cache-Control": "no-store" },
    });
    for (const cookie of upstream.headers.getSetCookie()) response.headers.append("Set-Cookie", cookie);
    return response;
  }

  if (target === "logout") {
    // The Rust logout handler validates the session and CSRF pair atomically
    // while deleting the session, so only cheap local checks are needed here.
    if (!cookieValue(request, "lapi_session")) return unauthorized();
    if (!request.headers.get("x-csrf-token") || !sameOrigin(request)) {
      return jsonError("csrf validation failed", 403);
    }
    const upstream = await fetch(`${API_BASE}/internal/admin/v1/auth/logout`, {
      method: "POST",
      headers: {
        Cookie: request.headers.get("cookie") ?? "",
        "X-CSRF-Token": request.headers.get("x-csrf-token") ?? "",
        "X-Request-ID": request.headers.get("x-request-id") ?? "not-provided",
      },
      cache: "no-store",
    }).catch(() => null);
    if (!upstream) return NextResponse.json({ error: "authentication service unavailable" }, { status: 502 });
    const response = new NextResponse(null, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
    for (const cookie of upstream.headers.getSetCookie()) response.headers.append("Set-Cookie", cookie);
    return response;
  }

  if (target === "resources") {
    return backendAdminRequest(request, "/internal/admin/v1/resources", "POST");
  }
  if (target === "password") {
    return backendAdminRequest(request, "/internal/admin/v1/auth/password", "POST");
  }
  if (target === "settings/api-keys") {
    return backendAdminRequest(request, "/internal/admin/v1/settings/api-keys", "POST");
  }
  if (path.length === 4 && path[0] === "settings" && path[1] === "api-keys" && path[3] === "rotate") {
    return backendAdminRequest(request, `/internal/admin/v1/settings/api-keys/${encodeURIComponent(path[2])}/rotate`, "POST");
  }
  return NextResponse.json({ error: "not found" }, { status: 404 });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  if (path.length === 2 && path[0] === "resources") {
    return backendAdminRequest(request, `/internal/admin/v1/resources/${encodeURIComponent(path[1])}`, "PATCH");
  }
  if (path.length === 2 && path[0] === "settings" && path[1] === "security") {
    return backendAdminRequest(request, "/internal/admin/v1/settings/security", "PATCH");
  }
  if (path.length === 3 && path[0] === "settings" && path[1] === "api-keys") {
    return backendAdminRequest(request, `/internal/admin/v1/settings/api-keys/${encodeURIComponent(path[2])}`, "PATCH");
  }
  return NextResponse.json({ error: "not found" }, { status: 404 });
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  if (path.length === 3 && path[0] === "settings" && path[1] === "api-keys") {
    const query = request.nextUrl.searchParams.toString();
    return backendAdminRequest(
      request,
      `/internal/admin/v1/settings/api-keys/${encodeURIComponent(path[2])}${query ? `?${query}` : ""}`,
      "DELETE"
    );
  }
  if (path.length !== 2 || !["resources", "sessions"].includes(path[0])) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  const target = path[0] === "resources" ? "/internal/admin/v1/resources" : "/internal/admin/v1/admin/sessions";
  return backendAdminRequest(request, `${target}/${encodeURIComponent(path[1])}`, "DELETE");
}
