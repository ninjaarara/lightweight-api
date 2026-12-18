"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Activity,
  Check,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  Shield,
  Sliders,
  Trash2,
} from "lucide-react";

export type AdminPlanRow = {
  code: "free" | "pro" | "team" | "admin";
  name: string;
  price_idr_monthly: number;
  price_usd_monthly: number;
  yearly_discount_pct: number;
  rate_limit_per_min: number;
  daily_quota: number;
  is_public: boolean;
  user_count: number;
};

export type AdminGlobalKeyRow = {
  id: string;
  name: string;
  key_prefix: string;
  status: "enabled" | "disabled" | "revoked";
  owner_username: string | null;
  owner_email: string | null;
  owner_role: string | null;
  created_at: string | null;
  last_used_at: string | null;
};

export type AdminAnalytics = {
  totals: {
    total_users: number;
    active_users: number;
    suspended_users: number;
    active_keys: number;
    requests_today: number;
    errors_today: number;
    requests_7d: number;
    errors_7d: number;
  };
  plans: AdminPlanRow[];
  top_services: { service: string; requests: number; errors: number }[];
  top_users: {
    id: string;
    username: string;
    email: string;
    role: string;
    requests: number;
    errors: number;
  }[];
  daily_series: { date: string; requests: number; errors: number }[];
  all_keys: AdminGlobalKeyRow[];
  disabled_services: string[];
};

export type AuditEventRow = {
  id: number;
  event_type: string;
  created_at: string;
  username: string | null;
  metadata: Record<string, unknown>;
};

export type AdminSessionRow = {
  id: string;
  created_at: string;
  expires_at: string;
  last_seen_at: string;
  user_agent: string | null;
  current: boolean;
};

export type HostMetricsData = {
  configured: boolean;
  available?: boolean;
  generated_at: number;
  cpu_usage_percent?: number | null;
  memory_used_percent?: number | null;
  filesystem_used_percent?: number | null;
  network_receive_bytes_per_second?: number | null;
  network_transmit_bytes_per_second?: number | null;
  nginx_requests_per_second?: number | null;
  nginx_connections_active?: number | null;
  nginx_connections_waiting?: number | null;
};

export type ResourceRow = {
  id: string;
  name: string;
  data: Record<string, unknown>;
  created_at: string;
};

export type PersonalKeyRow = {
  id: string;
  name: string;
  key_prefix: string;
  status: "enabled" | "disabled" | "revoked";
  created_at: string | null;
  last_used_at: string | null;
};

export const SERVICE_CATALOG_GROUPS: {
  group: string;
  items: { slug: string; label: string; category: string }[];
}[] = [
  {
    group: "Streaming Services (1)",
    items: [{ slug: "streaming", label: "Streaming (Movies & TV)", category: "Streaming" }],
  },
  {
    group: "Short-Drama Services (9)",
    items: [
      { slug: "dramabox", label: "DramaBox", category: "Drama" },
      { slug: "melolo", label: "Melolo & Novels", category: "Drama" },
      { slug: "reelshort", label: "ReelShort", category: "Drama" },
      { slug: "shortmax", label: "ShortMax", category: "Drama" },
      { slug: "goodshort", label: "GoodShort", category: "Drama" },
      { slug: "netshort", label: "NetShort", category: "Drama" },
      { slug: "flickreels", label: "FlickReels", category: "Drama" },
      { slug: "mydrama", label: "MyDrama", category: "Drama" },
      { slug: "pinedrama", label: "PineDrama", category: "Drama" },
    ],
  },
  {
    group: "Komik & Manga Services (5)",
    items: [
      { slug: "komiku", label: "Komiku", category: "Komik" },
      { slug: "komikindo", label: "KomikIndo", category: "Komik" },
      { slug: "komikcast", label: "Komikcast", category: "Komik" },
      { slug: "mangaku", label: "Mangaku", category: "Komik" },
      { slug: "mangatoon", label: "MangaToon", category: "Komik" },
    ],
  },
  {
    group: "Media Downloader Platforms (19)",
    items: [
      { slug: "downloader/tiktok", label: "TikTok Downloader", category: "Downloader" },
      { slug: "downloader/youtube", label: "YouTube Downloader", category: "Downloader" },
      { slug: "downloader/spotify", label: "Spotify Downloader", category: "Downloader" },
      { slug: "downloader/instagram", label: "Instagram Downloader", category: "Downloader" },
      { slug: "downloader/twitter", label: "Twitter / X Downloader", category: "Downloader" },
      { slug: "downloader/facebook", label: "Facebook Downloader", category: "Downloader" },
      { slug: "downloader/pinterest", label: "Pinterest Downloader", category: "Downloader" },
      { slug: "downloader/threads", label: "Threads Downloader", category: "Downloader" },
      { slug: "downloader/bluesky", label: "Bluesky Downloader", category: "Downloader" },
      { slug: "downloader/douyin", label: "Douyin Downloader", category: "Downloader" },
      { slug: "downloader/kuaishou", label: "Kuaishou Downloader", category: "Downloader" },
      { slug: "downloader/capcut", label: "CapCut Downloader", category: "Downloader" },
      { slug: "downloader/dailymotion", label: "Dailymotion Downloader", category: "Downloader" },
      { slug: "downloader/linkedin", label: "LinkedIn Downloader", category: "Downloader" },
      { slug: "downloader/reddit", label: "Reddit Downloader", category: "Downloader" },
      { slug: "downloader/snapchat", label: "Snapchat Downloader", category: "Downloader" },
      { slug: "downloader/soundcloud", label: "SoundCloud Downloader", category: "Downloader" },
      { slug: "downloader/terabox", label: "Terabox Downloader", category: "Downloader" },
      { slug: "downloader/tumblr", label: "Tumblr Downloader", category: "Downloader" },
    ],
  },
];

