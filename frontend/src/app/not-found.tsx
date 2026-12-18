import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-[70vh] w-full items-center justify-center px-6 py-20">
      <section className="w-full max-w-lg rounded-2xl border border-fd-border bg-fd-card p-8 text-center shadow-xs sm:p-10">
        <span className="inline-flex items-center rounded-full border border-fd-primary/30 bg-fd-primary/10 px-3 py-1 font-mono text-[11px] font-semibold tracking-wider text-fd-primary">
          404 · NOT FOUND
        </span>
        <h1 className="mt-5 font-serif text-3xl font-semibold tracking-tight text-fd-foreground sm:text-4xl">
          This route does not exist.
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-fd-muted-foreground">
          The page may have moved, or the address may be incorrect. Use one of the links below to
          continue.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/"
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-fd-primary px-5 text-xs font-semibold text-fd-primary-foreground transition-opacity hover:opacity-90"
          >
            Back to home <span aria-hidden="true">→</span>
          </Link>
          <Link
            href="/docs"
            className="inline-flex h-10 items-center rounded-xl border border-fd-border bg-fd-background px-5 text-xs font-semibold text-fd-foreground transition-colors hover:bg-fd-accent"
          >
            Open documentation
          </Link>
        </div>
      </section>
    </main>
  );
}
