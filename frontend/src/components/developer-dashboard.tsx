"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Gauge,
  KeyRound,
  Layers,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Trash2,
  Users,
  Zap,
} from "lucide-react";

type PlanRole = "free" | "pro" | "team" | "admin";

type UsageSnapshot = {
  used_this_minute: number;
  rate_limit_per_min: number;
  remaining_this_minute: number;
  minute_reset_in_secs: number;
  used_today: number;
  daily_quota: number;
  remaining_today: number;
};

type UserIdentity = {
  id: string;
  email: string;
  username: string;
  role: PlanRole;
  status: "active" | "suspended";
  max_keys: number;
  rate_limit_per_min: number;
  daily_quota: number;
  usage: UsageSnapshot;
  permissions: string[];
};

type ApiKeyItem = {
  id: string;
  name: string;
  key_prefix: string;
  status: "enabled" | "disabled" | "revoked";
  created_at: string | null;
  last_used_at: string | null;
};

type PortalUserRow = {
  id: string;
  email: string;
  username: string;
  role: PlanRole;
  status: "active" | "suspended";
  rate_limit_per_min: number;
  daily_quota: number;
  usage: UsageSnapshot;
  active_keys: number;
  created_at: string | null;
  last_login_at: string | null;
};

type UserEditDraft = {
  role: PlanRole;
  rate_limit_per_min: string;
  daily_quota: string;
};

const ROLE_DEFAULTS: Record<PlanRole, { rpm: number; daily: number; label: string }> = {
  free: { rpm: 60, daily: 1000, label: "Free" },
  pro: { rpm: 300, daily: 25000, label: "Pro" },
  team: { rpm: 1000, daily: 150000, label: "Team" },
  admin: { rpm: 10000, daily: 1000000, label: "Admin" },
};

const ROLE_STYLES: Record<PlanRole, string> = {
  admin: "border-amber-400/50 bg-amber-400/15 text-amber-300",
  team: "border-sky-400/50 bg-sky-400/15 text-sky-300",
  pro: "border-emerald-400/50 bg-emerald-400/15 text-emerald-300",
  free: "border-fd-border bg-fd-secondary text-fd-foreground",
};

function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const hit = document.cookie
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : "";
}

function fmtNum(n: number): string {
  return new Intl.NumberFormat("en-US").format(n);
}

