"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type AdminUser = { id: string; username: string; role: string };
type Resource = { id: string; name: string; data: Record<string, unknown>; created_at: string };
type AuditEvent = { id: number; event_type: string; created_at: string; username: string | null; metadata: Record<string, unknown> };
type AdminSession = { id: string; created_at: string; expires_at: string; last_seen_at: string; user_agent: string | null; current: boolean };
type Monitoring = { generated_at: number; request_total: number; requests_in_flight: number; latency: { average_ms: number | null; p50_ms: number | null; p95_ms: number | null; p99_ms: number | null; observations: number }; status_counts: Record<string, number>; traffic?: { unique_visitors_24h?: number; requests_since_start?: number; bytes_since_start?: number; visitors_hourly?: number[]; requests_hourly?: number[]; bytes_hourly?: number[] }; database_pool: { size: number; idle: number } };
type HostMetrics = { configured: boolean; available?: boolean; generated_at: number; cpu_usage_percent?: number | null; memory_used_percent?: number | null; filesystem_used_percent?: number | null; network_receive_bytes_per_second?: number | null; network_transmit_bytes_per_second?: number | null; nginx_requests_per_second?: number | null; nginx_connections_active?: number | null; nginx_connections_waiting?: number | null; message?: string };

function csrfToken() {
  const c = document.cookie;
  return (
    c.split("; ").find((item) => item.startsWith("lapi_csrf="))?.split("=")[1] ??
    c.split("; ").find((item) => item.startsWith("lapi_user_csrf="))?.split("=")[1] ??
    ""
  );
}

async function adminFetch(path: string, init: RequestInit = {}) {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (!["GET", "HEAD"].includes(method)) headers.set("X-CSRF-Token", csrfToken());
  return fetch(`/api/admin/${path}`, { ...init, headers, credentials: "same-origin", cache: "no-store" });
}

const INPUT =
  "h-10 w-full rounded-xl border border-fd-border bg-fd-background px-4 text-sm text-fd-foreground outline-none transition-colors focus:border-fd-primary";
const BTN_PRIMARY =
  "inline-flex h-10 items-center justify-center rounded-xl bg-fd-primary px-5 text-sm font-semibold text-fd-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:opacity-60";
const BTN_QUIET =
  "inline-flex h-10 items-center justify-center rounded-xl border border-fd-border bg-fd-card px-4 text-sm font-semibold text-fd-muted-foreground transition-colors hover:border-fd-primary hover:text-fd-foreground disabled:opacity-60";
const BTN_DANGER =
  "inline-flex items-center rounded-lg border border-fd-border px-2.5 py-1.5 text-xs font-medium text-fd-muted-foreground transition-colors hover:border-red-500/50 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-50";
const PANEL = "rounded-2xl border border-fd-border bg-fd-card p-6";
const STAT = "min-w-0 rounded-2xl border border-fd-border bg-fd-card p-5";
const EYEBROW = "font-mono text-[10px] font-bold uppercase tracking-[0.13em] text-fd-primary";
const COUNT =
  "inline-block rounded-lg border border-fd-border px-2.5 py-1 font-mono text-[10px] text-fd-muted-foreground";
const ALERT =
  "rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500";

function Stat({ label, value, note, accent = false }: { label: string; value: string; note: string; accent?: boolean }) {
  return (
    <article className={STAT}>
      <span className="block font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-fd-muted-foreground">{label}</span>
      <strong className={`mt-2.5 block text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] ${accent ? "text-emerald-400" : "text-fd-foreground"}`}>{value}</strong>
      <small className="mt-1 block text-[11px] text-fd-muted-foreground">{note}</small>
    </article>
  );
}

function AuditRow({ title, meta, action }: { title: string; meta: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-fd-border bg-fd-muted px-3 py-2.5">
      <span className="h-2 w-2 shrink-0 rounded-full bg-fd-primary" />
      <div className="min-w-0 flex-1">
        <strong className="block truncate text-sm text-fd-foreground">{title}</strong>
        <small className="block truncate text-xs text-fd-muted-foreground">{meta}</small>
      </div>
      {action}
    </div>
  );
}

