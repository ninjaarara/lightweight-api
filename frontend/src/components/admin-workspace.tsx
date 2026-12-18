"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  Check,
  Cloud,
  Copy,
  CreditCard,
  Download,
  FileText,
  Home,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  MoreHorizontal,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Sun,
  Users,
  X,
} from "lucide-react";
import {
  ApiKeysTab,
  AuditLogTab,
  PlansBillingTab,
  SecurityTab,
  SERVICE_CATALOG_GROUPS,
  ServicesTab,
  SettingsTab,
  UsageAnalyticsTab,
  type AdminAnalytics,
  type AdminSessionRow,
  type AuditEventRow,
  type HostMetricsData,
  type PersonalKeyRow,
  type ResourceRow,
} from "./admin-console-tabs";

export type AdminTabId =
  | "overview"
  | "users"
  | "plans"
  | "keys"
  | "usage"
  | "services"
  | "audit"
  | "security"
  | "settings";

type PlanRole = "free" | "pro" | "team" | "admin";

type PortalUserItem = {
  id: string;
  email: string;
  username: string;
  role: PlanRole;
  status: "active" | "suspended";
  rate_limit_per_min: number;
  daily_quota: number;
  usage: {
    used_this_minute: number;
    rate_limit_per_min: number;
    used_today: number;
    daily_quota: number;
    remaining_today: number;
  };
  active_keys: number;
  active_key_id?: string | null;
  active_key_prefix?: string | null;
  active_key_status?: string | null;
  daily_history?: { date: string; requests: number }[];
  created_at: string | null;
  last_login_at: string | null;
};

type MonitoringPayload = {
  generated_at: number;
  request_total: number;
  requests_in_flight: number;
  latency: {
    average_ms: number | null;
    p50_ms: number | null;
    p95_ms: number | null;
    p99_ms: number | null;
    observations: number;
  };
  status_counts: Record<string, number>;
  traffic?: {
    unique_visitors_24h?: number;
    requests_since_start?: number;
    bytes_since_start?: number;
    visitors_hourly?: number[];
    requests_hourly?: number[];
    bytes_hourly?: number[];
  };
  database_pool: { size: number; idle: number };
};

const NAV_ITEMS: { id: AdminTabId; label: string; icon: typeof Home }[] = [
  { id: "overview", label: "Overview", icon: Home },
  { id: "users", label: "Users", icon: Users },
  { id: "plans", label: "Plans & Billing", icon: CreditCard },
  { id: "keys", label: "API Keys", icon: KeyRound },
  { id: "usage", label: "Usage & Analytics", icon: BarChart3 },
  { id: "services", label: "Services", icon: Cloud },
  { id: "audit", label: "Audit Log", icon: FileText },
  { id: "security", label: "Security", icon: Shield },
  { id: "settings", label: "Settings", icon: Settings },
];

const ROLE_DEFAULTS: Record<PlanRole, { rpm: number; daily: number; label: string }> = {
  free: { rpm: 60, daily: 1000, label: "Free" },
  pro: { rpm: 300, daily: 25000, label: "Pro" },
  team: { rpm: 1000, daily: 150000, label: "Team" },
  admin: { rpm: 10000, daily: 1000000, label: "Admin" },
};

const PLAN_BADGE: Record<PlanRole, string> = {
  admin: "border-amber-400/40 bg-amber-400/15 text-amber-300",
  team: "border-sky-400/40 bg-sky-400/15 text-sky-300",
  pro: "border-emerald-400/40 bg-emerald-400/15 text-emerald-300",
  free: "border-fd-border bg-fd-secondary text-fd-muted-foreground",
};

function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const hit = document.cookie
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : "";
}

function fmt(n: number): string {
  return new Intl.NumberFormat("en-US").format(n);
}

function fmtCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return fmt(n);
}

