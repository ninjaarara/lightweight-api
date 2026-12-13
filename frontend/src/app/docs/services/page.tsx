import type { Metadata } from "next";
import { DocsPage, DocsBody, DocsTitle, DocsDescription } from "fumadocs-ui/page";
import { ServiceCatalog } from "../../../components/service-catalog";

export const metadata: Metadata = {
  title: "API Services",
  description: "Browse all Drama, Comic, Novel, and Downloader services available on Lightweight API.",
};

export default function ServicesPage() {
  return (
    <DocsPage>
      <DocsTitle>Unified Content Catalog</DocsTitle>
      <DocsDescription>
        Filter across 9 Drama services, 5 Indonesian Comic &amp; Manga catalogs, Web Novels, and the 19-platform Universal Downloader.
      </DocsDescription>
      <DocsBody>
        <ServiceCatalog compact />
      </DocsBody>
    </DocsPage>
  );
}
