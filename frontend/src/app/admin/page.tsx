"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type AdminUser = { id: string; username: string; role: string };
type Resource = { id: string; name: string; data: Record<string, unknown>; created_at: string };
type AuditEvent = { id: number; event_type: string; created_at: string; username: string | null; metadata: Record<string, unknown> };
type ApiKey = { id: string; name: string; key_prefix: string; status: "enabled" | "disabled" | "revoked"; created_at: string | null; last_used_at: string | null };
type AdminSession = { id: string; created_at: string; expires_at: string; last_seen_at: string; user_agent: string | null; current: boolean };
type Monitoring = { generated_at: number; request_total: number; requests_in_flight: number; latency: { average_ms: number | null; p50_ms: number | null; p95_ms: number | null; p99_ms: number | null; observations: number }; status_counts: Record<string, number>; database_pool: { size: number; idle: number } };
type HostMetrics = { configured: boolean; available?: boolean; generated_at: number; cpu_usage_percent?: number | null; memory_used_percent?: number | null; filesystem_used_percent?: number | null; network_receive_bytes_per_second?: number | null; network_transmit_bytes_per_second?: number | null; nginx_requests_per_second?: number | null; nginx_connections_active?: number | null; nginx_connections_waiting?: number | null; message?: string };

function csrfToken() {
  return document.cookie.split("; ").find((item) => item.startsWith("lapi_csrf="))?.split("=")[1] ?? "";
}

async function adminFetch(path: string, init: RequestInit = {}) {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (!["GET", "HEAD"].includes(method)) headers.set("X-CSRF-Token", csrfToken());
  return fetch(`/api/admin/${path}`, { ...init, headers, credentials: "same-origin", cache: "no-store" });
}