function Sparkline({ values, unit }: { values: number[]; unit?: "bytes" }) {
  const W = 280, H = 64, PAD = 4;
  const data = values.length ? values : [0, 0];
  const max = Math.max(...data, 1);
  const n = data.length;
  const pts = data.map((v, i) => {
    const x = PAD + (i * (W - 2 * PAD)) / Math.max(n - 1, 1);
    const y = H - PAD - (v / max) * (H - 2 * PAD);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = pts.join(" ");
  const area = `${PAD},${H - PAD} ${line} ${W - PAD},${H - PAD}`;
  const label = (v: number) => (unit === "bytes" ? `${(v / 1024 / 1024).toFixed(1)} MB` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label="24h chart">
      <polygon points={area} fill="#3b82f6" opacity="0.12" />
      <polyline points={line} fill="none" stroke="#3b82f6" strokeWidth="1.5" strokeLinejoin="round" />
      <text x={PAD} y={12} fontSize="9" fill="#8a8a80">{label(Math.max(...data))}</text>
    </svg>
  );
}

function TrafficCard({ label, value, note, values, unit }: { label: string; value: string; note: string; values: number[]; unit?: "bytes" }) {
  return (
    <div className="rounded-2xl border border-fd-border bg-fd-card p-5">
      <div className="text-sm text-fd-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold tracking-tight text-fd-foreground">{value}</div>
      <div className="mt-0.5 text-xs text-fd-muted-foreground">{note}</div>
      <Sparkline values={values} unit={unit} />
    </div>
  );
}

export function AdminWorkspace() {
  const router = useRouter();
  const [user, setUser] = useState<AdminUser | null>(null);
  const [resources, setResources] = useState<Resource[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [sessions, setSessions] = useState<AdminSession[]>([]);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [overview, setOverview] = useState<{ resources: number; database: string } | null>(null);
  const [monitoring, setMonitoring] = useState<Monitoring | null>(null);
  const [hostMetrics, setHostMetrics] = useState<HostMetrics | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);

  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const identity = await adminFetch("me");
      if (identity.status === 401) { setNeedsLogin(true); setLoading(false); return; }
      if (!identity.ok) throw new Error("Unable to validate administrator session.");
      setUser(await identity.json());

      const [overviewResponse, resourcesResponse, auditResponse, monitoringResponse, sessionsResponse  , hostResponse] = await Promise.all([
        adminFetch("overview"),
        adminFetch("resources?limit=50"),
        adminFetch("audit?limit=30"),
        adminFetch("monitoring"),
        adminFetch("sessions"),
        adminFetch("host-metrics"),
              ]);
      const responses = [overviewResponse, resourcesResponse, auditResponse, monitoringResponse, sessionsResponse  , hostResponse];
      if (responses.some((response) => response.status === 401)) {
        setNeedsLogin(true);
        return;
      }
      if (responses.some((response) => !response.ok)) throw new Error("Unable to load API administration data.");
      setOverview(await overviewResponse.json());
      setResources(await resourcesResponse.json());
      setAuditEvents(await auditResponse.json());
      setMonitoring(await monitoringResponse.json());
      setSessions(await sessionsResponse.json());
      setHostMetrics(await hostResponse.json());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "An unexpected error occurred.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [router]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!user) return;
    const refresh = async () => {
      try {
        const [response, hostResponse] = await Promise.all([adminFetch("monitoring"), adminFetch("host-metrics")]);
        if (response.status === 401 || hostResponse.status === 401) {
          setNeedsLogin(true);
          return;
        }
        if (response.ok) setMonitoring(await response.json());
        if (hostResponse.ok) setHostMetrics(await hostResponse.json());
      } catch {
        // Keep the last known telemetry visible; the next interval retries automatically.
      }
    };
    const timer = window.setInterval(() => { void refresh(); }, 10000);
    return () => window.clearInterval(timer);
  }, [user, router]);

  async function createResource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError("");
    try {
      const response = await adminFetch("resources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), data: {} }),
      });
      if (!response.ok) throw new Error("Resource could not be created.");
      setName("");
      await load({ silent: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create resource.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteResource(id: string) {
    if (!window.confirm("Delete this resource? This action cannot be undone.")) return;
    try {
      const response = await adminFetch(`resources/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (response.status === 401) { setNeedsLogin(true); return; }
      if (!response.ok) throw new Error("Resource could not be deleted.");
      await load({ silent: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Resource could not be deleted.");
    }
  }
  async function renameResource(resource: Resource) {
    const nextName = window.prompt("New resource name", resource.name);
    if (nextName === null || !nextName.trim() || nextName.trim() === resource.name) return;
    try {
      const response = await adminFetch(`resources/${encodeURIComponent(resource.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: nextName.trim() }),
      });
      if (response.status === 401) { setNeedsLogin(true); return; }
      if (!response.ok) throw new Error("Resource could not be updated.");
      await load({ silent: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Resource could not be updated.");
    }
  }

  async function logout() {
    setError("");
    try {
      const response = await adminFetch("logout", { method: "POST" });
      if (!response.ok) {
        setError("Unable to end the session. Please retry.");
        return;
      }
      setNeedsLogin(true);
      router.refresh();
    } catch {
      setError("Authentication service is unavailable. The session was not confirmed as revoked.");
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword.length < 12) { setError("New password must contain at least 12 characters."); return; }
    setPasswordBusy(true);
    setError("");
    try {
      const response = await adminFetch("password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error ?? "Password could not be changed.");
      }
      setCurrentPassword("");
      setNewPassword("");
      await load({ silent: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Password could not be changed.");
    } finally {
      setPasswordBusy(false);
    }
  }

  async function revokeSession(id: string) {
    if (!window.confirm("Revoke this administrator session?")) return;
    try {
      const response = await adminFetch(`sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (response.status === 401) { setNeedsLogin(true); return; }
      if (!response.ok) throw new Error("Session could not be revoked.");
      await load({ silent: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Session could not be revoked.");
    }
  }

  if (needsLogin) {
    return (
      <main className="my-12 w-full max-w-md mx-auto">
        <div className="space-y-3 rounded-2xl border border-fd-border bg-fd-card p-8 text-center">
          <div className={EYEBROW}>LIGHTWEIGHT API / CONTROL PLANE</div>
          <h1 className="text-lg font-semibold tracking-tight text-fd-foreground">Session expired</h1>
          <p className="text-sm text-fd-muted-foreground">Your session is no longer valid. Sign in again to open the console.</p>
          <a href="/dashboard" className={`inline-flex mt-2 ${BTN_PRIMARY}`}>Go to sign-in</a>
        </div>
      </main>
    );
  }

  return (
    <main className="space-y-4 pb-2">
      <nav className="sticky top-[var(--fd-nav-height,56px)] z-10 -mx-2 flex flex-wrap gap-1 rounded-2xl border border-fd-border bg-fd-card/95 px-2 py-1.5 backdrop-blur" aria-label="Dashboard sections">
        {[
          ["#admin-monitoring", "Monitoring"],
          ["#admin-resources", "Resources"],
          ["#admin-sessions", "Sessions"],
          ["#admin-security", "Account security"],
          ["#admin-audit", "Audit trail"],
        ].map(([href, label]) => (
          <a key={href} href={href} className="rounded-lg px-3 py-1.5 text-[13px] font-medium text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-foreground">{label}</a>
        ))}
      </nav>
      {error && <div className={ALERT} role="alert">{error}</div>}
      {loading ? (
        <div className={PANEL + " animate-pulse text-sm text-fd-muted-foreground"}>Loading secure workspace…</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <Stat label="API resources" value={overview?.resources != null ? String(overview.resources) : "—"} note="Current database count" />
            <Stat label="Database" value={overview?.database ?? "—"} note={`Pool ${monitoring?.database_pool.size ?? "—"} total · ${monitoring?.database_pool.idle ?? "—"} idle`} accent />
            <Stat label="Requests observed" value={monitoring?.request_total.toLocaleString() ?? "—"} note={`${monitoring?.requests_in_flight ?? "—"} currently in flight · refresh 10s`} />
            <Stat label="API latency p95" value={monitoring?.latency.p95_ms != null ? `${monitoring.latency.p95_ms.toFixed(1)} ms` : "—"} note={`p50 ${monitoring?.latency.p50_ms != null ? `${monitoring.latency.p50_ms.toFixed(1)} ms` : "—"} · p99 ${monitoring?.latency.p99_ms != null ? `${monitoring.latency.p99_ms.toFixed(1)} ms` : "—"}`} />
          </div>

          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
            <TrafficCard label="Unique Visitors" value={monitoring?.traffic?.unique_visitors_24h != null ? String(monitoring.traffic.unique_visitors_24h) : "—"} note="Distinct client IPs · last 24 hours" values={monitoring?.traffic?.visitors_hourly ?? []} />
            <TrafficCard label="Total Requests" value={monitoring?.traffic?.requests_since_start?.toLocaleString() ?? "—"} note="Since API process started" values={monitoring?.traffic?.requests_hourly ?? []} />
            <TrafficCard label="Data Served" value={monitoring?.traffic?.bytes_since_start != null ? `${(monitoring.traffic.bytes_since_start / 1024 / 1024).toFixed(1)} MB` : "—"} note="Response body bytes · last 24 hours" values={monitoring?.traffic?.bytes_hourly ?? []} unit="bytes" />
          </div>

          <section className={PANEL} id="admin-monitoring">
            <div className="flex flex-wrap items-center justify-between gap-5">
              <div>
                <div className={EYEBROW}>HOST / INFRASTRUCTURE</div>
                <h2 className="mt-1 text-base font-semibold tracking-tight text-fd-foreground">Live host telemetry</h2>
                <p className="text-sm text-fd-muted-foreground">CPU, memory, filesystem and network rates from the private Prometheus collector.</p>
              </div>
              <span className={COUNT}>{hostMetrics?.available ? "Live data" : hostMetrics?.configured ? "No data" : "Not configured"}</span>
            </div>
            {hostMetrics?.configured && hostMetrics.available ? (
              <div className="mt-4 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
                <Stat label="CPU usage" value={hostMetrics.cpu_usage_percent != null ? `${hostMetrics.cpu_usage_percent.toFixed(1)}%` : "—"} note="5-minute average" />
                <Stat label="Memory used" value={hostMetrics.memory_used_percent != null ? `${hostMetrics.memory_used_percent.toFixed(1)}%` : "—"} note="Available memory basis" />
                <Stat label="Filesystem used" value={hostMetrics.filesystem_used_percent != null ? `${hostMetrics.filesystem_used_percent.toFixed(1)}%` : "—"} note="Maximum mounted filesystem" />
                <Stat label="Network throughput" value={hostMetrics.network_receive_bytes_per_second != null ? `${(hostMetrics.network_receive_bytes_per_second / 1024 / 1024).toFixed(2)} MB/s` : "—"} note={`RX · TX ${hostMetrics.network_transmit_bytes_per_second != null ? `${(hostMetrics.network_transmit_bytes_per_second / 1024 / 1024).toFixed(2)} MB/s` : "—"}`} />
                <Stat label="Nginx request rate" value={hostMetrics.nginx_requests_per_second != null ? hostMetrics.nginx_requests_per_second.toFixed(1) : "—"} note="HTTP requests / second" />
                <Stat label="Active connections" value={hostMetrics.nginx_connections_active != null ? String(hostMetrics.nginx_connections_active) : "—"} note={`Waiting ${hostMetrics.nginx_connections_waiting ?? "—"}`} />
              </div>
            ) : (
              <p className="mt-4 text-sm text-fd-muted-foreground">Host metrics are unavailable. Configure Node Exporter, Nginx Exporter, Prometheus and PROMETHEUS_URL using the host-monitoring runbook; the dashboard never substitutes sample values.</p>
            )}
          </section>

          <section className={PANEL} id="admin-traffic">
            <div className="flex flex-wrap items-center justify-between gap-5">
              <div>
                <div className={EYEBROW}>TRAFFIC / STATUS</div>
                <h2 className="mt-1 text-base font-semibold tracking-tight text-fd-foreground">Response distribution</h2>
                <p className="text-sm text-fd-muted-foreground">HTTP response classes since the API process started.</p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2.5">
              {Object.entries(monitoring?.status_counts ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([status, count]) => (
                <span key={status} className="inline-flex items-center gap-2 rounded-lg border border-fd-border bg-fd-muted px-3 py-2 font-mono text-[11px] text-fd-muted-foreground">
                  <strong className="text-fd-primary">{status}</strong>{count.toLocaleString()}
                </span>
              ))}
              {Object.keys(monitoring?.status_counts ?? {}).length === 0 && <small className="text-sm text-fd-muted-foreground">No requests recorded yet.</small>}
            </div>
          </section>

          <section className={PANEL} id="admin-resources">
            <div className="flex flex-wrap items-center justify-between gap-5">
              <div>
                <div className={EYEBROW}>API MANAGEMENT</div>
                <h2 className="mt-1 text-base font-semibold tracking-tight text-fd-foreground">Resources</h2>
                <p className="text-sm text-fd-muted-foreground">Manage records stored by the API.</p>
              </div>
              <span className={COUNT}>{resources.length} shown</span>
            </div>
            <form className="mt-4" onSubmit={createResource}>
              <label className="mb-2 block text-sm font-medium text-fd-foreground" htmlFor="resource-name">Create resource</label>
              <div className="flex gap-2">
                <input id="resource-name" className={INPUT} value={name} onChange={(event) => setName(event.target.value)} maxLength={160} placeholder="Resource name" required />
                <button className={`${BTN_PRIMARY} shrink-0`} disabled={saving || !name.trim()} type="submit">{saving ? "Creating…" : "Add resource"}</button>
              </div>
            </form>
            <div className="mt-4 overflow-x-auto rounded-xl border border-fd-border">
              <table className="w-full text-sm">
                <thead><tr><th className="border-b border-fd-border bg-fd-muted px-3 py-2 text-left text-xs font-medium text-fd-muted-foreground">Name</th><th className="border-b border-fd-border bg-fd-muted px-3 py-2 text-left text-xs font-medium text-fd-muted-foreground">Identifier</th><th className="border-b border-fd-border bg-fd-muted px-3 py-2 text-left text-xs font-medium text-fd-muted-foreground">Created</th><th className="border-b border-fd-border bg-fd-muted px-3 py-2 text-left text-xs font-medium text-fd-muted-foreground">Actions</th></tr></thead>
                <tbody>
                  {resources.map((resource) => (
                    <tr key={resource.id}>
                      <td className="border-b border-fd-border px-3 py-2.5 font-semibold text-fd-foreground">{resource.name}</td>
                      <td className="border-b border-fd-border px-3 py-2.5"><code className="rounded border border-fd-border bg-fd-muted px-1.5 py-0.5 font-mono text-[11px] text-fd-primary">{resource.id}</code></td>
                      <td className="border-b border-fd-border px-3 py-2.5 text-fd-foreground">{resource.created_at ? new Date(resource.created_at).toLocaleDateString() : "—"}</td>
                      <td className="border-b border-fd-border px-3 py-2.5"><div className="flex gap-2"><button className={BTN_DANGER} type="button" onClick={() => void renameResource(resource)}>Edit</button><button className={BTN_DANGER} type="button" onClick={() => void deleteResource(resource.id)}>Delete</button></div></td>
                    </tr>
                  ))}
                  {resources.length === 0 && <tr><td colSpan={4} className="px-3 py-2.5 text-sm text-fd-muted-foreground">No resources yet. Create the first one above.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <section className={PANEL} id="admin-sessions">
            <div className="flex flex-wrap items-center justify-between gap-5">
              <div>
                <div className={EYEBROW}>SECURITY / SESSIONS</div>
                <h2 className="mt-1 text-base font-semibold tracking-tight text-fd-foreground">Active administrator sessions</h2>
                <p className="text-sm text-fd-muted-foreground">Revoke sessions that you no longer recognize. The current session cannot be revoked here.</p>
              </div>
              <span className={COUNT}>{sessions.length} active</span>
            </div>
            <div className="mt-4 space-y-2">
              {sessions.map((session) => (
                <AuditRow key={session.id} title={session.current ? "Current session" : "Other session"} meta={`${session.user_agent ?? "Unknown client"} · expires ${new Date(session.expires_at).toLocaleString()}`}
                  action={!session.current ? <button className={BTN_DANGER} type="button" onClick={() => void revokeSession(session.id)}>Revoke</button> : undefined} />
              ))}
              {sessions.length === 0 && <p className="text-sm text-fd-muted-foreground">No active sessions.</p>}
            </div>
          </section>

          <section className={PANEL} id="admin-security">
            <div className="flex flex-wrap items-center justify-between gap-5">
              <div>
                <div className={EYEBROW}>ACCOUNT SECURITY</div>
                <h2 className="mt-1 text-base font-semibold tracking-tight text-fd-foreground">Change administrator password</h2>
                <p className="text-sm text-fd-muted-foreground">Changing the password revokes every other active session.</p>
              </div>
            </div>
            <form className="mt-4 space-y-3" onSubmit={changePassword}>
              <label className="block" htmlFor="current-password">
                <span className="mb-2 block text-sm font-medium text-fd-foreground">Current password</span>
                <input id="current-password" className={INPUT} type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required />
              </label>
              <label className="block" htmlFor="new-password">
                <span className="mb-2 block text-sm font-medium text-fd-foreground">New password</span>
                <div className="flex gap-2">
                  <input id="new-password" className={INPUT} type="password" autoComplete="new-password" minLength={12} maxLength={1024} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required />
                  <button className={`${BTN_PRIMARY} shrink-0`} type="submit" disabled={passwordBusy}>{passwordBusy ? "Updating…" : "Update password"}</button>
                </div>
              </label>
            </form>
          </section>

          <section className={PANEL} id="admin-audit">
            <div className="flex flex-wrap items-center justify-between gap-5">
              <div>
                <div className={EYEBROW}>SECURITY / AUDIT</div>
                <h2 className="mt-1 text-base font-semibold tracking-tight text-fd-foreground">Recent activity</h2>
                <p className="text-sm text-fd-muted-foreground">Authentication, session and resource-management events.</p>
              </div>
              <span className={COUNT}>{auditEvents.length} events</span>
            </div>
            <div className="mt-4 space-y-2">
              {auditEvents.map((event) => (
                <AuditRow key={event.id} title={event.event_type} meta={`${event.username ?? "System"} · ${new Date(event.created_at).toLocaleString()}`} />
              ))}
              {auditEvents.length === 0 && <p className="text-sm text-fd-muted-foreground">No audit events recorded yet.</p>}
            </div>
          </section>

          <p className="text-xs text-fd-muted-foreground">Application telemetry refreshes every 10 seconds. Host CPU, RAM, disk and network metrics are collected through the private Node Exporter/Prometheus setup described in the operations runbook; they are not fabricated by the application process.</p>
        </>
      )}
    </main>
  );
}

export default AdminWorkspace;
