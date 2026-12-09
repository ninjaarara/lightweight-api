"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function AdminLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ username, password }),
      });
      if (!response.ok) {
        setError(response.status === 429 ? "Too many login attempts. Try again later." : "Invalid username or password.");
        return;
      }
      router.replace("/admin/");
      router.refresh();
    } catch {
      setError("Authentication service is unavailable. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="admin-login-page">
      <section className="admin-login-card">
        <Link className="brand" href="/"><span className="brand-mark">L</span><span>Lightweight API<small>ADMINISTRATION</small></span></Link>
        <div className="eyebrow">SECURE ACCESS</div>
        <h1>Welcome back.</h1>
        <p>Sign in to manage your API platform.</p>
        {error && <div className="admin-alert" role="alert">{error}</div>}
        <form onSubmit={submit}>
          <label htmlFor="username">Username</label>
          <input id="username" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required maxLength={80} />
          <label htmlFor="password">Password</label>
          <input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
          <button className="button button-primary" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in securely"}</button>
        </form>
        <Link className="admin-back-link" href="/">← Back to platform</Link>
      </section>
    </main>
  );
}
