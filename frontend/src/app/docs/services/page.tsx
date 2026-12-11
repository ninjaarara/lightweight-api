import type { Metadata } from "next";
import { DocsSidebar } from "../../../components/docs-sidebar";

export const metadata: Metadata = {
  title: "API services",
  description: "Browse the API services currently available on Lightweight API.",
};

export default function ServicesPage() {
  return (
    <main className="docs-page">
      <div className="container docs-shell">
        <DocsSidebar />
        <article className="docs-content">
          <div className="eyebrow">API SERVICES / CATALOG</div>
          <h1>Explore our services.</h1>
          <p className="docs-lead">Each service groups related API endpoints around a specific capability. This catalog lists only services that are currently implemented.</p>
          <div className="docs-service-feature docs-service-feature-large">
            <span className="docs-service-mark">M</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>Melolo API</strong><span>Search and discover the Melolo catalog, explore trending recommendations, retrieve series and book metadata, and relay MP4 video streams.</span><span className="docs-service-tags"><i>Search</i><i>Recommend</i><i>Catalog</i><i>MP4 Stream</i></span><a href="/docs/services/melolo/">Read Melolo API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
          <div className="docs-service-feature docs-service-feature-large" style={{ marginTop: "16px" }}>
            <span className="docs-service-mark">D</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>MyDrama API</strong><span>Discover MyDrama series and genres, fetch localized Indonesian/English metadata, and inspect HLS (.m3u8) episode streams with multi-language (.vtt) subtitles.</span><span className="docs-service-tags"><i>Populer</i><i>Eksklusif</i><i>HLS</i><i>VTT Subtitles</i></span><a href="/docs/services/mydrama/">Read MyDrama API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
          <div className="docs-service-feature docs-service-feature-large" style={{ marginTop: "16px" }}>
            <span className="docs-service-mark">P</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>PineDrama API</strong><span>Browse Most Popular and New Release short dramas from Pine Dramas, search 440+ titles with posters, and stream public MP4 preview episodes.</span><span className="docs-service-tags"><i>Populer</i><i>Latest</i><i>440+ Catalog</i><i>MP4 Stream</i></span><a href="/docs/services/pinedrama/">Read PineDrama API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
          <div className="docs-service-feature docs-service-feature-large" style={{ marginTop: "16px" }}>
            <span className="docs-service-mark">B</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>DramaBox API</strong><span>Browse featured dramas, Dub Indo, 39 localized genres and 1,900+ titles from dramaboxapp.com with direct 720p MP4 streams.</span><span className="docs-service-tags"><i>Home</i><i>Dub Indo</i><i>39 Genres</i><i>720p MP4</i></span><a href="/docs/services/dramabox/">Read DramaBox API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
          <div className="docs-service-feature docs-service-feature-large" style={{ marginTop: "16px" }}>
            <span className="docs-service-mark">R</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>ReelShort API</strong><span>Explore ReelShort banners, curated shelves, 90+ localized genres, search and MultiBit HLS (.m3u8) episode streams.</span><span className="docs-service-tags"><i>Shelves</i><i>90 Genres</i><i>Search</i><i>HLS</i></span><a href="/docs/services/reelshort/">Read ReelShort API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
          <div className="docs-service-feature docs-service-feature-large" style={{ marginTop: "16px" }}>
            <span className="docs-service-mark">S</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>ShortMax API</strong><span>Discover 100+ trending dramas, 56 genres and paginated catalogs from shorttv.live with 480p/720p/1080p HLS streams.</span><span className="docs-service-tags"><i>Trending</i><i>56 Genres</i><i>1080p HLS</i></span><a href="/docs/services/shortmax/">Read ShortMax API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
          <div className="docs-service-feature docs-service-feature-large" style={{ marginTop: "16px" }}>
            <span className="docs-service-mark">G</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>GoodShort API</strong><span>Browse 1,700+ dramas, curated sections, fast search and public HLS (.m3u8) streams from goodshort.com.</span><span className="docs-service-tags"><i>1,700+ Catalog</i><i>Search</i><i>HLS</i></span><a href="/docs/services/goodshort/">Read GoodShort API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
          <div className="docs-service-feature docs-service-feature-large" style={{ marginTop: "16px" }}>
            <span className="docs-service-mark">N</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>NetShort API</strong><span>Discover trending vertical microdramas, 33 plot genres, catalog, search and episode 1 MP4 streams from netshort.com.</span><span className="docs-service-tags"><i>Microdramas</i><i>33 Genres</i><i>MP4</i></span><a href="/docs/services/netshort/">Read NetShort API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
          <div className="docs-service-feature docs-service-feature-large" style={{ marginTop: "16px" }}>
            <span className="docs-service-mark">F</span>
            <span className="docs-service-copy"><small>CONTENT · API V1</small><strong>FlickReels API</strong><span>Browse trending dramas, genre catalogs, search, episode lists and direct HLS (.m3u8) streams from flickreels.net.</span><span className="docs-service-tags"><i>Trending</i><i>Genres</i><i>HLS</i></span><a href="/docs/services/flickreels/">Read FlickReels API documentation →</a></span>
            <span className="service-status"><i />Integrated</span>
          </div>
        </article>
      </div>
    </main>
  );
}
