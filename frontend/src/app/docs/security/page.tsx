import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Security model",
  description: "Authentication, CSRF, network isolation and production security requirements.",
};

const controls = [
  { title: "Private listener", detail: "The Admin API is bound to 127.0.0.1:8082 and is not registered on the public Rust listener or proxied through public Nginx routes." },
  { title: "Server-side credentials", detail: "ADMIN_API_TOKEN is read only by the Next.js server-side BFF. It must never appear in browser JavaScript, NEXT_PUBLIC variables, URLs or client storage." },
  { title: "Session validation", detail: "Administrator sessions are opaque, stored as hashes in PostgreSQL, expire after a bounded lifetime and can be revoked." },
  { title: "CSRF and Origin checks", detail: "The BFF validates same-origin requests and the CSRF cookie/header pair. The private backend independently checks the active session and CSRF state on mutations." },
  { title: "Transactional audit", detail: "Resource changes and their audit events are written in one PostgreSQL transaction so a failed audit write does not leave an unrecorded mutation." },
];

export default function SecurityPage() {
  return (
    <main className="container docs-layout">
      <aside className="docs-sidebar" aria-label="Documentation navigation">
        <small>GET STARTED</small><a href="/docs/">Introduction</a><a href="/docs/getting-started/">Quickstart</a>
        <small>DEVELOPERS</small><a href="/docs/api-reference/">API reference</a>
        <small>OPERATIONS</small><a href="/docs/architecture/">Architecture</a><a className="active" href="/docs/security/">Security model</a>
      </aside>
      <article className="docs-content">
        <div className="eyebrow">OPERATIONS / SECURITY</div>
        <h1>Security is enforced in layers.</h1>
        <p className="docs-lead">The platform separates public API access from administrator operations and applies session, secret and network controls at more than one boundary.</p>
        <div className="security-control-list">
          {controls.map((control, index) => <section className="security-control" key={control.title}><span>{String(index + 1).padStart(2, "0")}</span><div><h3>{control.title}</h3><p>{control.detail}</p></div></section>)}
        </div>
        <h2>Production requirements</h2>
        <ul>
          <li>Deploy behind HTTPS and keep <code>COOKIE_SECURE=true</code>.</li>
          <li>Keep the public Rust listener, private Admin listener, Next.js runtime, PostgreSQL, Prometheus and exporters on loopback or a controlled private network.</li>
          <li>Expose only the required Nginx ports. Do not expose <code>8080</code>, <code>8082</code>, database ports or <code>/metrics</code> directly to the internet.</li>
          <li>Use provider/edge DDoS protection for volumetric attacks; host firewall and Nginx rate limits are not a substitute.</li>
          <li>Configure encrypted backups and complete a staging restore drill before production use.</li>
        </ul>
        <div className="callout"><strong>Current scope:</strong> the administrator identity model is single-admin. Full multi-user RBAC, tenant isolation, distributed account lockout and centrally shared rate limits are not implemented yet.</div>
        <p>See the <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/api/authentication.md">authentication reference ↗</a>, <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/operations/security-hardening.md">security hardening runbook ↗</a> and <a href="https://github.com/ninjaarara/lightweight-api/blob/main/docs/operations/production-readiness.md">production readiness checklist ↗</a>.</p>
      </article>
    </main>
  );
}
