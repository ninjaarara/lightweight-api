import type { PageTree } from "fumadocs-core/server";
import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

export const baseOptions: BaseLayoutProps = {
  nav: {
    title: "Lightweight API",
    url: "/",
  },
  links: [
    { text: "Documentation", url: "/docs" },
    { text: "API Reference", url: "/docs/api-reference" },
    { text: "Playground", url: "/docs/playground" },
    { text: "Pricing", url: "/pricing" },
    { text: "Dashboard", url: "/dashboard" },
  ],
};

export const docsTree: PageTree.Root = {
  name: "Lightweight API",
  children: [
    { type: "separator", name: "Documentation" },
    { type: "page", name: "Overview", url: "/docs" },
    { type: "page", name: "Getting Started", url: "/docs/getting-started" },

    { type: "separator", name: "API Services" },
    {
      type: "folder",
      name: "Drama (9)",
      defaultOpen: false,
      children: [
        { type: "page", name: "DramaBox API", url: "/docs/services/dramabox" },
        { type: "page", name: "Melolo API", url: "/docs/services/melolo" },
        { type: "page", name: "ReelShort API", url: "/docs/services/reelshort" },
        { type: "page", name: "ShortMax API", url: "/docs/services/shortmax" },
        { type: "page", name: "GoodShort API", url: "/docs/services/goodshort" },
        { type: "page", name: "NetShort API", url: "/docs/services/netshort" },
        { type: "page", name: "FlickReels API", url: "/docs/services/flickreels" },
        { type: "page", name: "MyDrama API", url: "/docs/services/mydrama" },
        { type: "page", name: "PineDrama API", url: "/docs/services/pinedrama" },
      ],
    },
    {
      type: "folder",
      name: "Komik (5)",
      defaultOpen: false,
      children: [
        { type: "page", name: "Streaming API", url: "/docs/services/streaming" },
        { type: "page", name: "Komiku API", url: "/docs/services/komiku" },
        { type: "page", name: "KomikIndo API", url: "/docs/services/komikindo" },
        { type: "page", name: "Komikcast API", url: "/docs/services/komikcast" },
        { type: "page", name: "Mangaku API", url: "/docs/services/mangaku" },
        { type: "page", name: "MangaToon API", url: "/docs/services/mangatoon" },
      ],
    },
    {
      type: "folder",
      name: "Downloader (19)",
      defaultOpen: false,
      children: [
        { type: "page", name: "Overview & Auto-detect", url: "/docs/services/downloader" },
        { type: "page", name: "TikTok", url: "/docs/services/downloader/tiktok" },
        { type: "page", name: "YouTube", url: "/docs/services/downloader/youtube" },
        { type: "page", name: "Spotify", url: "/docs/services/downloader/spotify" },
        { type: "page", name: "Twitter / X", url: "/docs/services/downloader/twitter" },
        { type: "page", name: "Instagram", url: "/docs/services/downloader/instagram" },
        { type: "page", name: "Facebook", url: "/docs/services/downloader/facebook" },
        { type: "page", name: "Pinterest", url: "/docs/services/downloader/pinterest" },
        { type: "page", name: "Threads", url: "/docs/services/downloader/threads" },
        { type: "page", name: "Bluesky", url: "/docs/services/downloader/bluesky" },
        { type: "page", name: "Douyin", url: "/docs/services/downloader/douyin" },
        { type: "page", name: "Kuaishou", url: "/docs/services/downloader/kuaishou" },
        { type: "page", name: "CapCut", url: "/docs/services/downloader/capcut" },
        { type: "page", name: "Dailymotion", url: "/docs/services/downloader/dailymotion" },
        { type: "page", name: "LinkedIn", url: "/docs/services/downloader/linkedin" },
        { type: "page", name: "Reddit", url: "/docs/services/downloader/reddit" },
        { type: "page", name: "Snapchat", url: "/docs/services/downloader/snapchat" },
        { type: "page", name: "SoundCloud", url: "/docs/services/downloader/soundcloud" },
        { type: "page", name: "Terabox", url: "/docs/services/downloader/terabox" },
        { type: "page", name: "Tumblr", url: "/docs/services/downloader/tumblr" },
      ],
    },

    { type: "separator", name: "Reference" },
    { type: "page", name: "API Reference", url: "/docs/api-reference" },
    { type: "page", name: "API Playground", url: "/docs/playground" },
    { type: "page", name: "Security & Auth", url: "/docs/security" },
    { type: "page", name: "Architecture", url: "/docs/architecture" },
  ],
};
