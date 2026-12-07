export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <span>© {new Date().getFullYear()} Lightweight API. Built for clarity and control.</span>
        <div className="footer-links">
          <a href="/docs/">Documentation</a>
          <a href="/docs/api-reference/">API reference</a>
          <a href="https://github.com/ninjaarara/lightweight-api" target="_blank" rel="noreferrer">GitHub ↗</a>
        </div>
      </div>
    </footer>
  );
}
