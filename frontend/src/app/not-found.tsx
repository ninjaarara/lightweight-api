export default function NotFound() {
  return (
    <main className="system-state-page">
      <section className="system-state-card">
        <span className="system-state-code">404 / NOT FOUND</span>
        <h1>This route does not exist.</h1>
        <p>The page may have moved, or the address may be incorrect. Use one of the links below to continue.</p>
        <div className="system-state-actions">
          <a className="button button-primary" href="/">Back to home <span>→</span></a>
          <a className="button button-quiet" href="/docs/">Open documentation</a>
        </div>
      </section>
    </main>
  );
}
