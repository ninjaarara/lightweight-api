import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <span>© {new Date().getFullYear()} Lightweight API. One platform, multiple services.</span>
        <nav className="footer-links" aria-label="Footer navigation">
          <Link href="/docs">Documentation</Link>
          <Link href="/docs/services">Services</Link>
          <Link href="/docs/api-reference">API reference</Link>
          <Link href="/docs/playground">Playground</Link>
          <Link href="/dashboard/admin">Admin console</Link>
          <a href="https://github.com/ninjaarara/lightweight-api" target="_blank" rel="noreferrer">
            GitHub ↗
          </a>
        </nav>
      </div>
    </footer>
  );
}
