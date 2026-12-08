export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <span>© {new Date().getFullYear()} Lightweight API. One platform, multiple services.</span>
        <nav className="footer-links" aria-label="Footer navigation">
          <a href="/docs/">Documentation</a>
          <a href="/docs/services/">Services</a>
          <a href="/docs/api-reference/">API reference</a>
          <a href="/admin/">Admin console</a>
          <a href="https://github.com/ninjaarara/lightweight-api" target="_blank" rel="noreferrer">GitHub ↗</a>
        </nav>
      </div>
    </footer>
  );
}