export default function AdminPage() {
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
  const [apiKeyRequired, setApiKeyRequired] = useState(true);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [apiKeyName, setApiKeyName] = useState("");
  const [newlyCreatedKey, setNewlyCreatedKey] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);

  // `silent` refreshes data after a mutation without replacing the whole
  // workspace with the loading placeholder.
  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const identity = await adminFetch("me");
      if (identity.status === 401) { router.replace("/admin/login/"); return; }
      if (!identity.ok) throw new Error("Unable to validate administrator session.");
      setUser(await identity.json());

      const [overviewResponse, resourcesResponse, auditResponse, monitoringResponse, sessionsResponse, hostResponse, securityResponse, apiKeysResponse] = await Promise.all([
        adminFetch("overview"),
        adminFetch("resources?limit=50"),
        adminFetch("audit?limit=30"),
        adminFetch("monitoring"),
        adminFetch("sessions"),
        adminFetch("host-metrics"),
        adminFetch("settings/security"),
        adminFetch("settings/api-keys"),
      ]);
      const responses = [overviewResponse, resourcesResponse, auditResponse, monitoringResponse, sessionsResponse, hostResponse, securityResponse, apiKeysResponse];
      if (responses.some((response) => response.status === 401)) {
        router.replace("/admin/login/");
        return;
      }
      if (responses.some((response) => !response.ok)) throw new Error("Unable to load API administration data.");
      setOverview(await overviewResponse.json());
      setResources(await resourcesResponse.json());
      setAuditEvents(await auditResponse.json());
      setMonitoring(await monitoringResponse.json());
      setSessions(await sessionsResponse.json());
      setHostMetrics(await hostResponse.json());
      const security = await securityResponse.json();
      setApiKeyRequired(Boolean(security.api_key_required));
      setApiKeys(await apiKeysResponse.json());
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
          router.replace("/admin/login/");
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
      if (response.status === 401) { router.replace("/admin/login/"); return; }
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
      if (response.status === 401) { router.replace("/admin/login/"); return; }
      if (!response.ok) throw new Error("Resource could not be updated.");
      await load({ silent: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Resource could not be updated.");
    }
  }


  async function createApiKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!apiKeyName.trim()) return;
    setKeyBusy(true);
    setError("");
    setNewlyCreatedKey("");
    try {
      const response = await adminFetch("settings/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: apiKeyName.trim() }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? "API key could not be created.");
      setNewlyCreatedKey(body.api_key);
      setApiKeyName("");
      await load({ silent: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "API key could not be created.");
    } finally {
      setKeyBusy(false);
    }
  }

  async function updateApiKeyRequirement(enabled: boolean) {
    setKeyBusy(true);
    setError("");
    try {
      const response = await adminFetch("settings/security", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ api_key_required: enabled }),
      });
      if (!response.ok) throw new Error("API key policy could not be updated.");
      setApiKeyRequired(enabled);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "API key policy could not be updated.");
    } finally {
      setKeyBusy(false);
    }
  }

  async function changeApiKey(id: string, action: "toggle" | "rotate" | "revoke") {
    if (action === "revoke" && !window.confirm("Revoke this API key permanently? This cannot be undone.")) return;
    if (action === "rotate" && !window.confirm("Rotate this key? The current secret will stop working immediately.")) return;
    setKeyBusy(true);
    setError("");
    setNewlyCreatedKey("");
    try {
      const key = apiKeys.find((item) => item.id === id);
      if (!key) return;
      const response = action === "rotate"
        ? await adminFetch(`settings/api-keys/${encodeURIComponent(id)}/rotate`, { method: "POST" })
        : action === "revoke"
          ? await adminFetch(`settings/api-keys/${encodeURIComponent(id)}`, { method: "DELETE" })
          : await adminFetch(`settings/api-keys/${encodeURIComponent(id)}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ enabled: key.status !== "enabled" }),
            });
      const body = action === "rotate" ? await response.json().catch(() => ({})) : null;
      if (!response.ok) throw new Error(body?.error ?? "API key action failed.");
      if (body?.api_key) setNewlyCreatedKey(body.api_key);
      await load({ silent: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "API key action failed.");
    } finally {
      setKeyBusy(false);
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
      router.replace("/admin/login/");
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
      if (response.status === 401) { router.replace("/admin/login/"); return; }
      if (!response.ok) throw new Error("Session could not be revoked.");
      await load({ silent: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Session could not be revoked.");
    }
  }

  return (
    <main className="admin-page">
      <div className="admin-container">
        <div className="admin-topbar">
          <div>
            <div className="eyebrow">LIGHTWEIGHT API / CONTROL PLANE</div>
            <h1>Administration</h1>
            <p>Private operations workspace for your API platform.</p>
          </div>
          <div className="admin-user">
            <span className="admin-avatar">{user?.username.slice(0, 1).toUpperCase() ?? "A"}</span>
            <span><strong>{user?.username ?? "Administrator"}</strong><small>Single admin</small></span>
            <button className="button button-quiet" onClick={() => void load()} disabled={loading} type="button">{loading ? "Refreshing…" : "Refresh data"}</button>
            <button className="button button-quiet" onClick={logout} type="button">Sign out</button>
          </div>
        </div>

        <nav className="admin-subnav" aria-label="Dashboard sections">
          <a href="#admin-monitoring">Monitoring</a>
          <a href="#admin-resources">Resources</a>
          <a href="#admin-sessions">Sessions</a>
          <a href="#admin-api-keys">API Security</a>
          <a href="#admin-security">Account security</a>
          <a href="#admin-audit">Audit trail</a>
        </nav>
        {error && <div className="admin-alert" role="alert">{error}</div>}
        {loading ? <div className="admin-panel admin-loading">Loading secure workspace…</div> : (
          <>
            <div className="admin-stat-grid">
              <article className="admin-stat"><span>API resources</span><strong>{overview?.resources ?? "—"}</strong><small>Current database count</small></article>
              <article className="admin-stat"><span>Database</span><strong className="admin-status">{overview?.database ?? "—"}</strong><small>Pool {monitoring?.database_pool.size ?? "—"} total · {monitoring?.database_pool.idle ?? "—"} idle</small></article>
              <article className="admin-stat"><span>Requests observed</span><strong>{monitoring?.request_total.toLocaleString() ?? "—"}</strong><small>{monitoring?.requests_in_flight ?? "—"} currently in flight · refresh 10s</small></article>
              <article className="admin-stat"><span>API latency p95</span><strong>{monitoring?.latency.p95_ms != null ? `${monitoring.latency.p95_ms.toFixed(1)} ms` : "—"}</strong><small>p50 {monitoring?.latency.p50_ms != null ? `${monitoring.latency.p50_ms.toFixed(1)} ms` : "—"} · p99 {monitoring?.latency.p99_ms != null ? `${monitoring.latency.p99_ms.toFixed(1)} ms` : "—"}</small></article>
            </div>

            <section className="admin-panel" id="admin-monitoring">
              <div className="admin-section-heading"><div><div className="eyebrow">HOST / INFRASTRUCTURE</div><h2>Live host telemetry</h2><p>CPU, memory, filesystem and network rates from the private Prometheus collector.</p></div><span className="admin-count">{hostMetrics?.available ? "Live data" : hostMetrics?.configured ? "No data" : "Not configured"}</span></div>
              {hostMetrics?.configured && hostMetrics.available ? (
                <div className="admin-stat-grid">
                  <article className="admin-stat"><span>CPU usage</span><strong>{hostMetrics.cpu_usage_percent != null ? `${hostMetrics.cpu_usage_percent.toFixed(1)}%` : "—"}</strong><small>5-minute average</small></article>
                  <article className="admin-stat"><span>Memory used</span><strong>{hostMetrics.memory_used_percent != null ? `${hostMetrics.memory_used_percent.toFixed(1)}%` : "—"}</strong><small>Available memory basis</small></article>
                  <article className="admin-stat"><span>Filesystem used</span><strong>{hostMetrics.filesystem_used_percent != null ? `${hostMetrics.filesystem_used_percent.toFixed(1)}%` : "—"}</strong><small>Maximum mounted filesystem</small></article>
                  <article className="admin-stat"><span>Network throughput</span><strong>{hostMetrics.network_receive_bytes_per_second != null ? `${(hostMetrics.network_receive_bytes_per_second / 1024 / 1024).toFixed(2)} MB/s` : "—"}</strong><small>RX · TX {hostMetrics.network_transmit_bytes_per_second != null ? `${(hostMetrics.network_transmit_bytes_per_second / 1024 / 1024).toFixed(2)} MB/s` : "—"}</small></article>
                  <article className="admin-stat"><span>Nginx request rate</span><strong>{hostMetrics.nginx_requests_per_second != null ? hostMetrics.nginx_requests_per_second.toFixed(1) : "—"}</strong><small>HTTP requests / second</small></article>
                  <article className="admin-stat"><span>Active connections</span><strong>{hostMetrics.nginx_connections_active ?? "—"}</strong><small>Waiting {hostMetrics.nginx_connections_waiting ?? "—"}</small></article>
                </div>
              ) : <p className="admin-empty">Host metrics are unavailable. Configure Node Exporter, Nginx Exporter, Prometheus and PROMETHEUS_URL using the host-monitoring runbook; the dashboard never substitutes sample values.</p>}
            </section>

            <section className="admin-panel admin-traffic-panel" id="admin-traffic">
              <div className="admin-section-heading"><div><div className="eyebrow">TRAFFIC / STATUS</div><h2>Response distribution</h2><p>HTTP response classes since the API process started.</p></div></div>
              <div className="admin-status-pills">{Object.entries(monitoring?.status_counts ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([status, count]) => <span key={status}><strong>{status}</strong>{count.toLocaleString()}</span>)}{Object.keys(monitoring?.status_counts ?? {}).length === 0 && <small>No requests recorded yet.</small>}</div>
            </section>

            <section className="admin-panel" id="admin-resources">
              <div className="admin-section-heading">
                <div><div className="eyebrow">API MANAGEMENT</div><h2>Resources</h2><p>Manage records stored by the API.</p></div>
                <span className="admin-count">{resources.length} shown</span>
              </div>
              <form className="admin-create-form" onSubmit={createResource}>
                <label htmlFor="resource-name">Create resource</label>
                <div><input id="resource-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={160} placeholder="Resource name" required /><button className="button button-primary" disabled={saving || !name.trim()} type="submit">{saving ? "Creating…" : "Add resource"}</button></div>
              </form>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Name</th><th>Identifier</th><th>Created</th><th>Actions</th></tr></thead>
                  <tbody>
                    {resources.map((resource) => <tr key={resource.id}><td><strong>{resource.name}</strong></td><td><code>{resource.id}</code></td><td>{resource.created_at ? new Date(resource.created_at).toLocaleDateString() : "—"}</td><td><div className="admin-row-actions"><button className="admin-delete" type="button" onClick={() => void renameResource(resource)}>Edit</button><button className="admin-delete" type="button" onClick={() => void deleteResource(resource.id)}>Delete</button></div></td></tr>)}
                    {resources.length === 0 && <tr><td colSpan={4} className="admin-empty">No resources yet. Create the first one above.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="admin-panel" id="admin-sessions">
              <div className="admin-section-heading"><div><div className="eyebrow">SECURITY / SESSIONS</div><h2>Active administrator sessions</h2><p>Revoke sessions that you no longer recognize. The current session cannot be revoked here.</p></div><span className="admin-count">{sessions.length} active</span></div>
              <div className="admin-audit-list">
                {sessions.map((session) => <div className="admin-audit-row" key={session.id}><span className="admin-audit-indicator" /><div><strong>{session.current ? "Current session" : "Other session"}</strong><small>{session.user_agent ?? "Unknown client"} · expires {new Date(session.expires_at).toLocaleString()}</small></div>{!session.current && <button className="admin-delete" type="button" onClick={() => void revokeSession(session.id)}>Revoke</button>}</div>)}
                {sessions.length === 0 && <p className="admin-empty">No active sessions.</p>}
              </div>
            </section>
            <section className="admin-panel" id="admin-api-keys">
              <div className="admin-section-heading"><div><div className="eyebrow">MELOLO SERVICE / ACCESS CONTROL</div><h2>API Security</h2><p>Manage credentials for the public Melolo service endpoints. Administrator access remains protected independently.</p></div><span className="admin-count">{apiKeys.filter((key) => key.status === "enabled").length} enabled</span></div>
              <div className="admin-create-form">
                <label htmlFor="api-key-required">Require API Key for Melolo Service</label>
                <div className="admin-api-key-policy">
                  <span><strong>{apiKeyRequired ? "Authentication required" : "Authentication disabled"}</strong><small>{apiKeyRequired ? "Requests must include Authorization: Bearer YOUR_API_KEY." : "Melolo service endpoints are accessible without a key."}</small></span>
                  <button className={apiKeyRequired ? "button button-primary" : "button button-quiet"} type="button" disabled={keyBusy} onClick={() => void updateApiKeyRequirement(!apiKeyRequired)}>{apiKeyRequired ? "Turn off" : "Turn on"}</button>
                </div>
              </div>
              <form className="admin-create-form" onSubmit={createApiKey}>
                <label htmlFor="api-key-name">Create API Key</label>
                <div><input id="api-key-name" value={apiKeyName} onChange={(event) => setApiKeyName(event.target.value)} maxLength={100} placeholder="Application or client name" required /><button className="button button-primary" type="submit" disabled={keyBusy || !apiKeyName.trim()}>{keyBusy ? "Working…" : "Generate key"}</button></div>
              </form>
              {newlyCreatedKey && <div className="admin-api-key-secret" role="status"><strong>Copy this API key now. It will only be shown once.</strong><code>{newlyCreatedKey}</code><button className="button button-quiet" type="button" onClick={() => void navigator.clipboard.writeText(newlyCreatedKey)}>Copy key</button></div>}
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Client</th><th>Key prefix</th><th>Status</th><th>Last used</th><th>Actions</th></tr></thead>
                  <tbody>
                    {apiKeys.map((key) => <tr key={key.id}><td><strong>{key.name}</strong><small>{key.created_at ? new Date(key.created_at).toLocaleDateString() : "—"}</small></td><td><code>{key.key_prefix}…</code></td><td><span className="admin-count">{key.status}</span></td><td>{key.last_used_at ? new Date(key.last_used_at).toLocaleString() : "Never"}</td><td><div className="admin-row-actions"><button className="admin-delete" type="button" disabled={keyBusy || key.status === "revoked"} onClick={() => void changeApiKey(key.id, "toggle")}>{key.status === "enabled" ? "Disable" : "Enable"}</button><button className="admin-delete" type="button" disabled={keyBusy || key.status === "revoked"} onClick={() => void changeApiKey(key.id, "rotate")}>Rotate</button><button className="admin-delete" type="button" disabled={keyBusy || key.status === "revoked"} onClick={() => void changeApiKey(key.id, "revoke")}>Revoke</button></div></td></tr>)}
                    {apiKeys.length === 0 && <tr><td colSpan={5} className="admin-empty">No API keys have been created.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="admin-panel" id="admin-security">
              <div className="admin-section-heading"><div><div className="eyebrow">ACCOUNT SECURITY</div><h2>Change administrator password</h2><p>Changing the password revokes every other active session.</p></div></div>
              <form className="admin-create-form" onSubmit={changePassword}>
                <label htmlFor="current-password">Current password</label>
                <div><input id="current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></div>
                <label htmlFor="new-password">New password</label>
                <div><input id="new-password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /><button className="button button-primary" type="submit" disabled={passwordBusy}>{passwordBusy ? "Updating…" : "Update password"}</button></div>
              </form>
            </section>
            <section className="admin-panel admin-audit-panel" id="admin-audit">
              <div className="admin-section-heading"><div><div className="eyebrow">SECURITY / AUDIT</div><h2>Recent activity</h2><p>Authentication, session and resource-management events.</p></div><span className="admin-count">{auditEvents.length} events</span></div>
              <div className="admin-audit-list">
                {auditEvents.map((event) => <div className="admin-audit-row" key={event.id}><span className="admin-audit-indicator" /><div><strong>{event.event_type}</strong><small>{event.username ?? "System"} · {new Date(event.created_at).toLocaleString()}</small></div></div>)}
                {auditEvents.length === 0 && <p className="admin-empty">No audit events recorded yet.</p>}
              </div>
            </section>
            <p className="admin-footnote">Application telemetry refreshes every 10 seconds. Host CPU, RAM, disk and network metrics are collected through the private Node Exporter/Prometheus setup described in the operations runbook; they are not fabricated by the application process.</p>
          </>
        )}
      </div>
    </main>
  );
}
