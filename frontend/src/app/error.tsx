"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="system-state-page">
      <section className="system-state-card">
        <span className="system-state-code">APPLICATION ERROR</span>
        <h1>Something did not load correctly.</h1>
        <p>The request could not be completed. Retry the page, or return to the documentation while the issue is investigated.</p>
        <div className="system-state-actions">
          <button className="button button-primary" type="button" onClick={reset}>Try again <span>↻</span></button>
          <a className="button button-quiet" href="/docs/">Open documentation</a>
        </div>
      </section>
    </main>
  );
}