function relTime(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

// Mini sparkline SVG for KPI cards
function MiniSparkline({ values }: { values: number[] }) {
  const ptsData = values.length >= 2 ? values : [0, 1, 1, 2, 2, 3];
  const w = 78;
  const h = 24;
  const max = Math.max(...ptsData, 1);
  const min = Math.min(...ptsData, 0);
  const span = Math.max(max - min, 1);
  const pts = ptsData
    .map((v, idx) => {
      const x = (idx / (ptsData.length - 1)) * (w - 4) + 2;
      const y = h - 3 - ((v - min) / span) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-6 w-20 shrink-0 overflow-visible" aria-hidden="true">
      <polyline
        points={pts}
        fill="none"
        stroke="var(--color-fd-primary)"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Smooth Gold Area Chart for Overview Traffic
function SmoothAreaChart({ values }: { values: number[] }) {
  const padded = useMemo(() => {
    const src = values.slice(-24);
    if (src.length >= 12) return src;
    const pad = Array.from({ length: Math.max(12 - src.length, 0) }, () => 0);
    return [...pad, ...src];
  }, [values]);

  const W = 680;
  const H = 200;
  const PX = 12;
  const PY = 18;
  const max = Math.max(...padded, 1);

  const coords = padded.map((v, i) => ({
    x: PX + (i / Math.max(padded.length - 1, 1)) * (W - PX * 2),
    y: H - PY - (v / max) * (H - PY * 2.2),
  }));

  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  const areaD = `${d} L ${coords[coords.length - 1].x.toFixed(1)} ${H - PY} L ${coords[0].x.toFixed(1)} ${H - PY} Z`;

  return (
    <div className="mt-4">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-48 w-full overflow-visible" role="img" aria-label="Hourly traffic">
        <defs>
          <linearGradient id="lapiGoldArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-fd-primary)" stopOpacity="0.34" />
            <stop offset="100%" stopColor="var(--color-fd-primary)" stopOpacity="0.0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((ratio) => (
          <line
            key={ratio}
            x1={PX}
            x2={W - PX}
            y1={PY + ratio * (H - PY * 2)}
            y2={PY + ratio * (H - PY * 2)}
            stroke="currentColor"
            className="text-fd-border"
            strokeDasharray="3 4"
            strokeWidth="1"
          />
        ))}
        <path d={areaD} fill="url(#lapiGoldArea)" />
        <path
          d={d}
          fill="none"
          stroke="var(--color-fd-primary)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
      <div className="mt-1 flex justify-between px-2 font-mono text-[11px] text-fd-muted-foreground">
        <span>00:00</span>
        <span>04:00</span>
        <span>08:00</span>
        <span>12:00</span>
        <span>16:00</span>
        <span>20:00</span>
      </div>
    </div>
  );
}

export function AdminWorkspace() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<AdminTabId>("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [isDark, setIsDark] = useState(true);

  const [adminIdentity, setAdminIdentity] = useState<{
    id: string;
    username: string;
    email?: string;
  } | null>(null);
  const [portalCsrf, setPortalCsrf] = useState("");
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [monitoring, setMonitoring] = useState<MonitoringPayload | null>(null);
  const [hostMetrics, setHostMetrics] = useState<HostMetricsData | null>(null);
  const [overviewInfo, setOverviewInfo] = useState<{ resources: number; database: string } | null>(
    null
  );
  const [users, setUsers] = useState<PortalUserItem[]>([]);
  const [myKeys, setMyKeys] = useState<PersonalKeyRow[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEventRow[]>([]);
  const [sessions, setSessions] = useState<AdminSessionRow[]>([]);
  const [resources, setResources] = useState<ResourceRow[]>([]);
  const [apiKeyRequired, setApiKeyRequired] = useState(true);

  const [loading, setLoading] = useState(true);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Overview Traffic metric toggle
  const [trafficMetric, setTrafficMetric] = useState<"requests" | "visitors" | "bytes">("requests");

  // Users table filters & pagination & right-hand slide-over drawer
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("all");
  const [userStatusFilter, setUserStatusFilter] = useState("all");
  const [userSort, setUserSort] = useState<"newest" | "usage" | "username">("newest");
  const [userPage, setUserPage] = useState(1);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [drawerRole, setDrawerRole] = useState<PlanRole>("free");
  const [drawerRpm, setDrawerRpm] = useState("60");
  const [drawerDaily, setDrawerDaily] = useState("1000");
  const [drawerBusy, setDrawerBusy] = useState(false);
  const [rotatedUserSecret, setRotatedUserSecret] = useState<string | null>(null);
  const [copiedUserSecret, setCopiedUserSecret] = useState(false);

  const getPortalCsrf = useCallback(
    () => portalCsrf || readCookie("lapi_user_csrf") || readCookie("lapi_csrf"),
    [portalCsrf]
  );

  const adminBffFetch = useCallback(
    async (path: string, init: RequestInit = {}) => {
      const method = (init.method ?? "GET").toUpperCase();
      const headers = new Headers(init.headers);
      if (!["GET", "HEAD"].includes(method)) {
        headers.set("X-CSRF-Token", readCookie("lapi_csrf") || getPortalCsrf());
      }
      return fetch(`/api/admin/${path}`, {
        ...init,
        headers,
        credentials: "same-origin",
        cache: "no-store",
      });
    },
    [getPortalCsrf]
  );

  const loadAll = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const meRes = await fetch("/api/v1/auth/me", {
          credentials: "include",
          cache: "no-store",
        });
        if (meRes.status === 401) {
          setNeedsLogin(true);
          setLoading(false);
          return;
        }
        if (meRes.ok) {
          const meJson = await meRes.json();
          if (meJson.user?.role !== "admin") {
            router.replace("/dashboard");
            return;
          }
          setAdminIdentity({
            id: meJson.user.id,
            username: meJson.user.username,
            email: meJson.user.email,
          });
          if (meJson.csrf_token) setPortalCsrf(meJson.csrf_token);
        }

        const [
          analyticsRes,
          usersRes,
          myKeysRes,
          ovRes,
          monRes,
          hostRes,
          audRes,
          sesRes,
          resListRes,
          secRes,
        ] = await Promise.all([
          fetch("/api/v1/portal/admin/analytics", { credentials: "include", cache: "no-store" }),
          fetch("/api/v1/portal/users", { credentials: "include", cache: "no-store" }),
          fetch("/api/v1/portal/keys", { credentials: "include", cache: "no-store" }),
          adminBffFetch("overview"),
          adminBffFetch("monitoring"),
          adminBffFetch("host-metrics"),
          adminBffFetch("audit?limit=60"),
          adminBffFetch("sessions"),
          adminBffFetch("resources?limit=50"),
          adminBffFetch("settings/security"),
        ]);

        if (analyticsRes.ok) setAnalytics(await analyticsRes.json());
        if (usersRes.ok) {
          const uj = await usersRes.json();
          setUsers(Array.isArray(uj.users) ? uj.users : []);
        }
        if (myKeysRes.ok) {
          const kj = await myKeysRes.json();
          setMyKeys(Array.isArray(kj.keys) ? kj.keys : []);
        }
        if (ovRes.ok) setOverviewInfo(await ovRes.json());
        if (monRes.ok) setMonitoring(await monRes.json());
        if (hostRes.ok) setHostMetrics(await hostRes.json());
        if (audRes.ok) setAuditEvents(await audRes.json());
        if (sesRes.ok) setSessions(await sesRes.json());
        if (resListRes.ok) setResources(await resListRes.json());
        if (secRes.ok) {
          const sj = await secRes.json();
          if (typeof sj.api_key_required === "boolean") setApiKeyRequired(sj.api_key_required);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load admin console.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [adminBffFetch, router]
  );

  const [liveEnabled, setLiveEnabled] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>("");
  const syncInFlightRef = useRef(false);

  useEffect(() => {
    void loadAll().then(() => {
      setLastSyncedAt(new Date().toLocaleTimeString([], { hour12: false }));
    });
  }, [loadAll]);

  // Zero-delay realtime push via SSE (/api/admin/realtime)
  useEffect(() => {
    if (!adminIdentity || !liveEnabled) return;

    const runSync = async () => {
      if (document.visibilityState !== "visible" || syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      try {
        await loadAll({ silent: true });
        setLastSyncedAt(new Date().toLocaleTimeString([], { hour12: false }));
      } catch {
        /* ignore transient refresh failure */
      } finally {
        syncInFlightRef.current = false;
      }
    };

    let syncTimer: ReturnType<typeof setTimeout> | undefined;
    const es = new EventSource("/api/admin/realtime");
    es.addEventListener("sync", () => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => void runSync(), 300);
    });

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void runSync();
      }
    };
    window.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);

    return () => {
      es.close();
      if (syncTimer) clearTimeout(syncTimer);
      window.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
    };
  }, [adminIdentity, liveEnabled, loadAll]);

  // Theme sync & Ctrl+K shortcut
  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === "Escape") {
        setPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function toggleTheme() {
    const root = document.documentElement;
    const nextDark = !root.classList.contains("dark");
    root.classList.toggle("dark", nextDark);
    root.style.colorScheme = nextDark ? "dark" : "light";
    try {
      localStorage.setItem("theme", nextDark ? "dark" : "light");
    } catch {
      /* ignore */
    }
    setIsDark(nextDark);
  }

  async function handleSignOut() {
    await fetch("/api/v1/auth/logout", { method: "POST", credentials: "include" });
    router.replace("/login");
  }

  // Selected user drawer sync
  const selectedUser = useMemo(
    () => users.find((u) => u.id === selectedUserId) ?? null,
    [users, selectedUserId]
  );

  function openUserDrawer(u: PortalUserItem) {
    setSelectedUserId(u.id);
    setDrawerRole(u.role);
    setDrawerRpm(String(u.rate_limit_per_min));
    setDrawerDaily(String(u.daily_quota));
    setRotatedUserSecret(null);
  }

  async function saveDrawerPlanLimits() {
    if (!selectedUser) return;
    const rpm = Number.parseInt(drawerRpm, 10);
    const daily = Number.parseInt(drawerDaily, 10);
    if (!Number.isFinite(rpm) || rpm < 1 || !Number.isFinite(daily) || daily < 1) {
      setError("Rate limit and daily quota must be positive numbers.");
      return;
    }
    setDrawerBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/v1/portal/users/${selectedUser.id}/role`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getPortalCsrf(),
        },
        body: JSON.stringify({
          role: drawerRole,
          rate_limit_per_min: rpm,
          daily_quota: daily,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Failed to update user.");
        return;
      }
      setNotice(`Saved @${selectedUser.username} (${drawerRole.toUpperCase()} · ${fmt(rpm)}/min).`);
      await loadAll({ silent: true });
    } finally {
      setDrawerBusy(false);
    }
  }

  async function handleDrawerResetUsage() {
    if (!selectedUser) return;
    setDrawerBusy(true);
    try {
      const res = await fetch(`/api/v1/portal/users/${selectedUser.id}/role`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getPortalCsrf(),
        },
        body: JSON.stringify({ reset_usage: true }),
      });
      if (res.ok) {
        setNotice(`Reset live usage counters for @${selectedUser.username}.`);
        await loadAll({ silent: true });
      }
    } finally {
      setDrawerBusy(false);
    }
  }

  async function handleDrawerForceSignout() {
    if (!selectedUser) return;
    setDrawerBusy(true);
    try {
      const res = await fetch(
        `/api/v1/portal/admin/users/${selectedUser.id}/revoke-sessions`,
        {
          method: "POST",
          credentials: "include",
          headers: { "X-CSRF-Token": getPortalCsrf() },
        }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setNotice(
          `Signed out @${selectedUser.username} (${data.revoked ?? 0} active session(s) revoked).`
        );
      } else {
        setError(data?.error ?? "Failed to revoke user sessions.");
      }
    } finally {
      setDrawerBusy(false);
    }
  }

  async function handleDrawerDeleteUser() {
    if (!selectedUser) return;
    if (
      !window.confirm(
        `Permanently delete @${selectedUser.username} (${selectedUser.email}) and all their sessions & API keys? This cannot be undone.`
      )
    ) {
      return;
    }
    setDrawerBusy(true);
    try {
      const res = await fetch(`/api/v1/portal/admin/users/${selectedUser.id}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "X-CSRF-Token": getPortalCsrf() },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error ?? "Failed to delete user account.");
        return;
      }
      setNotice(`Deleted user @${selectedUser.username}.`);
      setSelectedUserId(null);
      await loadAll({ silent: true });
    } finally {
      setDrawerBusy(false);
    }
  }

  async function handleDrawerToggleSuspend() {
    if (!selectedUser) return;
    const nextStatus = selectedUser.status === "active" ? "suspended" : "active";
    setDrawerBusy(true);
    try {
      const res = await fetch(`/api/v1/portal/users/${selectedUser.id}/role`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getPortalCsrf(),
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Failed to update account status.");
        return;
      }
      setNotice(`@${selectedUser.username} is now ${nextStatus}.`);
      await loadAll({ silent: true });
    } finally {
      setDrawerBusy(false);
    }
  }

  async function handleDrawerKeyAction(action: "rotate" | "revoke") {
    if (!selectedUser) return;
    if (action === "revoke" && !window.confirm(`Revoke API key for @${selectedUser.username}?`)) {
      return;
    }
    setDrawerBusy(true);
    try {
      const res = await fetch(`/api/v1/portal/admin/users/${selectedUser.id}/key`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getPortalCsrf(),
        },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? `Failed to ${action} key.`);
        return;
      }
      if (action === "rotate" && data.secret) {
        setRotatedUserSecret(data.secret);
        setNotice(`Rotated key for @${selectedUser.username}.`);
      } else {
        setRotatedUserSecret(null);
        setNotice(`Revoked key for @${selectedUser.username}.`);
      }
      await loadAll({ silent: true });
    } finally {
      setDrawerBusy(false);
    }
  }

  // Filtered & paginated users
  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const list = users.filter((u) => {
      if (userRoleFilter !== "all" && u.role !== userRoleFilter) return false;
      if (userStatusFilter !== "all" && u.status !== userStatusFilter) return false;
      if (!q) return true;
      return u.username.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    });
    if (userSort === "usage") {
      list.sort((a, b) => b.usage.used_today - a.usage.used_today);
    } else if (userSort === "username") {
      list.sort((a, b) => a.username.localeCompare(b.username));
    }
    return list;
  }, [users, userSearch, userRoleFilter, userStatusFilter, userSort]);

  const PAGE_SIZE = 10;
  const totalUserPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const pagedUsers = filteredUsers.slice((userPage - 1) * PAGE_SIZE, userPage * PAGE_SIZE);

  function exportUsersCsv() {
    const rows = [
      ["username", "email", "role", "status", "used_today", "daily_quota", "rpm_limit", "last_login"],
      ...filteredUsers.map((u) => [
        u.username,
        u.email,
        u.role,
        u.status,
        String(u.usage.used_today),
        String(u.daily_quota),
        String(u.rate_limit_per_min),
        u.last_login_at ?? "",
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lightweight-api-users-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (needsLogin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-fd-background px-6">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-fd-border bg-fd-card p-8 text-center">
          <div className="font-mono text-xs font-bold uppercase tracking-widest text-fd-primary">
            Lightweight API · Admin
          </div>
          <h1 className="font-serif text-2xl font-semibold text-fd-foreground">
            Administrator Sign-in Required
          </h1>
          <p className="text-sm text-fd-muted-foreground">
            Sign in with an administrator account to access the control plane.
          </p>
          <Link
            href="/login"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-fd-primary px-5 text-sm font-semibold text-fd-primary-foreground"
          >
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  // Computed KPI numbers for Overview
  const totalObsRequests =
    monitoring?.traffic?.requests_since_start ?? monitoring?.request_total ?? 0;
  const err4xx5xx =
    (monitoring?.status_counts?.["4xx"] ?? 0) + (monitoring?.status_counts?.["5xx"] ?? 0);
  const totalStatusReqs = Object.values(monitoring?.status_counts ?? {}).reduce(
    (acc, v) => acc + v,
    0
  );
  const errorRatePct =
    totalStatusReqs > 0 ? ((err4xx5xx / totalStatusReqs) * 100).toFixed(2) : "0.00";
  const avgLatencyText =
    monitoring?.latency.average_ms != null
      ? monitoring.latency.average_ms < 10
        ? `${monitoring.latency.average_ms.toFixed(1)}ms`
        : `${Math.round(monitoring.latency.average_ms)}ms`
      : "—";
  const disabledList = analytics?.disabled_services ?? [];
  const disabledSet = new Set(disabledList);
  const systemHealthy = overviewInfo?.database === "connected" && disabledList.length === 0;

  const trafficSeries =
    trafficMetric === "visitors"
      ? monitoring?.traffic?.visitors_hourly ?? []
      : trafficMetric === "bytes"
        ? (monitoring?.traffic?.bytes_hourly ?? []).map((b) => Math.round(b / 1024))
        : monitoring?.traffic?.requests_hourly ?? [];

  // Top services list (real 7d data, or catalog preview with 0 counts when empty)
  const overviewServices =
    (analytics?.top_services.length ?? 0) > 0
      ? analytics!.top_services.slice(0, 5)
      : [
          { service: "Streaming", requests: 0, errors: 0 },
          { service: "DramaBox", requests: 0, errors: 0 },
          { service: "Melolo", requests: 0, errors: 0 },
          { service: "TikTok Downloader", requests: 0, errors: 0 },
          { service: "Komiku", requests: 0, errors: 0 },
        ];
  const maxOverviewSvc = Math.max(...overviewServices.map((s) => s.requests), 1);

  const healthCards = [
    { label: "Auth API", slug: "__auth", alwaysOn: true },
    { label: "Media Proxy", slug: "__media", alwaysOn: true },
    { label: "DramaBox", slug: "dramabox" },
    { label: "Melolo", slug: "melolo" },
    { label: "TikTok DL", slug: "downloader/tiktok" },
    { label: "Streaming", slug: "streaming" },
    { label: "Komiku", slug: "komiku" },
    { label: "ReelShort", slug: "reelshort" },
    { label: "YouTube DL", slug: "downloader/youtube" },
  ];

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? "Overview";

  return (
    <div className="lapi-admin-shell flex min-h-screen w-full bg-fd-background text-fd-foreground">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* ====================================================================
          LEFT FIXED SIDEBAR (248px)
          ==================================================================== */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[248px] shrink-0 flex-col justify-between border-r border-fd-border bg-fd-card/95 px-3.5 py-5 backdrop-blur-md transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileNavOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div>
          {/* Brand Header */}
          <div className="mb-6 flex items-center justify-between px-2">
            <Link href="/" className="inline-flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo.png"
                alt=""
                width={26}
                height={26}
                className="h-6.5 w-6.5 rounded-md object-contain"
              />
              <span className="text-sm font-bold tracking-tight text-fd-foreground">
                Lightweight API
              </span>
            </Link>
            <span className="rounded-md border border-fd-primary/40 bg-fd-primary/15 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-fd-primary">
              ADMIN
            </span>
          </div>

          {/* Menu Items */}
          <nav className="space-y-1" aria-label="Admin navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium transition-colors ${
                    active
                      ? "border border-fd-primary/25 bg-fd-primary/12 font-semibold text-fd-primary"
                      : "border border-transparent text-fd-muted-foreground hover:bg-fd-accent hover:text-fd-foreground"
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === "users" && users.length > 0 && (
                    <span className="font-mono text-[11px] opacity-75">{users.length}</span>
                  )}
                  {item.id === "services" && disabledList.length > 0 && (
                    <span className="rounded-full bg-red-500/20 px-1.5 py-0.2 font-mono text-[10px] text-red-400">
                      {disabledList.length} off
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Account Chip */}
        <div className="space-y-2 border-t border-fd-border pt-3.5">
          <Link
            href="/"
            className="flex items-center justify-between rounded-xl px-3 py-2 text-xs text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-foreground"
          >
            <span>Public Home &amp; Docs</span>
            <span className="font-mono text-[10px]">↗</span>
          </Link>
          <div className="flex items-center justify-between rounded-xl border border-fd-border bg-fd-background/70 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-fd-primary/20 font-mono text-xs font-bold uppercase text-fd-primary">
                {(adminIdentity?.username?.[0] ?? "A").toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-fd-foreground">
                  {adminIdentity?.username ?? "admin"}
                </div>
                <div className="truncate font-mono text-[10px] text-fd-muted-foreground">
                  Administrator
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title="Sign out"
              className="rounded-lg p-1.5 text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-foreground"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* ====================================================================
          RIGHT MAIN WORKSPACE (TOPBAR + CONTENT + OPTIONAL USER SLIDE-OVER)
          ==================================================================== */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-fd-border bg-fd-background/90 px-5 backdrop-blur-md md:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="rounded-lg border border-fd-border p-2 text-fd-muted-foreground lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-sm font-medium text-fd-muted-foreground">{currentNavLabel}</span>
          </div>

          {/* Search Command Bar */}
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="hidden h-9 w-full max-w-md items-center justify-between rounded-xl border border-fd-border bg-fd-card px-3.5 text-xs text-fd-muted-foreground transition-colors hover:border-fd-primary/40 sm:flex"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="h-3.5 w-3.5" />
              <span>Search pages, users, services…</span>
            </span>
            <kbd className="rounded border border-fd-border bg-fd-background px-1.5 py-0.5 font-mono text-[10px]">
              Ctrl K
            </kbd>
          </button>

          {/* Right Status + Controls */}
          <div className="flex items-center gap-2.5">
            <span className="hidden items-center gap-2 rounded-full border border-fd-border bg-fd-card px-3 py-1.5 text-xs font-medium text-fd-foreground md:inline-flex">
              <span
                className={`h-2 w-2 rounded-full ${
                  systemHealthy ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              {systemHealthy
                ? "All systems operational"
                : `${disabledList.length} service(s) paused`}
            </span>

            <button
              type="button"
              onClick={() => setLiveEnabled((v) => !v)}
              title={liveEnabled ? "Pause realtime updates" : "Resume realtime updates"}
              className={`hidden items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[11px] font-medium transition-colors sm:inline-flex ${
                liveEnabled
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                  : "border-fd-border bg-fd-card text-fd-muted-foreground hover:text-fd-foreground"
              }`}
            >
              <span className="relative flex h-2 w-2">
                {liveEnabled && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    liveEnabled ? "bg-emerald-400" : "bg-fd-muted-foreground"
                  }`}
                />
              </span>
              {liveEnabled ? `LIVE${lastSyncedAt ? ` · ${lastSyncedAt}` : ""}` : "PAUSED"}
            </button>

            <button
              type="button"
              onClick={() => {
                void loadAll({ silent: true }).then(() => {
                  setLastSyncedAt(new Date().toLocaleTimeString([], { hour12: false }));
                });
              }}
              title="Refresh telemetry"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-fd-border bg-fd-card text-fd-muted-foreground transition-colors hover:text-fd-foreground"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title="Toggle theme"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-fd-border bg-fd-card text-fd-muted-foreground transition-colors hover:text-fd-foreground"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-fd-primary/40 bg-fd-primary/15 font-mono text-xs font-bold uppercase text-fd-primary">
              {(adminIdentity?.username?.[0] ?? "A").toUpperCase()}
            </span>
          </div>
        </header>

        {/* Main Body + Optional Right Slide-Over Drawer */}
        <div className="relative flex flex-1">
          <main className="min-w-0 flex-1 space-y-6 px-5 py-7 md:px-8">
            {error && (
              <div className="flex items-center justify-between rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-400">
                <span>{error}</span>
                <button type="button" onClick={() => setError("")}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            {notice && (
              <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-400">
                <span>{notice}</span>
                <button type="button" onClick={() => setNotice("")}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {loading ? (
              <div className="rounded-2xl border border-fd-border bg-fd-card p-10 text-center font-mono text-xs text-fd-muted-foreground">
                Loading Admin Control Plane…
              </div>
            ) : activeTab === "overview" ? (
              /* ==============================================================
                 TAB 1: OVERVIEW (Matches lightweight_api_admin_overview mockup)
                 ============================================================== */
              <div className="space-y-6">
                <div>
                  <h1 className="font-serif text-3xl font-semibold tracking-tight text-fd-foreground sm:text-4xl">
                    Overview
                  </h1>
                  <p className="mt-1 text-sm text-fd-muted-foreground">
                    Last 24 hours · Auto-refreshes every 10s
                  </p>
                </div>

                {/* 5 KPI Sparkline Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
                  <div className="rounded-2xl border border-fd-border bg-fd-card p-5">
                    <div className="text-xs text-fd-muted-foreground">Requests</div>
                    <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-fd-foreground">
                      {fmtCompact(totalObsRequests)}
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-emerald-400">
                        {monitoring?.requests_in_flight ?? 0} in flight
                      </span>
                      <MiniSparkline values={monitoring?.traffic?.requests_hourly ?? []} />
                    </div>
                  </div>

                  <div className="rounded-2xl border border-fd-border bg-fd-card p-5">
                    <div className="text-xs text-fd-muted-foreground">Active Users</div>
                    <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-fd-foreground">
                      {fmt(analytics?.totals.active_users ?? users.length)}
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-emerald-400">
                        {fmt(analytics?.totals.active_keys ?? 0)} active keys
                      </span>
                      <MiniSparkline
                        values={(analytics?.daily_series ?? []).map((d) => d.requests)}
                      />
                    </div>
                  </div>

                  <div className="rounded-2xl border border-fd-border bg-fd-card p-5">
                    <div className="text-xs text-fd-muted-foreground">Error Rate</div>
                    <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-fd-foreground">
                      {errorRatePct}%
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-fd-muted-foreground">
                        {fmt(err4xx5xx)} 4xx/5xx
                      </span>
                      <MiniSparkline
                        values={(analytics?.daily_series ?? []).map((d) => d.errors)}
                      />
                    </div>
                  </div>

                  <div className="rounded-2xl border border-fd-border bg-fd-card p-5">
                    <div className="text-xs text-fd-muted-foreground">Latency</div>
                    <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-fd-foreground">
                      {avgLatencyText}
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-fd-muted-foreground">
                        Server avg ·{" "}
                        {monitoring?.latency.observations != null
                          ? `${fmtCompact(monitoring.latency.observations)} req`
                          : "—"}
                      </span>
                      <MiniSparkline values={monitoring?.traffic?.visitors_hourly ?? []} />
                    </div>
                  </div>

                  <div className="rounded-2xl border border-fd-border bg-fd-card p-5">
                    <div className="text-xs text-fd-muted-foreground">Database &amp; Pool</div>
                    <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-emerald-400">
                      {overviewInfo?.database === "connected" ? "99.98%" : "Degraded"}
                    </div>
                    <div className="mt-3 flex items-center justify-between font-mono text-[11px] text-fd-muted-foreground">
                      <span>
                        Pool {monitoring?.database_pool.idle ?? 0}/
                        {monitoring?.database_pool.size ?? 0} idle
                      </span>
                      <span className="h-1.5 w-12 rounded-full bg-fd-primary/70" />
                    </div>
                  </div>
                </div>

                {/* Middle Row: Traffic Area Chart + Top Services */}
                <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                  <section className="rounded-2xl border border-fd-border bg-fd-card p-6 xl:col-span-8">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-base font-semibold text-fd-foreground">Traffic</h2>
                        <p className="text-xs text-fd-muted-foreground">
                          Rolling 24-hour external telemetry (loopback excluded)
                        </p>
                      </div>
                      <div className="inline-flex rounded-xl border border-fd-border bg-fd-background p-1 text-xs">
                        {(
                          [
                            ["requests", "Requests"],
                            ["visitors", "Visitors"],
                            ["bytes", "KB Served"],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setTrafficMetric(id)}
                            className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                              trafficMetric === id
                                ? "bg-fd-secondary text-fd-foreground"
                                : "text-fd-muted-foreground hover:text-fd-foreground"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <SmoothAreaChart values={trafficSeries} />
                  </section>

                  <section className="flex flex-col justify-between rounded-2xl border border-fd-border bg-fd-card p-6 xl:col-span-4">
                    <div>
                      <div className="flex items-center justify-between">
                        <h2 className="text-base font-semibold text-fd-foreground">Top Services</h2>
                        <button
                          type="button"
                          onClick={() => setActiveTab("usage")}
                          className="text-xs text-fd-muted-foreground hover:text-fd-primary"
                        >
                          View all
                        </button>
                      </div>
                      <div className="mt-5 space-y-4">
                        {overviewServices.map((svc) => {
                          const widthPct =
                            svc.requests > 0
                              ? Math.max(8, Math.round((svc.requests / maxOverviewSvc) * 100))
                              : 0;
                          return (
                            <div key={svc.service}>
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium capitalize text-fd-foreground">
                                  {svc.service}
                                </span>
                                <span className="font-mono text-fd-muted-foreground">
                                  {fmtCompact(svc.requests)}
                                </span>
                              </div>
                              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-fd-secondary">
                                <div
                                  className={`h-full rounded-full ${
                                    svc.requests > 0 ? "bg-fd-primary" : "bg-fd-primary/35"
                                  }`}
                                  style={{ width: `${widthPct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    <p className="mt-4 font-mono text-[11px] text-fd-muted-foreground">
                      7-day total: {fmt(analytics?.totals.requests_7d ?? 0)} authenticated requests
                    </p>
                  </section>
                </div>

                {/* Bottom Row: Service Health Grid + Recent Activity */}
                <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                  <section className="rounded-2xl border border-fd-border bg-fd-card p-6 xl:col-span-6">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-semibold text-fd-foreground">Service Health</h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab("services")}
                        className="text-xs text-fd-muted-foreground hover:text-fd-primary"
                      >
                        Manage kill-switches
                      </button>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {healthCards.map((c) => {
                        const paused =
                          !c.alwaysOn && (disabledSet.has("all") || disabledSet.has(c.slug));
                        return (
                          <button
                            key={c.label}
                            type="button"
                            onClick={() => setActiveTab("services")}
                            className="rounded-xl border border-fd-border bg-fd-background/60 p-3.5 text-left transition-colors hover:border-fd-primary/40"
                          >
                            <div className="flex items-center gap-2 text-xs font-semibold text-fd-foreground">
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${
                                  paused ? "bg-red-500" : "bg-emerald-400"
                                }`}
                              />
                              <span className="truncate">{c.label}</span>
                            </div>
                            <div
                              className={`mt-1 pl-4 font-mono text-[11px] ${
                                paused ? "text-red-400" : "text-emerald-400"
                              }`}
                            >
                              {paused ? "Disabled" : "Active"}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section className="rounded-2xl border border-fd-border bg-fd-card p-6 xl:col-span-6">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-semibold text-fd-foreground">
                        Recent Activity
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab("audit")}
                        className="text-xs text-fd-muted-foreground hover:text-fd-primary"
                      >
                        View log
                      </button>
                    </div>
                    <div className="mt-4 divide-y divide-fd-border">
                      {auditEvents.slice(0, 5).map((ev) => (
                        <div
                          key={ev.id}
                          className="flex items-center justify-between gap-3 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-fd-foreground">{ev.event_type}</span>
                            {ev.username && (
                              <span className="ml-2 font-mono text-[11px] text-fd-muted-foreground">
                                by @{ev.username}
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-fd-muted-foreground">
                            {relTime(ev.created_at)}
                          </span>
                        </div>
                      ))}
                      {auditEvents.length === 0 && (
                        <p className="py-4 text-xs text-fd-muted-foreground">
                          No recent security or administration events recorded yet.
                        </p>
                      )}
                    </div>
                  </section>
                </div>
              </div>
            ) : activeTab === "users" ? (
              /* ==============================================================
                 TAB 2: USERS (Matches lightweight_api_admin_users_v2 mockup)
                 ============================================================== */
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h1 className="font-serif text-3xl font-semibold tracking-tight text-fd-foreground sm:text-4xl">
                      Users
                    </h1>
                    <p className="mt-1 font-mono text-xs text-fd-muted-foreground">
                      {fmt(users.length)} accounts
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={exportUsersCsv}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-fd-primary px-4 text-xs font-semibold text-fd-primary-foreground shadow-xs hover:opacity-90"
                  >
                    <Download className="h-3.5 w-3.5" /> Export CSV
                  </button>
                </div>

                {/* Filter Row */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative min-w-[230px] flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fd-muted-foreground" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => {
                        setUserSearch(e.target.value);
                        setUserPage(1);
                      }}
                      placeholder="Search email or username"
                      className="h-10 w-full rounded-xl border border-fd-border bg-fd-card pl-10 pr-4 text-sm text-fd-foreground outline-none focus:border-fd-primary"
                    />
                  </div>
                  <select
                    value={userRoleFilter}
                    onChange={(e) => {
                      setUserRoleFilter(e.target.value);
                      setUserPage(1);
                    }}
                    className="h-10 rounded-xl border border-fd-border bg-fd-card px-3.5 text-xs font-medium text-fd-foreground outline-none focus:border-fd-primary"
                  >
                    <option value="all">Role: All</option>
                    <option value="free">Role: Free</option>
                    <option value="pro">Role: Pro</option>
                    <option value="team">Role: Team</option>
                    <option value="admin">Role: Admin</option>
                  </select>
                  <select
                    value={userStatusFilter}
                    onChange={(e) => {
                      setUserStatusFilter(e.target.value);
                      setUserPage(1);
                    }}
                    className="h-10 rounded-xl border border-fd-border bg-fd-card px-3.5 text-xs font-medium text-fd-foreground outline-none focus:border-fd-primary"
                  >
                    <option value="all">Status: All</option>
                    <option value="active">Status: Active</option>
                    <option value="suspended">Status: Suspended</option>
                  </select>
                  <select
                    value={userSort}
                    onChange={(e) =>
                      setUserSort(e.target.value as "newest" | "usage" | "username")
                    }
                    className="h-10 rounded-xl border border-fd-border bg-fd-card px-3.5 text-xs font-medium text-fd-foreground outline-none focus:border-fd-primary"
                  >
                    <option value="newest">Sort: Newest</option>
                    <option value="usage">Sort: Highest Usage</option>
                    <option value="username">Sort: Username A–Z</option>
                  </select>
                </div>

                {/* Users Data Table */}
                <div className="overflow-x-auto rounded-2xl border border-fd-border bg-fd-card">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-fd-border bg-fd-secondary/50 font-mono text-[11px] uppercase tracking-wider text-fd-muted-foreground">
                        <th className="px-5 py-3.5">User</th>
                        <th className="px-4 py-3.5">Plan</th>
                        <th className="px-4 py-3.5">Usage Today</th>
                        <th className="px-4 py-3.5">Rate Limit</th>
                        <th className="px-4 py-3.5">Status</th>
                        <th className="px-4 py-3.5">Last Login</th>
                        <th className="px-4 py-3.5 text-right" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-fd-border">
                      {pagedUsers.map((u) => {
                        const isSelected = u.id === selectedUserId;
                        const dayPct = Math.min(
                          100,
                          Math.round((u.usage.used_today / Math.max(u.daily_quota, 1)) * 100)
                        );
                        return (
                          <tr
                            key={u.id}
                            onClick={() => openUserDrawer(u)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? "bg-fd-primary/10" : "hover:bg-fd-accent/35"
                            }`}
                          >
                            <td className="px-5 py-3.5">
                              <div className="flex items-center gap-3">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-fd-border bg-fd-background font-mono text-xs font-semibold uppercase text-fd-foreground">
                                  {(u.username[0] ?? "U").toUpperCase()}
                                </span>
                                <div className="min-w-0">
                                  <div className="truncate font-semibold text-fd-foreground">
                                    @{u.username}
                                  </div>
                                  <div className="truncate font-mono text-[11px] text-fd-muted-foreground">
                                    {u.email}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <span
                                className={`inline-flex rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold capitalize ${
                                  PLAN_BADGE[u.role] ?? PLAN_BADGE.free
                                }`}
                              >
                                {ROLE_DEFAULTS[u.role]?.label ?? u.role}
                              </span>
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="font-mono text-xs text-fd-foreground">
                                {fmt(u.usage.used_today)}{" "}
                                <span className="text-fd-muted-foreground">
                                  / {fmt(u.daily_quota)}
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-28 overflow-hidden rounded-full bg-fd-secondary">
                                <div
                                  className="h-full rounded-full bg-fd-primary"
                                  style={{ width: `${dayPct}%` }}
                                />
                              </div>
                            </td>
                            <td className="px-4 py-3.5 font-mono text-fd-foreground">
                              {fmt(u.rate_limit_per_min)}/min
                            </td>
                            <td className="px-4 py-3.5">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold capitalize ${
                                  u.status === "active"
                                    ? "bg-emerald-500/15 text-emerald-400"
                                    : "bg-red-500/15 text-red-400"
                                }`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    u.status === "active" ? "bg-emerald-400" : "bg-red-400"
                                  }`}
                                />
                                {u.status}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 font-mono text-[11px] text-fd-muted-foreground">
                              {relTime(u.last_login_at)}
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <MoreHorizontal className="inline h-4 w-4 text-fd-muted-foreground" />
                            </td>
                          </tr>
                        );
                      })}
                      {pagedUsers.length === 0 && (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-5 py-10 text-center text-sm text-fd-muted-foreground"
                          >
                            No accounts match your filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>

                  {/* Pagination Footer */}
                  <div className="flex items-center justify-between border-t border-fd-border px-5 py-3 text-xs text-fd-muted-foreground">
                    <span className="font-mono">
                      {filteredUsers.length === 0
                        ? "0 accounts"
                        : `${(userPage - 1) * PAGE_SIZE + 1}–${Math.min(
                            userPage * PAGE_SIZE,
                            filteredUsers.length
                          )} of ${fmt(filteredUsers.length)}`}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={userPage <= 1}
                        onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                        className="rounded-lg border border-fd-border bg-fd-background px-3 py-1 font-medium text-fd-foreground disabled:opacity-40"
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={userPage >= totalUserPages}
                        onClick={() => setUserPage((p) => Math.min(totalUserPages, p + 1))}
                        className="rounded-lg border border-fd-border bg-fd-background px-3 py-1 font-medium text-fd-foreground disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : activeTab === "plans" ? (
              <PlansBillingTab
                plans={analytics?.plans ?? []}
                csrf={getPortalCsrf()}
                onSaved={async (msg) => {
                  setNotice(msg);
                  await loadAll({ silent: true });
                }}
                onError={setError}
              />
            ) : activeTab === "keys" ? (
              <ApiKeysTab
                myKeys={myKeys}
                allKeys={analytics?.all_keys ?? []}
                csrf={getPortalCsrf()}
                adminFetch={adminBffFetch}
                onReload={() => loadAll({ silent: true })}
                onError={setError}
                onNotice={setNotice}
              />
            ) : activeTab === "usage" ? (
              <UsageAnalyticsTab
                analytics={analytics}
                hostMetrics={hostMetrics}
                statusCounts={monitoring?.status_counts ?? {}}
              />
            ) : activeTab === "services" ? (
              <ServicesTab
                disabledServices={disabledList}
                csrf={getPortalCsrf()}
                onUpdated={(next, msg) => {
                  setNotice(msg);
                  setAnalytics((prev) => (prev ? { ...prev, disabled_services: next } : prev));
                }}
                onError={setError}
              />
            ) : activeTab === "audit" ? (
              <AuditLogTab events={auditEvents} />
            ) : activeTab === "security" ? (
              <SecurityTab
                sessions={sessions}
                adminFetch={adminBffFetch}
                onReload={() => loadAll({ silent: true })}
                onError={setError}
                onNotice={setNotice}
              />
            ) : (
              <SettingsTab
                apiKeyRequired={apiKeyRequired}
                resources={resources}
                adminFetch={adminBffFetch}
                onReload={() => loadAll({ silent: true })}
                onError={setError}
                onNotice={setNotice}
              />
            )}
          </main>

          {/* ================================================================
              RIGHT-HAND USER DETAIL SLIDE-OVER DRAWER (Matches Users mockup)
              ================================================================ */}
          {activeTab === "users" && selectedUser && (
            <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[380px] shrink-0 flex-col justify-between overflow-y-auto border-l border-fd-border bg-fd-card p-6 shadow-2xl xl:sticky xl:top-16 xl:h-[calc(100vh-4rem)] xl:shadow-none">
              <div className="space-y-5">
                {/* User Identity Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-fd-primary/40 bg-fd-primary/15 font-mono text-sm font-bold uppercase text-fd-primary">
                      {(selectedUser.username[0] ?? "U").toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-fd-foreground">
                        @{selectedUser.username}
                      </div>
                      <div className="truncate font-mono text-xs text-fd-muted-foreground">
                        {selectedUser.email}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedUserId(null)}
                    className="rounded-lg p-1 text-fd-muted-foreground hover:bg-fd-accent hover:text-fd-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Plan & Quota Form */}
                <div className="space-y-3.5">
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-medium text-fd-muted-foreground">
                      Plan
                    </span>
                    <select
                      value={drawerRole}
                      onChange={(e) => {
                        const r = e.target.value as PlanRole;
                        setDrawerRole(r);
                        setDrawerRpm(String(ROLE_DEFAULTS[r].rpm));
                        setDrawerDaily(String(ROLE_DEFAULTS[r].daily));
                      }}
                      className="h-10 w-full rounded-xl border border-fd-border bg-fd-background px-3 text-sm text-fd-foreground outline-none focus:border-fd-primary"
                    >
                      <option value="free">Free</option>
                      <option value="pro">Pro</option>
                      <option value="team">Team</option>
                      <option value="admin">Admin</option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-1.5 block text-xs font-medium text-fd-muted-foreground">
                      Rate limit / min
                    </span>
                    <input
                      type="number"
                      min={1}
                      value={drawerRpm}
                      onChange={(e) => setDrawerRpm(e.target.value)}
                      className="h-10 w-full rounded-xl border border-fd-border bg-fd-background px-3.5 font-mono text-sm text-fd-foreground outline-none focus:border-fd-primary"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1.5 block text-xs font-medium text-fd-muted-foreground">
                      Daily quota
                    </span>
                    <input
                      type="number"
                      min={1}
                      value={drawerDaily}
                      onChange={(e) => setDrawerDaily(e.target.value)}
                      className="h-10 w-full rounded-xl border border-fd-border bg-fd-background px-3.5 font-mono text-sm text-fd-foreground outline-none focus:border-fd-primary"
                    />
                  </label>

                  {(drawerRole !== selectedUser.role ||
                    drawerRpm !== String(selectedUser.rate_limit_per_min) ||
                    drawerDaily !== String(selectedUser.daily_quota)) && (
                    <button
                      type="button"
                      disabled={drawerBusy}
                      onClick={() => void saveDrawerPlanLimits()}
                      className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-fd-primary text-xs font-semibold text-fd-primary-foreground shadow-xs hover:opacity-90 disabled:opacity-50"
                    >
                      {drawerBusy ? "Saving…" : "Save Plan & Limits"}
                    </button>
                  )}
                </div>

                {/* Usage (Last 7 days) Vertical Gold Bars */}
                <div>
                  <div className="text-xs font-medium text-fd-muted-foreground">
                    Usage (Last 7 days)
                  </div>
                  {(() => {
                    const hist =
                      selectedUser.daily_history && selectedUser.daily_history.length === 7
                        ? selectedUser.daily_history
                        : Array.from({ length: 7 }, (_, i) => ({
                            date: `d-${i}`,
                            requests: 0,
                          }));
                    const maxH = Math.max(...hist.map((d) => d.requests), 1);
                    return (
                      <div className="mt-3 grid h-28 grid-cols-7 items-end gap-2 rounded-xl border border-fd-border bg-fd-background/50 px-3 pb-2.5 pt-4">
                        {hist.map((d, idx) => {
                          const hPct =
                            d.requests > 0 ? Math.max(10, Math.round((d.requests / maxH) * 100)) : 6;
                          const dayInitial =
                            d.date.length === 10
                              ? ["S", "M", "T", "W", "T", "F", "S"][
                                  new Date(`${d.date}T00:00:00Z`).getUTCDay()
                                ]
                              : ["M", "T", "W", "T", "F", "S", "S"][idx];
                          return (
                            <div
                              key={d.date}
                              title={`${d.date}: ${fmt(d.requests)} requests`}
                              className="flex h-full flex-col items-center justify-end gap-1.5"
                            >
                              <div className="flex w-full flex-1 items-end justify-center">
                                <div
                                  className={`w-3.5 rounded-t-md ${
                                    d.requests > 0 ? "bg-fd-primary" : "bg-fd-secondary"
                                  }`}
                                  style={{ height: `${hPct}%` }}
                                />
                              </div>
                              <span className="font-mono text-[10px] text-fd-muted-foreground">
                                {dayInitial}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>

                {/* User's API Key Controls */}
                <div>
                  <div className="mb-1.5 text-xs font-medium text-fd-muted-foreground">API key</div>
                  {selectedUser.active_key_prefix ? (
                    <div className="flex items-center gap-2">
                      <code className="flex h-9 flex-1 items-center truncate rounded-xl border border-fd-border bg-fd-background px-3 font-mono text-xs text-fd-foreground">
                        {selectedUser.active_key_prefix}…
                      </code>
                      <button
                        type="button"
                        disabled={drawerBusy}
                        onClick={() => void handleDrawerKeyAction("rotate")}
                        className="h-9 rounded-xl border border-fd-border bg-fd-background px-3 text-xs font-medium text-fd-foreground hover:bg-fd-accent"
                      >
                        Rotate
                      </button>
                      <button
                        type="button"
                        disabled={drawerBusy}
                        onClick={() => void handleDrawerKeyAction("revoke")}
                        className="h-9 rounded-xl border border-fd-border bg-fd-background px-3 text-xs font-medium text-fd-foreground hover:border-red-500/40 hover:text-red-400"
                      >
                        Revoke
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-fd-border px-3 py-2.5 font-mono text-xs text-fd-muted-foreground">
                      No active API key
                    </div>
                  )}

                  {rotatedUserSecret && (
                    <div className="mt-2.5 rounded-xl border border-fd-primary/40 bg-fd-primary/10 p-3">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-fd-primary">
                        <span>New key secret</span>
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(rotatedUserSecret);
                            setCopiedUserSecret(true);
                            setTimeout(() => setCopiedUserSecret(false), 1600);
                          }}
                          className="inline-flex items-center gap-1"
                        >
                          {copiedUserSecret ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedUserSecret ? "Copied" : "Copy"}
                        </button>
                      </div>
                      <code className="mt-1 block break-all font-mono text-[11px] text-fd-foreground">
                        {rotatedUserSecret}
                      </code>
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Drawer Actions */}
              <div className="mt-6 space-y-2.5 border-t border-fd-border pt-4">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={drawerBusy}
                    onClick={() => void handleDrawerResetUsage()}
                    className="h-9 rounded-xl border border-fd-border bg-fd-background text-xs font-medium text-fd-foreground hover:bg-fd-accent disabled:opacity-50"
                  >
                    Reset usage
                  </button>
                  <button
                    type="button"
                    disabled={drawerBusy}
                    onClick={() => void handleDrawerForceSignout()}
                    className="h-9 rounded-xl border border-fd-border bg-fd-background text-xs font-medium text-fd-foreground hover:bg-fd-accent disabled:opacity-50"
                  >
                    Force sign-out
                  </button>
                </div>
                {selectedUser.id !== adminIdentity?.id && (
                  <>
                    <button
                      type="button"
                      disabled={drawerBusy}
                      onClick={() => void handleDrawerToggleSuspend()}
                      className={`h-10 w-full rounded-xl border text-xs font-semibold transition-colors disabled:opacity-50 ${
                        selectedUser.status === "active"
                          ? "border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
                          : "border-emerald-500/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                      }`}
                    >
                      {selectedUser.status === "active" ? "Suspend account" : "Reactivate account"}
                    </button>
                    <button
                      type="button"
                      disabled={drawerBusy}
                      onClick={() => void handleDrawerDeleteUser()}
                      className="h-10 w-full rounded-xl border border-red-500/40 bg-red-500/10 text-xs font-semibold text-red-400 transition-colors hover:bg-red-500/20 disabled:opacity-50"
                    >
                      Delete account
                    </button>
                  </>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>

      {/* ====================================================================
          CTRL+K QUICK COMMAND PALETTE
          ==================================================================== */}
      {paletteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 px-4 pt-24 backdrop-blur-xs"
          onClick={() => setPaletteOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-fd-border bg-fd-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-fd-border px-4 py-3">
              <Search className="h-4 w-4 text-fd-muted-foreground" />
              <input
                type="text"
                autoFocus
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                placeholder="Jump to admin tab, user (@username), or service…"
                className="flex-1 bg-transparent text-sm text-fd-foreground outline-none"
              />
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                className="rounded border border-fd-border px-1.5 py-0.5 font-mono text-[10px] text-fd-muted-foreground"
              >
                ESC
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto p-2 text-xs">
              {NAV_ITEMS.filter(
                (n) => !paletteQuery.trim() || n.label.toLowerCase().includes(paletteQuery.toLowerCase())
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setPaletteOpen(false);
                      setPaletteQuery("");
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-fd-foreground hover:bg-fd-accent"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Icon className="h-4 w-4 text-fd-primary" />
                      <span>{item.label}</span>
                    </span>
                    <span className="font-mono text-[10px] text-fd-muted-foreground">Section</span>
                  </button>
                );
              })}

              {paletteQuery.trim() &&
                users
                  .filter(
                    (u) =>
                      u.username.toLowerCase().includes(paletteQuery.toLowerCase()) ||
                      u.email.toLowerCase().includes(paletteQuery.toLowerCase())
                  )
                  .slice(0, 5)
                  .map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setActiveTab("users");
                        openUserDrawer(u);
                        setPaletteOpen(false);
                        setPaletteQuery("");
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-fd-foreground hover:bg-fd-accent"
                    >
                      <span>
                        <strong>@{u.username}</strong>{" "}
                        <span className="font-mono text-[11px] text-fd-muted-foreground">
                          {u.email}
                        </span>
                      </span>
                      <span className="font-mono text-[10px] uppercase text-fd-primary">
                        {u.role}
                      </span>
                    </button>
                  ))}

              {paletteQuery.trim() &&
                SERVICE_CATALOG_GROUPS.flatMap((g) => g.items)
                  .filter((s) => s.label.toLowerCase().includes(paletteQuery.toLowerCase()))
                  .slice(0, 5)
                  .map((s) => (
                    <button
                      key={s.slug}
                      type="button"
                      onClick={() => {
                        setActiveTab("services");
                        setPaletteOpen(false);
                        setPaletteQuery("");
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-fd-foreground hover:bg-fd-accent"
                    >
                      <span>{s.label}</span>
                      <span className="font-mono text-[10px] text-fd-muted-foreground">
                        /api/v1/{s.slug}
                      </span>
                    </button>
                  ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminWorkspace;
