"use client";

/**
 * Standalone auth panel used by /login and /register pages.
 * mode="login"    → identifier + password + Turnstile
 * mode="register" → email + username + password + Turnstile
 * On success the panel routes to /dashboard.
 */

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import TurnstileWidget, { type TurnstileHandle } from "./turnstile-widget";

const TURNSTILE_SITE_KEY =
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "0x4AAAAAAGvlDx_hLYpzLTms";

export interface AuthPanelProps {
  mode: "login" | "register";
}

export default function AuthPanel({ mode }: AuthPanelProps) {
  const router = useRouter();
  const isLogin = mode === "login";

  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const tsRef = useRef<TurnstileHandle | null>(null);
  const [tsToken, setTsToken] = useState("");
  // OTP flow (register only)
  const [step, setStep] = useState<"form" | "code">("form");
  const [otp, setOtp] = useState("");
  const [otpEmail, setOtpEmail] = useState("");
  const [otpPassword, setOtpPassword] = useState("");
  const [resendIn, setResendIn] = useState(0);
  // Forgot-password flow (login page only)
  const [loginView, setLoginView] = useState<"login" | "forgot-email" | "forgot-code">("login");
  const [fpEmail, setFpEmail] = useState("");
  const [fpCode, setFpCode] = useState("");
  const [fpNewPassword, setFpNewPassword] = useState("");

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function handleForgotEmail(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: fpEmail.trim(), turnstile_token: tsToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Could not send reset code.");
        return;
      }
      setResendIn(60);
      setLoginView("forgot-code");
      setNotice("If the account exists, a reset code is on its way.");
    } catch {
      setError("Unable to reach authentication server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: fpEmail.trim(),
          code: fpCode.trim(),
          new_password: fpNewPassword,
          turnstile_token: tsToken,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Password reset failed.");
        return;
      }
      setLoginView("login");
      setNotice("Password updated — you can sign in now.");
      setFpCode("");
      setFpNewPassword("");
    } catch {
      setError("Unable to reach authentication server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerify(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/auth/verify-email", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: otpEmail, code: otp.trim(), password: otpPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Invalid code.");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Unable to reach authentication server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    setError("");
    try {
      const res = await fetch("/api/v1/auth/resend-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: otpEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Could not resend code.");
        return;
      }
      setResendIn(60);
      setNotice("A new code is on its way — check your inbox.");
    } catch {
      setError("Unable to reach authentication server.");
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setSubmitting(true);
    try {
      if (isLogin) {
        const res = await fetch("/api/v1/auth/login", {
          method: "POST",
          credentials: "include",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            identifier: identifier.trim(),
            password,
            turnstile_token: tsToken,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data?.error ?? "Invalid credentials.");
          return;
        }
        router.push("/dashboard");
        router.refresh();
      } else {
        const res = await fetch("/api/v1/auth/register", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: email.trim(),
            username: username.trim(),
            password,
            turnstile_token: tsToken,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data?.error ?? "Registration failed.");
          return;
        }
        setOtpEmail(email.trim());
        setOtpPassword(password);
        setResendIn(60);
        setStep("code");
        setNotice("We sent a 6-digit code to your email — enter it below.");
      }
    } catch {
      setError("Unable to reach authentication server.");
    } finally {
      tsRef.current?.reset();
      setSubmitting(false);
    }
  }

  const inputCls =
    "h-11 w-full rounded-xl border border-fd-border bg-fd-background px-4 text-sm text-fd-foreground outline-none transition-colors focus:border-fd-primary";

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-fd-border bg-fd-card p-5 shadow-sm sm:p-6">
      <div>
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-fd-foreground sm:text-[34px] sm:leading-[1.1]">
          {isLogin ? "Welcome back" : "Create your account"}
        </h1>
        <p className="mt-2.5 text-[15px] leading-relaxed text-fd-muted-foreground">
          {isLogin
            ? "Sign in to manage your API key and monitor live request usage."
            : "Get instant access with 1 personal API key and 60 requests/min on Free."}
        </p>

        {error && (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400">
            {notice}
          </div>
        )}

        {isLogin && loginView === "forgot-email" ? (
          <form onSubmit={handleForgotEmail} className="mt-5 space-y-4">
            <div>
              <label className="mb-2 block text-sm font-medium text-fd-foreground">
                Account email
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                value={fpEmail}
                onChange={(e) => setFpEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-11 w-full rounded-xl border border-fd-border bg-fd-background px-4 text-sm text-fd-foreground outline-none transition-colors focus:border-fd-primary"
              />
            </div>
            <TurnstileWidget ref={tsRef} siteKey={TURNSTILE_SITE_KEY} onToken={setTsToken} />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-fd-primary px-5 text-sm font-semibold text-fd-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {submitting ? "Sending…" : "Send reset code"}
            </button>
            <button
              type="button"
              onClick={() => { setLoginView("login"); setError(""); setNotice(""); }}
              className="inline-flex h-10 w-full items-center justify-center text-sm font-medium text-fd-muted-foreground hover:text-fd-foreground"
            >
              ← Back to sign in
            </button>
          </form>
        ) : isLogin && loginView === "forgot-code" ? (
          <form onSubmit={handleResetPassword} className="mt-5 space-y-4">
            <div>
              <label className="mb-2 block text-sm font-medium text-fd-foreground">
                Reset code
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                required
                autoComplete="one-time-code"
                value={fpCode}
                onChange={(e) => setFpCode(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="••••••"
                className="h-14 w-full rounded-xl border border-fd-border bg-fd-background text-center text-2xl font-mono tracking-[0.4em] text-fd-foreground outline-none transition-colors focus:border-fd-primary"
              />
            </div>
            <div>
              <label className="mb-2 block text-sm font-medium text-fd-foreground">
                New password (min. 12 characters)
              </label>
              <input
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
                value={fpNewPassword}
                onChange={(e) => setFpNewPassword(e.target.value)}
                placeholder="••••••••••••"
                className="h-11 w-full rounded-xl border border-fd-border bg-fd-background px-4 text-sm text-fd-foreground outline-none transition-colors focus:border-fd-primary"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-fd-primary px-5 text-sm font-semibold text-fd-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {submitting ? "Updating…" : "Update password"}
            </button>
            <button
              type="button"
              onClick={() => { setLoginView("login"); setError(""); setNotice(""); }}
              className="inline-flex h-10 w-full items-center justify-center text-sm font-medium text-fd-muted-foreground hover:text-fd-foreground"
            >
              ← Back to sign in
            </button>
          </form>
        ) : isLogin || step === "form" ? (
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {isLogin ? (
            <>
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
                  className={inputCls}
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="mb-2 block text-sm font-medium text-fd-foreground">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="dev@company.com"
                  className={inputCls}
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
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="yourname"
                  className={inputCls}
                />
              </div>
            </>
          )}

          <div>
            <label className="mb-2 block text-sm font-medium text-fd-foreground">
              Password
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={isLogin ? undefined : 8}
                autoComplete={isLogin ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isLogin ? "••••••••••••" : "Minimum 8 characters"}
                className={
                  isLogin
                    ? "h-12 w-full rounded-xl border border-fd-border bg-fd-background pl-4 pr-11 text-[15px] text-fd-foreground outline-none transition-colors focus:border-fd-primary"
                    : "h-12 w-full rounded-xl border border-fd-border bg-fd-background pl-4 pr-11 text-[15px] text-fd-foreground outline-none transition-colors focus:border-fd-primary"
                }
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-fd-muted-foreground transition-colors hover:text-fd-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {isLogin && (
            <div className="text-right">
              <button
                type="button"
                onClick={() => { setLoginView("forgot-email"); setError(""); setNotice(""); }}
                className="text-sm font-medium text-fd-primary hover:underline"
              >
                Forgot password?
              </button>
            </div>
          )}

          <TurnstileWidget ref={tsRef} siteKey={TURNSTILE_SITE_KEY} onToken={setTsToken} />

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 inline-flex h-11 w-full items-center justify-center rounded-xl bg-fd-primary px-5 text-sm font-semibold text-fd-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {submitting
              ? isLogin
                ? "Signing in…"
                : "Creating account…"
              : isLogin
                ? "Sign in to Dashboard"
                : "Create Free Account"}
          </button>
        </form>
        ) : (
          <form onSubmit={handleVerify} className="mt-5 space-y-4">
            <div>
              <label className="mb-2 block text-sm font-medium text-fd-foreground">
                Verification code
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                required
                autoComplete="one-time-code"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="••••••"
                className="h-14 w-full rounded-xl border border-fd-border bg-fd-background text-center text-2xl font-mono tracking-[0.4em] text-fd-foreground outline-none transition-colors focus:border-fd-primary"
              />
              <p className="mt-2 text-xs text-fd-muted-foreground">
                Sent to {otpEmail}. Expires in 10 minutes.
              </p>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-fd-primary px-5 text-sm font-semibold text-fd-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {submitting ? "Verifying…" : "Verify & Sign in"}
            </button>
            <button
              type="button"
              onClick={handleResend}
              disabled={resendIn > 0}
              className="inline-flex h-10 w-full items-center justify-center rounded-xl border border-fd-border px-5 text-sm font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground disabled:opacity-50"
            >
              {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
            </button>
          </form>
        )}

        <div className="mt-4 text-center text-sm text-fd-muted-foreground">
          {isLogin ? (
            <>
              No account yet?{" "}
              <a href="/register" className="font-medium text-fd-primary hover:underline">
                Create one
              </a>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <a href="/login" className="font-medium text-fd-primary hover:underline">
                Sign in
              </a>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