function pct(used: number, limit: number): number {
  if (limit <= 0) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

export function DeveloperDashboard() {
  const [user, setUser] = useState<UserIdentity | null>(null);
  const [csrfToken, setCsrfToken] = useState("");
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [users, setUsers] = useState<PortalUserRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, UserEditDraft>>({});
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Inline auth state (when logged out)
  const [authTab, setAuthTab] = useState<"login" | "register">("login");
  const [identifier, setIdentifier] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regUsername, setRegUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Single API key generation state
  const [newKeyName, setNewKeyName] = useState("Primary API Key");
  const [creatingKey, setCreatingKey] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<{ name: string; secret: string } | null>(
    null
  );
  const [copiedSecret, setCopiedSecret] = useState(false);

  const getCsrf = () => csrfToken || readCookie("lapi_user_csrf");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("tab") === "register") {
        setAuthTab("register");
      }
    }
  }, []);

  const syncDrafts = (list: PortalUserRow[]) => {
    const next: Record<string, UserEditDraft> = {};
    for (const u of list) {
      next[u.id] = {
        role: u.role,
        rate_limit_per_min: String(u.rate_limit_per_min),
        daily_quota: String(u.daily_quota),
      };
    }
    setDrafts(next);
  };

  const loadPortal = useCallback(async () => {
    setError("");
    try {
      const meRes = await fetch("/api/v1/auth/me", { credentials: "include", cache: "no-store" });
      if (meRes.status === 401) {
        setUser(null);
        setKeys([]);
        setUsers([]);
        return;
      }
      if (!meRes.ok) {
        setError("Failed to load account session.");
        return;
      }
      const meData = await meRes.json();
      const currentUser: UserIdentity = meData.user;
      setUser(currentUser);
      if (meData.csrf_token) setCsrfToken(meData.csrf_token);

      const keysRes = await fetch("/api/v1/portal/keys", {
        credentials: "include",
        cache: "no-store",
      });
      if (keysRes.ok) {
        const kd = await keysRes.json();
        setKeys(Array.isArray(kd.keys) ? kd.keys : []);
      }

      if (currentUser.permissions.includes("users:read")) {
        const usersRes = await fetch("/api/v1/portal/users", {
          credentials: "include",
          cache: "no-store",
        });
        if (usersRes.ok) {
          const ud = await usersRes.json();
          const list: PortalUserRow[] = Array.isArray(ud.users) ? ud.users : [];
          setUsers(list);
          syncDrafts(list);
        }
      }
    } catch {
      setError("Network error while connecting to portal API.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setAuthSubmitting(true);
    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Invalid credentials.");
        return;
      }
      setPassword("");
      if (data.csrf_token) setCsrfToken(data.csrf_token);
      await loadPortal();
    } catch {
      setError("Unable to reach authentication server.");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setAuthSubmitting(true);
    try {
      const res = await fetch("/api/v1/auth/register", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: regEmail.trim(),
          username: regUsername.trim(),
          password,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Registration failed.");
        return;
      }
      setPassword("");
      if (data.csrf_token) setCsrfToken(data.csrf_token);
      setNotice("Account created on the Free plan (60 req/min · 1,000 req/day).");
      await loadPortal();
    } catch {
      setError("Unable to reach authentication server.");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleCreateKey(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setCreatingKey(true);
    try {
      const res = await fetch("/api/v1/portal/keys", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCsrf(),
        },
        body: JSON.stringify({ name: newKeyName.trim() || "Primary API Key" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Unable to create API key.");
        return;
      }
      setRevealedSecret({ name: data.name, secret: data.secret });
      setNotice("API key generated. Copy the secret now — it will not be shown again.");
      await loadPortal();
    } finally {
      setCreatingKey(false);
    }
  }

  async function handleToggleKey(key: ApiKeyItem) {
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/portal/keys/${key.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCsrf(),
        },
        body: JSON.stringify({ status: key.status === "enabled" ? "disabled" : "enabled" }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error ?? "Failed to toggle key status.");
        return;
      }
      setNotice(`API key ${key.status === "enabled" ? "disabled" : "enabled"}.`);
      await loadPortal();
    } catch {
      setError("Unable to reach portal API.");
    }
  }

  async function handleRotateKey(key: ApiKeyItem) {
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/portal/keys/${key.id}/rotate`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": getCsrf() },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Failed to rotate key.");
        return;
      }
      setRevealedSecret({ name: data.name, secret: data.secret });
      setNotice("API key rotated. Copy the new secret now — it will not be shown again.");
      await loadPortal();
    } catch {
      setError("Unable to reach portal API.");
    }
  }

  async function handleRevokeKey(key: ApiKeyItem) {
    if (!window.confirm("Permanently revoke this API key? This cannot be undone.")) return;
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/portal/keys/${key.id}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "X-CSRF-Token": getCsrf() },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error ?? "Failed to revoke key.");
        return;
      }
      setNotice("API key revoked.");
      await loadPortal();
    } catch {
      setError("Unable to reach portal API.");
    }
  }

  async function handleSaveUserConfig(u: PortalUserRow) {
    const draft = drafts[u.id];
    if (!draft) return;
    setSavingUserId(u.id);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/portal/users/${u.id}/role`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCsrf(),
        },
        body: JSON.stringify({
          role: draft.role,
          rate_limit_per_min: parseInt(draft.rate_limit_per_min, 10),
          daily_quota: parseInt(draft.daily_quota, 10),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error ?? "Failed to save user config.");
        return;
      }
      setNotice(`Saved ${u.username} config.`);
      await loadPortal();
    } catch {
      setError("Unable to reach portal API.");
    } finally {
      setSavingUserId(null);
    }
  }

  async function handleResetUserUsage(u: PortalUserRow) {
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/portal/users/${u.id}/usage/reset`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": getCsrf() },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error ?? "Failed to reset usage.");
        return;
      }
      setNotice(`Reset live usage counters for ${u.username}.`);
      await loadPortal();
    } catch {
      setError("Unable to reach portal API.");
    }
  }

  async function handleToggleUserStatus(u: PortalUserRow) {
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/v1/portal/users/${u.id}/role`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCsrf(),
        },
        body: JSON.stringify({ status: u.status === "active" ? "suspended" : "active" }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data?.error ?? "Failed to toggle user status.");
        return;
      }
      setNotice(`${u.username} ${u.status === "active" ? "suspended" : "activated"}.`);
      await loadPortal();
    } catch {
      setError("Unable to reach portal API.");
    }
  }

  async function handleCopySecret() {
    if (!revealedSecret) return;
    await navigator.clipboard.writeText(revealedSecret.secret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2000);
  }

  async function handleLogout() {
    setError("");
    setNotice("");
    try {
      await fetch("/api/v1/auth/logout", { method: "POST", credentials: "include" });
      setUser(null);
      setKeys([]);
      setUsers([]);
      setCsrfToken("");
    } catch {
      setError("Logout failed. Please try again.");
    }
  }

  // ============================================================================
  // UNAUTHENTICATED VIEW — Editorial Split-Screen Auth + Live API Showcase
  // ============================================================================
  if (!user) {
    return (
      <div className="relative flex flex-1 items-center overflow-x-clip py-12 md:py-16">
        {/* Subtle ambient warm-gold backdrop */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-60 dark:opacity-100"
          style={{
            background:
              "radial-gradient(45% 50% at 72% 48%, color-mix(in oklab, var(--color-fd-primary) 11%, transparent), transparent 70%)",
          }}
        />

        <div className="relative mx-auto grid w-full max-w-[1280px] grid-cols-1 gap-7 px-6 md:px-10 lg:grid-cols-12 lg:items-stretch">
          {/* Left: Clean Auth Card */}
          <div className="flex flex-col justify-between rounded-2xl border border-fd-border bg-fd-card p-8 shadow-sm sm:p-11 lg:col-span-6">
            <div>
              <h1 className="font-serif text-4xl font-semibold tracking-tight text-fd-foreground sm:text-[42px] sm:leading-[1.1]">
                {authTab === "login" ? "Welcome back" : "Create your account"}
              </h1>
              <p className="mt-2.5 text-[15px] leading-relaxed text-fd-muted-foreground">
                {authTab === "login"
                  ? "Sign in to manage your API key and monitor live request usage."
                  : "Get instant access with 1 personal API key and 60 requests/min on Free."}
              </p>

              {/* Pill Segmented Tabs */}
              <div className="mt-7 grid grid-cols-2 rounded-full border border-fd-border bg-fd-background p-1 text-sm font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab("login");
                    setError("");
                  }}
                  className={`inline-flex h-10 items-center justify-center rounded-full transition-all ${
                    authTab === "login"
                      ? "bg-fd-primary text-fd-primary-foreground shadow-xs"
                      : "text-fd-muted-foreground hover:text-fd-foreground"
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab("register");
                    setError("");
                  }}
                  className={`inline-flex h-10 items-center justify-center rounded-full transition-all ${
                    authTab === "register"
                      ? "bg-fd-primary text-fd-primary-foreground shadow-xs"
                      : "text-fd-muted-foreground hover:text-fd-foreground"
                  }`}
                >
                  Create account
                </button>
              </div>

              {error && (
                <div className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500">
                  {error}
                </div>
              )}
              {notice && (
                <div className="mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400">
                  {notice}
                </div>
              )}

              {authTab === "login" ? (
                <form onSubmit={handleLogin} className="mt-7 space-y-5">
                  <div>
                    <label className="mb-2 block text-sm font-medium text-fd-foreground">
                      Email or Username
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="you@example.com"
                      className="h-12 w-full rounded-xl border border-fd-border bg-fd-background px-4 text-[15px] text-fd-foreground outline-none transition-colors focus:border-fd-primary"
                    />
                  </div>
                  <div>
                    <label className="mb-2 block text-sm font-medium text-fd-foreground">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="h-12 w-full rounded-xl border border-fd-border bg-fd-background pl-4 pr-11 text-[15px] text-fd-foreground outline-none transition-colors focus:border-fd-primary"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-fd-muted-foreground transition-colors hover:text-fd-foreground"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={authSubmitting}
                    className="mt-2 inline-flex h-12 w-full items-center justify-center rounded-xl bg-fd-primary px-5 text-[15px] font-semibold text-fd-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    {authSubmitting ? "Signing in…" : "Sign in to Dashboard"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleRegister} className="mt-7 space-y-5">
                  <div>
                    <label className="mb-2 block text-sm font-medium text-fd-foreground">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="dev@company.com"
                      className="h-12 w-full rounded-xl border border-fd-border bg-fd-background px-4 text-[15px] text-fd-foreground outline-none transition-colors focus:border-fd-primary"
                    />
                  </div>
                  <div>
                    <label className="mb-2 block text-sm font-medium text-fd-foreground">
                      Username
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={40}
                      pattern="[a-zA-Z0-9_-]+"
                      autoComplete="username"
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      placeholder="yourname"
                      className="h-12 w-full rounded-xl border border-fd-border bg-fd-background px-4 text-[15px] text-fd-foreground outline-none transition-colors focus:border-fd-primary"
                    />
                  </div>
                  <div>
                    <label className="mb-2 block text-sm font-medium text-fd-foreground">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className="h-12 w-full rounded-xl border border-fd-border bg-fd-background pl-4 pr-11 text-[15px] text-fd-foreground outline-none transition-colors focus:border-fd-primary"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-fd-muted-foreground transition-colors hover:text-fd-foreground"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={authSubmitting}
                    className="mt-2 inline-flex h-12 w-full items-center justify-center rounded-xl bg-fd-primary px-5 text-[15px] font-semibold text-fd-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    {authSubmitting ? "Creating account…" : "Create Free Account"}
                  </button>
                </form>
              )}
            </div>

            <div className="mt-9 border-t border-fd-border pt-6 text-center text-sm text-fd-muted-foreground">
              Looking for higher request limits?{" "}
              <Link
                href="/pricing"
                className="inline-flex items-center gap-1 font-semibold text-fd-primary hover:underline"
              >
                View Pricing <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {/* Right: Architectural Developer Showcase Panel */}
          <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-fd-border bg-fd-card p-8 sm:p-11 lg:col-span-6">
            {/* Subtle dot-grid surface texture */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-35 dark:opacity-25"
              style={{
                backgroundImage:
                  "radial-gradient(circle, currentColor 0.8px, transparent 0.8px)",
                backgroundSize: "18px 18px",
              }}
            />

            <div className="relative">
              <div className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-fd-primary">
                Lightweight API · v1
              </div>
              <h2 className="mt-3 font-serif text-4xl font-semibold leading-[1.08] tracking-tight text-fd-foreground sm:text-[42px]">
                One key.
                <br />
                33+ live providers.
              </h2>
              <p className="mt-3.5 max-w-lg text-[15px] leading-relaxed text-fd-muted-foreground">
                Authenticate once with your personal Bearer token and monitor real-time rate-limit
                headers across Drama, Komik, and Media Downloader routes.
              </p>
            </div>

            {/* Live Response Terminal Showcase */}
            <div className="relative my-8 overflow-hidden rounded-xl border border-fd-border bg-[#0d0d0e] text-[#e5e5e7] shadow-lg">
              <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-4 py-3">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
                  <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
                  <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
                </div>
                <span className="inline-flex items-center gap-1.5 font-mono text-xs text-white/75">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  Response
                </span>
                <span className="font-mono text-[11px] text-white/45">Rust / Axum</span>
              </div>
              <div className="space-y-2 p-5 font-mono text-[13px] leading-relaxed">
                <div>
                  <span className="font-semibold text-[#f5d96b]">GET</span>{" "}
                  <span className="text-white/90">/api/v1/dramabox/home?language=id</span>
                </div>
                <div className="text-white/60">
                  HTTP/1.1 <span className="font-semibold text-emerald-400">200 OK</span> · 84ms
                </div>
                <div className="my-3 h-px bg-white/10" />
                <div>
                  <span className="text-white/55">X-RateLimit-Limit:</span>{" "}
                  <span className="text-[#f5d96b]">300</span>
                </div>
                <div>
                  <span className="text-white/55">X-RateLimit-Remaining:</span>{" "}
                  <span className="text-emerald-400">299</span>
                </div>
                <div>
                  <span className="text-white/55">X-Quota-Daily-Remaining:</span>{" "}
                  <span className="text-sky-300">24,999</span>
                </div>
                <div>
                  <span className="text-white/55">Content-Type:</span>{" "}
                  <span className="text-amber-200/90">application/json</span>
                </div>
              </div>
            </div>

            {/* Clean Symmetrical 3-Column Platform Metrics Bar */}
            <div className="relative grid grid-cols-3 divide-x divide-fd-border overflow-hidden rounded-xl border border-fd-border bg-fd-background/85 backdrop-blur-xs">
              <div className="px-4 py-3.5 text-center">
                <div className="inline-flex items-center justify-center gap-1.5 font-mono text-base font-bold text-fd-foreground sm:text-lg">
                  <Layers className="h-4 w-4 text-fd-primary" />
                  <span>33+</span>
                </div>
                <div className="mt-0.5 text-xs text-fd-muted-foreground">Live Services</div>
              </div>
              <div className="px-4 py-3.5 text-center">
                <div className="inline-flex items-center justify-center gap-1.5 font-mono text-base font-bold text-fd-foreground sm:text-lg">
                  <Zap className="h-4 w-4 text-fd-primary" />
                  <span>&lt; 90ms</span>
                </div>
                <div className="mt-0.5 text-xs text-fd-muted-foreground">Avg Latency</div>
              </div>
              <div className="px-4 py-3.5 text-center">
                <div className="inline-flex items-center justify-center gap-1.5 font-mono text-base font-bold text-fd-foreground sm:text-lg">
                  <Activity className="h-4 w-4 text-fd-primary" />
                  <span>99.9%</span>
                </div>
                <div className="mt-0.5 text-xs text-fd-muted-foreground">API Uptime</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // AUTHENTICATED VIEW — Single API Key + Live Request Quotas + Admin RBAC Table
  // ============================================================================
  const activeKey = keys.find((k) => k.status !== "revoked") ?? null;
  const revokedKeys = keys.filter((k) => k.status === "revoked");
  const canManageUsers = user.permissions.includes("users:manage");
  const rpmPct = pct(user.usage.used_this_minute, user.rate_limit_per_min);
  const dailyPct = pct(user.usage.used_today, user.daily_quota);

  return (
    <div className="mx-auto w-full max-w-[1240px] flex-1 space-y-8 px-6 py-10 md:px-10">
      {/* Header & Account Identity */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-fd-border pb-6">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider ${
                ROLE_STYLES[user.role] ?? ROLE_STYLES.free
              }`}
            >
              <Shield className="h-3 w-3" /> {ROLE_DEFAULTS[user.role]?.label ?? user.role} Plan
            </span>
            <span className="font-mono text-xs text-fd-muted-foreground">{user.email}</span>
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-fd-foreground sm:text-4xl">
            Welcome, @{user.username}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadPortal()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-fd-border bg-fd-card px-3 text-xs font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground"
            title="Refresh live usage"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <Link
            href="/docs/playground"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-fd-border bg-fd-card px-3.5 text-xs font-medium text-fd-foreground transition-colors hover:bg-fd-accent"
          >
            Open Playground <ExternalLink className="h-3.5 w-3.5" />
          </Link>
          {user.role === "admin" && (
            <Link
              href="/admin"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-fd-primary/40 bg-fd-primary/15 px-3.5 text-xs font-semibold text-fd-primary transition-colors hover:bg-fd-primary/25"
            >
              <Shield className="h-3.5 w-3.5" /> Internal Console
            </Link>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-fd-border bg-fd-card px-3.5 text-xs font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </div>

      {/* Live Quota & Plan KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-fd-border bg-fd-card p-5">
          <div className="flex items-center justify-between font-mono text-[11px] font-semibold uppercase tracking-wider text-fd-muted-foreground">
            <span>Plan Role</span>
            <Shield className="h-3.5 w-3.5 text-fd-primary" />
          </div>
          <div className="mt-2 text-2xl font-bold capitalize text-fd-foreground">{user.role}</div>
          <div className="mt-1 text-xs text-fd-muted-foreground">
            Status:{" "}
            <span className="font-medium capitalize text-emerald-400">{user.status}</span>
          </div>
        </div>

        <div className="rounded-xl border border-fd-border bg-fd-card p-5">
          <div className="flex items-center justify-between font-mono text-[11px] font-semibold uppercase tracking-wider text-fd-muted-foreground">
            <span>Rate Limit / Min</span>
            <Gauge className="h-3.5 w-3.5 text-fd-primary" />
          </div>
          <div className="mt-2 text-2xl font-bold text-fd-foreground">
            {fmtNum(user.usage.used_this_minute)}{" "}
            <span className="text-sm font-normal text-fd-muted-foreground">
              / {fmtNum(user.rate_limit_per_min)}
            </span>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-fd-secondary">
            <div
              className={`h-full rounded-full transition-all ${
                rpmPct >= 90 ? "bg-red-500" : "bg-fd-primary"
              }`}
              style={{ width: `${rpmPct}%` }}
            />
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-fd-muted-foreground">
            Resets in {user.usage.minute_reset_in_secs}s
          </div>
        </div>

        <div className="rounded-xl border border-fd-border bg-fd-card p-5">
          <div className="flex items-center justify-between font-mono text-[11px] font-semibold uppercase tracking-wider text-fd-muted-foreground">
            <span>Daily Quota</span>
            <Activity className="h-3.5 w-3.5 text-fd-primary" />
          </div>
          <div className="mt-2 text-2xl font-bold text-fd-foreground">
            {fmtNum(user.usage.used_today)}{" "}
            <span className="text-sm font-normal text-fd-muted-foreground">
              / {fmtNum(user.daily_quota)}
            </span>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-fd-secondary">
            <div
              className={`h-full rounded-full transition-all ${
                dailyPct >= 90 ? "bg-red-500" : "bg-emerald-400"
              }`}
              style={{ width: `${dailyPct}%` }}
            />
          </div>
          <div className="mt-1.5 font-mono text-[11px] text-fd-muted-foreground">
            {fmtNum(user.usage.remaining_today)} requests remaining today
          </div>
        </div>

        <div className="rounded-xl border border-fd-border bg-fd-card p-5">
          <div className="flex items-center justify-between font-mono text-[11px] font-semibold uppercase tracking-wider text-fd-muted-foreground">
            <span>Personal API Key</span>
            <KeyRound className="h-3.5 w-3.5 text-fd-primary" />
          </div>
          <div className="mt-2 text-2xl font-bold text-fd-foreground">
            {activeKey ? "1 / 1" : "0 / 1"}
          </div>
          <div className="mt-1 text-xs text-fd-muted-foreground">
            {activeKey ? `Active (${activeKey.key_prefix}…)` : "Generate your API key below"}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400">
          {notice}
        </div>
      )}

      {/* One-time Revealed Secret Banner */}
      {revealedSecret && (
        <div className="rounded-xl border border-fd-primary/50 bg-fd-primary/10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-fd-primary">
                Save your API Key secret — shown once
              </div>
              <div className="mt-0.5 text-sm font-semibold text-fd-foreground">
                {revealedSecret.name}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopySecret}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-fd-primary px-3.5 text-xs font-semibold text-fd-primary-foreground"
            >
              {copiedSecret ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedSecret ? "Copied!" : "Copy Secret"}
            </button>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-fd-border bg-fd-background p-3 font-mono text-xs text-fd-foreground">
            <code>{revealedSecret.secret}</code>
          </pre>
        </div>
      )}

      {/* Personal API Key (1 Key per Account) */}
      <section className="rounded-2xl border border-fd-border bg-fd-card p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-5 w-5 text-fd-primary" />
            <div>
              <h2 className="text-lg font-semibold text-fd-foreground">Your Personal API Key</h2>
              <p className="text-xs text-fd-muted-foreground">
                1 API key per account · Pass via{" "}
                <code>Authorization: Bearer &lt;key&gt;</code> on any <code>/api/v1/*</code>{" "}
                endpoint.
              </p>
            </div>
          </div>
        </div>

        {!activeKey ? (
          <form
            onSubmit={handleCreateKey}
            className="flex flex-col items-start justify-between gap-4 rounded-xl border border-dashed border-fd-border bg-fd-background/50 p-6 sm:flex-row sm:items-center"
          >
            <div>
              <div className="text-sm font-semibold text-fd-foreground">No active API key yet</div>
              <p className="mt-1 text-xs text-fd-muted-foreground">
                Generate your personal Bearer key to start making authenticated requests (
                {fmtNum(user.rate_limit_per_min)} req/min · {fmtNum(user.daily_quota)} req/day).
              </p>
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <input
                type="text"
                maxLength={100}
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="Primary API Key"
                className="h-9 min-w-[180px] flex-1 rounded-lg border border-fd-border bg-fd-background px-3 text-xs text-fd-foreground outline-none focus:border-fd-primary sm:flex-initial"
              />
              <button
                type="submit"
                disabled={creatingKey}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-fd-primary px-4 text-xs font-semibold text-fd-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {creatingKey ? "Generating…" : "Generate API Key"}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-fd-border bg-fd-background/50 p-5 md:flex-row md:items-center">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-sm font-semibold text-fd-foreground">{activeKey.name}</span>
                <span
                  className={`inline-flex rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                    activeKey.status === "enabled"
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-amber-500/15 text-amber-400"
                  }`}
                >
                  {activeKey.status}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-4 font-mono text-xs text-fd-muted-foreground">
                <span>
                  Prefix: <strong className="text-fd-foreground">{activeKey.key_prefix}…</strong>
                </span>
                <span>Created: {activeKey.created_at ?? "—"}</span>
                <span>Last used: {activeKey.last_used_at ?? "Never"}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleToggleKey(activeKey)}
                className="rounded-lg border border-fd-border bg-fd-card px-3 py-1.5 text-xs font-medium text-fd-foreground hover:bg-fd-accent"
              >
                {activeKey.status === "enabled" ? "Disable" : "Enable"}
              </button>
              <button
                type="button"
                onClick={() => handleRotateKey(activeKey)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-fd-border bg-fd-card px-3 py-1.5 text-xs font-medium text-fd-foreground hover:bg-fd-accent"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Rotate Secret
              </button>
              <button
                type="button"
                onClick={() => handleRevokeKey(activeKey)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" /> Revoke
              </button>
            </div>
          </div>
        )}

        {revokedKeys.length > 0 && (
          <div className="mt-4 text-xs text-fd-muted-foreground">
            {revokedKeys.length} previously revoked key{revokedKeys.length > 1 ? "s" : ""} archived.
          </div>
        )}
      </section>

      {/* Admin RBAC Plan & Request Limit Management */}
      {canManageUsers && (
        <section className="rounded-2xl border border-fd-border bg-fd-card p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Users className="h-5 w-5 text-fd-primary" />
              <div>
                <h2 className="text-lg font-semibold text-fd-foreground">
                  Admin · Users, Plans &amp; Request Limits
                </h2>
                <p className="text-xs text-fd-muted-foreground">
                  Change user roles (<code>free</code>, <code>pro</code>, <code>team</code>,{" "}
                  <code>admin</code>), customize per-minute &amp; daily request limits, reset live
                  usage, or suspend accounts.
                </p>
              </div>
            </div>
            <span className="font-mono text-xs text-fd-muted-foreground">
              {users.length} users
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-fd-border">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-fd-border bg-fd-secondary font-mono text-[11px] uppercase tracking-wider text-fd-muted-foreground">
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Plan Role</th>
                  <th className="px-4 py-3">Req / Min</th>
                  <th className="px-4 py-3">Daily Quota</th>
                  <th className="px-4 py-3">Live Usage</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-fd-border">
                {users.map((u) => {
                  const draft = drafts[u.id] ?? {
                    role: u.role,
                    rate_limit_per_min: String(u.rate_limit_per_min),
                    daily_quota: String(u.daily_quota),
                  };
                  const dirty =
                    draft.role !== u.role ||
                    draft.rate_limit_per_min !== String(u.rate_limit_per_min) ||
                    draft.daily_quota !== String(u.daily_quota);
                  return (
                    <tr key={u.id} className="bg-fd-background/40">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-fd-foreground">@{u.username}</div>
                        <div className="font-mono text-[11px] text-fd-muted-foreground">
                          {u.email}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={`Plan role for ${u.username}`}
                          value={draft.role}
                          onChange={(e) => {
                            setDrafts((prev) => ({
                              ...prev,
                              [u.id]: { ...draft, role: e.target.value as PlanRole },
                            }));
                          }}
                          className="h-8 rounded-md border border-fd-border bg-fd-background px-2 font-mono text-xs text-fd-foreground outline-none focus:border-fd-primary"
                        >
                          <option value="free">free</option>
                          <option value="pro">pro</option>
                          <option value="team">team</option>
                          <option value="admin">admin</option>
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min={1}
                          max={10000000}
                          aria-label={`Requests per minute for ${u.username}`}
                          value={draft.rate_limit_per_min}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [u.id]: { ...draft, rate_limit_per_min: e.target.value },
                            }))
                          }
                          className="h-8 w-24 rounded-md border border-fd-border bg-fd-background px-2 font-mono text-xs text-fd-foreground outline-none focus:border-fd-primary"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min={1}
                          max={100000000}
                          aria-label={`Daily quota for ${u.username}`}
                          value={draft.daily_quota}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [u.id]: { ...draft, daily_quota: e.target.value },
                            }))
                          }
                          className="h-8 w-28 rounded-md border border-fd-border bg-fd-background px-2 font-mono text-xs text-fd-foreground outline-none focus:border-fd-primary"
                        />
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-fd-muted-foreground">
                        <div>{fmtNum(u.usage.used_this_minute)} / min</div>
                        <div>{fmtNum(u.usage.used_today)} / day</div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                            u.status === "active"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : "bg-red-500/15 text-red-400"
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!dirty || savingUserId === u.id}
                            onClick={() => handleSaveUserConfig(u)}
                            className="inline-flex h-7 items-center gap-1 rounded-md bg-fd-primary px-2.5 text-[11px] font-semibold text-fd-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
                          >
                            <Save className="h-3 w-3" />
                            {savingUserId === u.id ? "Saving…" : "Save"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResetUserUsage(u)}
                            title="Reset live minute & daily counters"
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-fd-border bg-fd-card px-2 text-[11px] font-medium text-fd-muted-foreground hover:text-fd-foreground"
                          >
                            <RotateCcw className="h-3 w-3" />
                          </button>
                          {u.id !== user.id && (
                            <button
                              type="button"
                              onClick={() => handleToggleUserStatus(u)}
                              className="h-7 rounded-md border border-fd-border bg-fd-card px-2.5 text-[11px] font-medium text-fd-foreground hover:bg-fd-accent"
                            >
                              {u.status === "active" ? "Suspend" : "Activate"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}