function fmt(n: number): string {
  return new Intl.NumberFormat("en-US").format(n);
}

// ============================================================================
// 1. PLANS & BILLING TAB
// ============================================================================
export function PlansBillingTab({
  plans,
  csrf,
  onSaved,
  onError,
}: {
  plans: AdminPlanRow[];
  csrf: string;
  onSaved: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, AdminPlanRow>>(() =>
    Object.fromEntries(plans.map((p) => [p.code, { ...p }]))
  );
  const [syncUsers, setSyncUsers] = useState<Record<string, boolean>>({});
  const [savingCode, setSavingCode] = useState<string | null>(null);

  const getDraft = (p: AdminPlanRow) => drafts[p.code] ?? p;

  async function savePlan(p: AdminPlanRow) {
    const d = getDraft(p);
    setSavingCode(p.code);
    try {
      const res = await fetch(`/api/v1/portal/admin/plans/${encodeURIComponent(p.code)}`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
        },
        body: JSON.stringify({
          price_idr_monthly: Number(d.price_idr_monthly),
          price_usd_monthly: Number(d.price_usd_monthly),
          yearly_discount_pct: Number(d.yearly_discount_pct),
          rate_limit_per_min: Number(d.rate_limit_per_min),
          daily_quota: Number(d.daily_quota),
          sync_existing_users: Boolean(syncUsers[p.code]),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        onError(body?.error ?? "Failed to update plan.");
        return;
      }
      await onSaved(`Updated ${p.name} plan configuration.`);
    } finally {
      setSavingCode(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-fd-foreground">
          Plans &amp; Billing
        </h1>
        <p className="mt-1 text-sm text-fd-muted-foreground">
          Edit master plan pricing and default request quotas stored in <code>billing.plans</code>.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {plans.map((p) => {
          const d = getDraft(p);
          return (
            <div
              key={p.code}
              className="flex flex-col justify-between rounded-2xl border border-fd-border bg-fd-card p-6"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="font-serif text-xl font-semibold text-fd-foreground">
                      {p.name}
                    </span>
                    <span className="rounded-full border border-fd-border bg-fd-secondary px-2.5 py-0.5 font-mono text-[11px] uppercase text-fd-muted-foreground">
                      {p.code}
                    </span>
                  </div>
                  <span className="font-mono text-xs text-fd-primary">
                    {fmt(p.user_count)} accounts
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3.5 sm:grid-cols-3">
                  <label className="block">
                    <span className="mb-1 block font-mono text-[11px] text-fd-muted-foreground">
                      Price IDR / mo
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={d.price_idr_monthly}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [p.code]: { ...d, price_idr_monthly: Number(e.target.value) },
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-fd-border bg-fd-background px-3 font-mono text-xs text-fd-foreground outline-none focus:border-fd-primary"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-mono text-[11px] text-fd-muted-foreground">
                      Price USD / mo
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={d.price_usd_monthly}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [p.code]: { ...d, price_usd_monthly: Number(e.target.value) },
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-fd-border bg-fd-background px-3 font-mono text-xs text-fd-foreground outline-none focus:border-fd-primary"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-mono text-[11px] text-fd-muted-foreground">
                      Yearly Disc %
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={90}
                      value={d.yearly_discount_pct}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [p.code]: { ...d, yearly_discount_pct: Number(e.target.value) },
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-fd-border bg-fd-background px-3 font-mono text-xs text-fd-foreground outline-none focus:border-fd-primary"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-mono text-[11px] text-fd-muted-foreground">
                      Req / Minute
                    </span>
                    <input
                      type="number"
                      min={1}
                      value={d.rate_limit_per_min}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [p.code]: { ...d, rate_limit_per_min: Number(e.target.value) },
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-fd-border bg-fd-background px-3 font-mono text-xs text-fd-foreground outline-none focus:border-fd-primary"
                    />
                  </label>
                  <label className="col-span-2 block">
                    <span className="mb-1 block font-mono text-[11px] text-fd-muted-foreground">
                      Daily Request Quota
                    </span>
                    <input
                      type="number"
                      min={1}
                      value={d.daily_quota}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [p.code]: { ...d, daily_quota: Number(e.target.value) },
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-fd-border bg-fd-background px-3 font-mono text-xs text-fd-foreground outline-none focus:border-fd-primary"
                    />
                  </label>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-fd-border pt-4">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-fd-muted-foreground">
                  <input
                    type="checkbox"
                    checked={Boolean(syncUsers[p.code])}
                    onChange={(e) =>
                      setSyncUsers((prev) => ({ ...prev, [p.code]: e.target.checked }))
                    }
                    className="rounded border-fd-border accent-amber-400"
                  />
                  <span>Apply new limits to all current {p.name} users</span>
                </label>

                <button
                  type="button"
                  disabled={savingCode === p.code}
                  onClick={() => void savePlan(p)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-fd-primary px-4 text-xs font-semibold text-fd-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingCode === p.code ? "Saving…" : "Save Plan"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================================
// 2. API KEYS TAB (Admin Personal Key + Global Keys Directory)
// ============================================================================
export function ApiKeysTab({
  myKeys,
  allKeys,
  csrf,
  adminFetch,
  onReload,
  onError,
  onNotice,
}: {
  myKeys: PersonalKeyRow[];
  allKeys: AdminGlobalKeyRow[];
  csrf: string;
  adminFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onReload: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const myActive = myKeys.find((k) => k.status !== "revoked") ?? null;

  async function generateMyKey() {
    setCreating(true);
    try {
      const res = await fetch("/api/v1/portal/keys", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({ name: "Admin Personal Key" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onError(data?.error ?? "Unable to create personal key.");
        return;
      }
      setRevealed(data.secret);
      onNotice("Generated your personal Admin API key.");
      await onReload();
    } finally {
      setCreating(false);
    }
  }

  async function rotateMyKey(id: string) {
    const res = await fetch(`/api/v1/portal/keys/${id}/rotate`, {
      method: "POST",
      credentials: "include",
      headers: { "X-CSRF-Token": csrf },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      onError(data?.error ?? "Failed to rotate key.");
      return;
    }
    setRevealed(data.secret);
    onNotice("Rotated your personal API key.");
    await onReload();
  }

  async function updateGlobalKey(key: AdminGlobalKeyRow, action: "toggle" | "revoke" | "delete") {
    if (action === "revoke" && !window.confirm(`Revoke key ${key.key_prefix}…?`)) return;
    if (
      action === "delete" &&
      !window.confirm(`Permanently delete key ${key.key_prefix}…? This cannot be undone.`)
    ) {
      return;
    }
    const res =
      action === "delete"
        ? await adminFetch(`settings/api-keys/${encodeURIComponent(key.id)}?permanent=true`, {
            method: "DELETE",
          })
        : action === "revoke"
          ? await adminFetch(`settings/api-keys/${encodeURIComponent(key.id)}`, {
              method: "DELETE",
            })
          : await adminFetch(`settings/api-keys/${encodeURIComponent(key.id)}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ enabled: key.status !== "enabled" }),
            });
    if (!res.ok) {
      onError(action === "delete" ? "Failed to delete API key." : "Failed to update API key.");
      return;
    }
    onNotice(
      action === "delete"
        ? `Key ${key.key_prefix}… deleted.`
        : `Key ${key.key_prefix}… updated.`
    );
    await onReload();
  }

  const filtered = allKeys.filter((k) => {
    if (statusFilter !== "all" && k.status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      k.name.toLowerCase().includes(q) ||
      k.key_prefix.toLowerCase().includes(q) ||
      (k.owner_username ?? "").toLowerCase().includes(q) ||
      (k.owner_email ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-fd-foreground">
          API Keys
        </h1>
        <p className="mt-1 text-sm text-fd-muted-foreground">
          Manage your personal admin key and inspect or revoke Bearer keys across all accounts.
        </p>
      </div>

      {revealed && (
        <div className="rounded-2xl border border-fd-primary/50 bg-fd-primary/10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="font-mono text-xs font-bold uppercase tracking-wider text-fd-primary">
              Save your API Key secret — shown once
            </div>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(revealed);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-fd-primary px-3 text-xs font-semibold text-fd-primary-foreground"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied!" : "Copy Secret"}
            </button>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-fd-border bg-fd-background p-3 font-mono text-xs text-fd-foreground">
            <code>{revealed}</code>
          </pre>
        </div>
      )}

      {/* Admin's own personal key */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-fd-border bg-fd-card p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-fd-border bg-fd-background text-fd-primary">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-fd-foreground">Your Admin Personal Key</div>
            <div className="font-mono text-xs text-fd-muted-foreground">
              {myActive
                ? `${myActive.key_prefix}… · ${myActive.status} · last used ${myActive.last_used_at ?? "never"}`
                : "No personal key generated yet"}
            </div>
          </div>
        </div>
        <div>
          {!myActive ? (
            <button
              type="button"
              disabled={creating}
              onClick={() => void generateMyKey()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-fd-primary px-4 text-xs font-semibold text-fd-primary-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
              {creating ? "Generating…" : "Generate Personal Key"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void rotateMyKey(myActive.id)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-fd-border bg-fd-background px-3.5 text-xs font-medium text-fd-foreground hover:bg-fd-accent"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Rotate My Secret
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fd-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search prefix, key name, or @username…"
            className="h-10 w-full rounded-xl border border-fd-border bg-fd-card pl-10 pr-4 text-sm text-fd-foreground outline-none focus:border-fd-primary"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-xl border border-fd-border bg-fd-card px-3.5 text-xs font-medium text-fd-foreground outline-none focus:border-fd-primary"
        >
          <option value="all">Status: All</option>
          <option value="enabled">Enabled</option>
          <option value="disabled">Disabled</option>
          <option value="revoked">Revoked</option>
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-fd-border bg-fd-card">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-fd-border bg-fd-secondary/50 font-mono text-[11px] uppercase tracking-wider text-fd-muted-foreground">
              <th className="px-5 py-3.5">Key Prefix</th>
              <th className="px-4 py-3.5">Owner</th>
              <th className="px-4 py-3.5">Name</th>
              <th className="px-4 py-3.5">Status</th>
              <th className="px-4 py-3.5">Last Used</th>
              <th className="px-5 py-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-fd-border">
            {filtered.map((k) => (
              <tr key={k.id} className="hover:bg-fd-accent/30">
                <td className="px-5 py-3.5 font-mono font-semibold text-fd-foreground">
                  {k.key_prefix}…
                </td>
                <td className="px-4 py-3.5">
                  {k.owner_username ? (
                    <div>
                      <div className="font-medium text-fd-foreground">@{k.owner_username}</div>
                      <div className="font-mono text-[11px] text-fd-muted-foreground">
                        {k.owner_email}
                      </div>
                    </div>
                  ) : (
                    <span className="font-mono text-[11px] text-fd-muted-foreground">System</span>
                  )}
                </td>
                <td className="px-4 py-3.5 text-fd-foreground">{k.name}</td>
                <td className="px-4 py-3.5">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                      k.status === "enabled"
                        ? "bg-emerald-500/15 text-emerald-400"
                        : k.status === "disabled"
                          ? "bg-amber-500/15 text-amber-400"
                          : "bg-red-500/15 text-red-400"
                    }`}
                  >
                    {k.status}
                  </span>
                </td>
                <td className="px-4 py-3.5 font-mono text-[11px] text-fd-muted-foreground">
                  {k.last_used_at ? new Date(k.last_used_at).toLocaleString() : "Never"}
                </td>
                <td className="px-5 py-3.5 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    {k.status !== "revoked" && (
                      <>
                        <button
                          type="button"
                          onClick={() => void updateGlobalKey(k, "toggle")}
                          className="rounded-lg border border-fd-border bg-fd-background px-2.5 py-1 text-[11px] font-medium text-fd-foreground hover:bg-fd-accent"
                        >
                          {k.status === "enabled" ? "Disable" : "Enable"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void updateGlobalKey(k, "revoke")}
                          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-400 hover:bg-amber-500/20"
                        >
                          Revoke
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void updateGlobalKey(k, "delete")}
                      className="rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-400 hover:bg-red-500/20"
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-8 text-center text-sm text-fd-muted-foreground">
                  No API keys match your filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================================
// 3. USAGE & ANALYTICS TAB
// ============================================================================
export function UsageAnalyticsTab({
  analytics,
  hostMetrics,
  statusCounts,
}: {
  analytics: AdminAnalytics | null;
  hostMetrics: HostMetricsData | null;
  statusCounts: Record<string, number>;
}) {
  const daily = analytics?.daily_series ?? [];
  const maxDaily = Math.max(...daily.map((d) => d.requests), 1);
  const topServices = analytics?.top_services ?? [];
  const maxSvc = Math.max(...topServices.map((s) => s.requests), 1);
  const topUsers = analytics?.top_users ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-fd-foreground">
          Usage &amp; Analytics
        </h1>
        <p className="mt-1 text-sm text-fd-muted-foreground">
          7-day request aggregates from <code>telemetry.api_usage_daily</code> and live host
          telemetry.
        </p>
      </div>

      {/* 7-Day Daily Bar Chart + Response Status */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-fd-border bg-fd-card p-6 lg:col-span-8">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-fd-foreground">
                Daily Authenticated Volume (Last 7 Days)
              </div>
              <div className="text-xs text-fd-muted-foreground">
                {fmt(analytics?.totals.requests_7d ?? 0)} total requests ·{" "}
                {fmt(analytics?.totals.errors_7d ?? 0)} errors
              </div>
            </div>
          </div>
          <div className="mt-6 grid h-44 grid-cols-7 items-end gap-3 pt-4">
            {daily.map((d) => {
              const hPct = Math.max(6, Math.round((d.requests / maxDaily) * 100));
              return (
                <div key={d.date} className="flex h-full flex-col items-center justify-end gap-2">
                  <span className="font-mono text-[10px] text-fd-muted-foreground">
                    {d.requests > 0 ? fmt(d.requests) : "0"}
                  </span>
                  <div className="flex w-full max-w-[38px] flex-1 items-end rounded-t-lg bg-fd-secondary/50">
                    <div
                      className="w-full rounded-t-lg bg-fd-primary transition-all"
                      style={{ height: `${hPct}%` }}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-fd-muted-foreground">
                    {d.date.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-fd-border bg-fd-card p-6 lg:col-span-4">
          <div className="text-sm font-semibold text-fd-foreground">HTTP Status Classes</div>
          <div className="mt-1 text-xs text-fd-muted-foreground">
            Since current API process started
          </div>
          <div className="mt-5 space-y-3">
            {Object.entries(statusCounts).length === 0 ? (
              <div className="text-xs text-fd-muted-foreground">No requests recorded yet.</div>
            ) : (
              Object.entries(statusCounts)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([cls, count]) => {
                  const desc =
                    cls === "2xx"
                      ? "Success"
                      : cls === "3xx"
                        ? "Redirect"
                        : cls === "4xx"
                          ? "Client Error"
                          : cls === "5xx"
                            ? "Server Error"
                            : "Other";
                  return (
                    <div
                      key={cls}
                      className="flex items-center justify-between rounded-xl border border-fd-border bg-fd-background/60 px-3.5 py-2.5 font-mono text-xs"
                    >
                      <span className="flex items-center gap-2">
                        <span className="font-bold text-fd-primary">{cls}</span>
                        <span className="text-[11px] text-fd-muted-foreground">{desc}</span>
                      </span>
                      <span className="text-fd-foreground">{fmt(count)}</span>
                    </div>
                  );
                })
            )}
          </div>
        </div>
      </div>

      {/* Top Services & Top Users */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-fd-border bg-fd-card p-6">
          <div className="text-sm font-semibold text-fd-foreground">Requests by Service (7d)</div>
          <div className="mt-4 space-y-3.5">
            {topServices.length === 0 ? (
              <p className="text-xs text-fd-muted-foreground">
                No authenticated service traffic recorded in the last 7 days.
              </p>
            ) : (
              topServices.map((s) => (
                <div key={s.service}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium capitalize text-fd-foreground">{s.service}</span>
                    <span className="font-mono text-fd-muted-foreground">
                      {fmt(s.requests)} req · {fmt(s.errors)} err
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-fd-secondary">
                    <div
                      className="h-full rounded-full bg-fd-primary"
                      style={{ width: `${Math.max(4, Math.round((s.requests / maxSvc) * 100))}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-fd-border bg-fd-card p-6">
          <div className="text-sm font-semibold text-fd-foreground">Top Active Users (7d)</div>
          <div className="mt-4 divide-y divide-fd-border">
            {topUsers.map((u) => (
              <div key={u.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <span className="font-semibold text-fd-foreground">@{u.username}</span>{" "}
                  <span className="font-mono text-[11px] uppercase text-fd-primary">{u.role}</span>
                  <div className="font-mono text-[11px] text-fd-muted-foreground">{u.email}</div>
                </div>
                <div className="text-right font-mono">
                  <div className="font-semibold text-fd-foreground">{fmt(u.requests)} req</div>
                  <div className="text-[11px] text-fd-muted-foreground">{fmt(u.errors)} errors</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Host Telemetry */}
      <div className="rounded-2xl border border-fd-border bg-fd-card p-6">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold text-fd-foreground">Host Infrastructure</div>
            <div className="text-xs text-fd-muted-foreground">
              Node Exporter &amp; Nginx Prometheus collector
            </div>
          </div>
          <span className="rounded-full border border-fd-border px-2.5 py-0.5 font-mono text-[11px] text-fd-muted-foreground">
            {hostMetrics?.available ? "Live" : "Not configured"}
          </span>
        </div>
        {hostMetrics?.configured && hostMetrics.available ? (
          <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-fd-border bg-fd-background/50 p-4">
              <div className="font-mono text-[11px] text-fd-muted-foreground">CPU Usage</div>
              <div className="mt-1 font-mono text-xl font-bold text-fd-foreground">
                {hostMetrics.cpu_usage_percent?.toFixed(1) ?? "—"}%
              </div>
            </div>
            <div className="rounded-xl border border-fd-border bg-fd-background/50 p-4">
              <div className="font-mono text-[11px] text-fd-muted-foreground">Memory Used</div>
              <div className="mt-1 font-mono text-xl font-bold text-fd-foreground">
                {hostMetrics.memory_used_percent?.toFixed(1) ?? "—"}%
              </div>
            </div>
            <div className="rounded-xl border border-fd-border bg-fd-background/50 p-4">
              <div className="font-mono text-[11px] text-fd-muted-foreground">Filesystem</div>
              <div className="mt-1 font-mono text-xl font-bold text-fd-foreground">
                {hostMetrics.filesystem_used_percent?.toFixed(1) ?? "—"}%
              </div>
            </div>
            <div className="rounded-xl border border-fd-border bg-fd-background/50 p-4">
              <div className="font-mono text-[11px] text-fd-muted-foreground">Nginx Req/s</div>
              <div className="mt-1 font-mono text-xl font-bold text-fd-foreground">
                {hostMetrics.nginx_requests_per_second?.toFixed(1) ?? "—"}
              </div>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-xs text-fd-muted-foreground">
            Set <code>PROMETHEUS_URL</code> on the backend server to display live host CPU, RAM,
            disk, and Nginx connection rates.
          </p>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 4. SERVICES HEALTH & KILL-SWITCH TAB
// ============================================================================
export function ServicesTab({
  disabledServices,
  csrf,
  onUpdated,
  onError,
}: {
  disabledServices: string[];
  csrf: string;
  onUpdated: (next: string[], msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const disabledSet = new Set(disabledServices);
  const globalPaused = disabledSet.has("all");

  async function toggle(slug: string, enable: boolean) {
    setBusySlug(slug);
    try {
      const res = await fetch("/api/v1/portal/admin/services", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({ service: slug, enabled: enable }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onError(data?.error ?? "Failed to toggle service.");
        return;
      }
      onUpdated(
        Array.isArray(data.disabled_services) ? data.disabled_services : [],
        `${slug} is now ${enable ? "Active" : "Disabled (503 Maintenance)"}.`
      );
    } finally {
      setBusySlug(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-fd-foreground">
            Services &amp; Kill-Switches
          </h1>
          <p className="mt-1 text-sm text-fd-muted-foreground">
            Pause individual providers instantly with <code>503 Maintenance</code> without
            redeploying the backend.
          </p>
        </div>

        <button
          type="button"
          disabled={busySlug === "all"}
          onClick={() => void toggle("all", globalPaused)}
          className={`inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-xs font-semibold transition-colors ${
            globalPaused
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
              : "border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20"
          }`}
        >
          <Server className="h-3.5 w-3.5" />
          {globalPaused ? "Resume All Public APIs" : "Emergency Pause All APIs"}
        </button>
      </div>

      {SERVICE_CATALOG_GROUPS.map((grp) => (
        <div key={grp.group} className="rounded-2xl border border-fd-border bg-fd-card p-6">
          <h2 className="text-sm font-semibold text-fd-foreground">{grp.group}</h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {grp.items.map((svc) => {
              const isOff = globalPaused || disabledSet.has(svc.slug);
              return (
                <div
                  key={svc.slug}
                  className="flex items-center justify-between rounded-xl border border-fd-border bg-fd-background/60 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          isOff ? "bg-red-500" : "bg-emerald-400"
                        }`}
                      />
                      <span className="truncate text-xs font-semibold text-fd-foreground">
                        {svc.label}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-fd-muted-foreground">
                      /api/v1/{svc.slug}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busySlug === svc.slug || globalPaused}
                    onClick={() => void toggle(svc.slug, disabledSet.has(svc.slug))}
                    className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                      isOff
                        ? "border-red-500/30 bg-red-500/10 text-red-400 hover:bg-red-500/20"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                    }`}
                  >
                    {isOff ? "Disabled" : "Active"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ============================================================================
// 5. AUDIT LOG TAB
// ============================================================================
export function AuditLogTab({ events }: { events: AuditEventRow[] }) {
  const [query, setQuery] = useState("");
  const filtered = events.filter((e) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      e.event_type.toLowerCase().includes(q) ||
      (e.username ?? "").toLowerCase().includes(q) ||
      JSON.stringify(e.metadata ?? {}).toLowerCase().includes(q)
    );
  });

  function exportCsv() {
    const rows = [
      ["id", "event_type", "actor", "created_at", "metadata"],
      ...filtered.map((e) => [
        String(e.id),
        e.event_type,
        e.username ?? "system",
        e.created_at,
        JSON.stringify(e.metadata ?? {}),
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lightweight-api-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-fd-foreground">
            Audit Log
          </h1>
          <p className="mt-1 text-sm text-fd-muted-foreground">
            Immutable security, authentication, and administration trail from{" "}
            <code>ops.admin_audit_events</code>.
          </p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-fd-primary px-4 text-xs font-semibold text-fd-primary-foreground"
        >
          <Download className="h-3.5 w-3.5" /> Export CSV
        </button>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fd-muted-foreground" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by event type, actor, or metadata…"
          className="h-10 w-full rounded-xl border border-fd-border bg-fd-card pl-10 pr-4 text-sm text-fd-foreground outline-none focus:border-fd-primary"
        />
      </div>

      <div className="overflow-x-auto rounded-2xl border border-fd-border bg-fd-card">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-fd-border bg-fd-secondary/50 font-mono text-[11px] uppercase tracking-wider text-fd-muted-foreground">
              <th className="px-5 py-3.5">Event</th>
              <th className="px-4 py-3.5">Actor</th>
              <th className="px-4 py-3.5">Metadata</th>
              <th className="px-5 py-3.5 text-right">Timestamp</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-fd-border">
            {filtered.map((ev) => (
              <tr key={ev.id} className="hover:bg-fd-accent/30">
                <td className="px-5 py-3.5 font-mono font-semibold text-fd-foreground">
                  {ev.event_type}
                </td>
                <td className="px-4 py-3.5 text-fd-foreground">{ev.username ?? "System"}</td>
                <td className="max-w-xs truncate px-4 py-3.5 font-mono text-[11px] text-fd-muted-foreground">
                  {Object.keys(ev.metadata ?? {}).length > 0 ? JSON.stringify(ev.metadata) : "—"}
                </td>
                <td className="px-5 py-3.5 text-right font-mono text-[11px] text-fd-muted-foreground">
                  {new Date(ev.created_at).toLocaleString()}
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={4} className="px-5 py-8 text-center text-sm text-fd-muted-foreground">
                  No audit events found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================================
// 6. SECURITY TAB (Admin Sessions + Password Change)
// ============================================================================
export function SecurityTab({
  sessions,
  adminFetch,
  onReload,
  onError,
  onNotice,
}: {
  sessions: AdminSessionRow[];
  adminFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onReload: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function revokeSession(id: string) {
    if (!window.confirm("Revoke this administrator session?")) return;
    const res = await adminFetch(`sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) {
      onError("Failed to revoke session.");
      return;
    }
    onNotice("Session revoked.");
    await onReload();
  }

  async function handlePassword(e: FormEvent) {
    e.preventDefault();
    if (newPassword.length < 12) {
      onError("New password must be at least 12 characters.");
      return;
    }
    setBusy(true);
    try {
      const res = await adminFetch("password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        onError(b?.error ?? "Password update failed.");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      onNotice("Administrator password updated and other control-plane sessions revoked.");
      await onReload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-fd-foreground">
          Security
        </h1>
        <p className="mt-1 text-sm text-fd-muted-foreground">
          Active administrator sessions and control-plane credential rotation.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-fd-border bg-fd-card p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-fd-foreground">
            <Shield className="h-4 w-4 text-fd-primary" /> Active Control-Plane Sessions
          </div>
          <div className="mt-4 space-y-2.5">
            {sessions.length === 0 ? (
              <p className="text-xs text-fd-muted-foreground">
                Authenticated via unified portal session (<code>lapi_user_session</code>).
              </p>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-fd-border bg-fd-background/60 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-fd-foreground">
                      {s.current ? "Current session" : "Other session"}
                    </div>
                    <div className="truncate font-mono text-[11px] text-fd-muted-foreground">
                      {s.user_agent ?? "Unknown client"} · expires{" "}
                      {new Date(s.expires_at).toLocaleDateString()}
                    </div>
                  </div>
                  {!s.current && (
                    <button
                      type="button"
                      onClick={() => void revokeSession(s.id)}
                      className="rounded-lg border border-red-500/30 px-2.5 py-1 text-[11px] text-red-400 hover:bg-red-500/15"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <form
          onSubmit={handlePassword}
          className="space-y-4 rounded-2xl border border-fd-border bg-fd-card p-6"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-fd-foreground">
            <Lock className="h-4 w-4 text-fd-primary" /> Rotate Control-Plane Password
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-fd-muted-foreground">
              Current Password
            </label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="h-10 w-full rounded-xl border border-fd-border bg-fd-background px-3.5 text-sm text-fd-foreground outline-none focus:border-fd-primary"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-fd-muted-foreground">
              New Password (min 12 chars)
            </label>
            <input
              type="password"
              required
              minLength={12}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="h-10 w-full rounded-xl border border-fd-border bg-fd-background px-3.5 text-sm text-fd-foreground outline-none focus:border-fd-primary"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-fd-primary px-5 text-xs font-semibold text-fd-primary-foreground disabled:opacity-50"
          >
            {busy ? "Updating…" : "Update Password"}
          </button>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// 7. SETTINGS TAB (Global API Key Requirement + Resources Manager)
// ============================================================================
export function SettingsTab({
  apiKeyRequired,
  resources,
  adminFetch,
  onReload,
  onError,
  onNotice,
}: {
  apiKeyRequired: boolean;
  resources: ResourceRow[];
  adminFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onReload: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}) {
  const [toggling, setToggling] = useState(false);
  const [resName, setResName] = useState("");
  const [savingRes, setSavingRes] = useState(false);

  async function toggleKeyReq() {
    setToggling(true);
    try {
      const res = await adminFetch("settings/security", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ api_key_required: !apiKeyRequired }),
      });
      if (!res.ok) {
        onError("Failed to update API key policy.");
        return;
      }
      onNotice(
        !apiKeyRequired
          ? "Bearer API key authentication is now REQUIRED on all public endpoints."
          : "Public endpoints now allow unauthenticated requests."
      );
      await onReload();
    } finally {
      setToggling(false);
    }
  }

  async function addResource(e: FormEvent) {
    e.preventDefault();
    if (!resName.trim()) return;
    setSavingRes(true);
    try {
      const res = await adminFetch("resources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: resName.trim(), data: {} }),
      });
      if (!res.ok) {
        onError("Could not create resource.");
        return;
      }
      setResName("");
      onNotice("Resource created.");
      await onReload();
    } finally {
      setSavingRes(false);
    }
  }

  async function removeResource(id: string) {
    if (!window.confirm("Delete this resource?")) return;
    const res = await adminFetch(`resources/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) {
      onError("Could not delete resource.");
      return;
    }
    await onReload();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-fd-foreground">
          Settings
        </h1>
        <p className="mt-1 text-sm text-fd-muted-foreground">
          Global authentication policy, internal API resources, and developer portal shortcuts.
        </p>
      </div>

      {/* Global Bearer Auth Policy */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-fd-border bg-fd-card p-6">
        <div className="flex items-start gap-3">
          <Sliders className="mt-0.5 h-5 w-5 text-fd-primary" />
          <div>
            <div className="text-sm font-semibold text-fd-foreground">
              Require Bearer API Key on Public Endpoints
            </div>
            <p className="mt-0.5 text-xs text-fd-muted-foreground">
              Stored in <code>ops.system_settings (api_key_required)</code> with 30s in-memory
              cache.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={toggling}
          onClick={() => void toggleKeyReq()}
          className={`inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-xs font-semibold transition-colors ${
            apiKeyRequired
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
              : "border-amber-500/40 bg-amber-500/15 text-amber-300"
          }`}
        >
          <Activity className="h-3.5 w-3.5" />
          {apiKeyRequired ? "Required (Strict)" : "Optional (Open Mode)"}
        </button>
      </div>

      {/* Quick Links */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: "Documentation", href: "/docs", desc: "Public Fumadocs reference" },
          { label: "Interactive Playground", href: "/docs/playground", desc: "Live API studio" },
          { label: "Public Pricing Page", href: "/pricing", desc: "Free / Pro / Team tiers" },
        ].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="flex items-center justify-between rounded-2xl border border-fd-border bg-fd-card p-5 transition-colors hover:border-fd-primary/50"
          >
            <div>
              <div className="text-sm font-semibold text-fd-foreground">{item.label}</div>
              <div className="text-xs text-fd-muted-foreground">{item.desc}</div>
            </div>
            <ExternalLink className="h-4 w-4 text-fd-muted-foreground" />
          </Link>
        ))}
      </div>

      {/* Internal Resources */}
      <div className="rounded-2xl border border-fd-border bg-fd-card p-6">
        <div className="text-sm font-semibold text-fd-foreground">
          Managed System Resources ({resources.length})
        </div>
        <form onSubmit={addResource} className="mt-3 flex gap-2">
          <input
            type="text"
            value={resName}
            onChange={(e) => setResName(e.target.value)}
            placeholder="New resource identifier…"
            className="h-10 flex-1 rounded-xl border border-fd-border bg-fd-background px-3.5 text-sm text-fd-foreground outline-none focus:border-fd-primary"
          />
          <button
            type="submit"
            disabled={savingRes || !resName.trim()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-fd-primary px-4 text-xs font-semibold text-fd-primary-foreground disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" /> Add
          </button>
        </form>
        {resources.length > 0 && (
          <div className="mt-4 divide-y divide-fd-border rounded-xl border border-fd-border">
            {resources.map((r) => (
              <div key={r.id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                <div>
                  <span className="font-semibold text-fd-foreground">{r.name}</span>{" "}
                  <code className="ml-2 font-mono text-[11px] text-fd-muted-foreground">
                    {r.id}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => void removeResource(r.id)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-red-400 hover:bg-red-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
