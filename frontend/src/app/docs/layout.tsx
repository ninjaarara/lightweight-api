import type { ReactNode } from "react";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { baseOptions, docsTree } from "../../lib/docs-tree";
import { BrandLogo } from "../../components/brand-logo";
import { SidebarScrollLock } from "../../components/sidebar-scroll-lock";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <DocsLayout
      tree={docsTree}
      {...baseOptions}
      links={[]}
      nav={{
        ...baseOptions.nav,
        title: <BrandLogo />,
      }}
      sidebar={{
        defaultOpenLevel: 0,
      }}
    >
      <SidebarScrollLock />
      {children}
    </DocsLayout>
  );
}
