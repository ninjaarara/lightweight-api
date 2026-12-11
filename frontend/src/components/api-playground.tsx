"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";

export type ServiceGroup =
  | "Platform"
  | "Melolo"
  | "MyDrama"
  | "PineDrama"
  | "DramaBox"
  | "ReelShort"
  | "ShortMax"
  | "GoodShort"
  | "NetShort"
  | "FlickReels"
  | "Downloader";

export type EndpointFormat = "JSON" | "MP4" | "HLS" | "Novel";

export type EndpointId =
  | "identity"
  | "foryou" | "trending" | "latest" | "genres" | "search" | "catalog" | "series" | "stream" | "novelSearch" | "book" | "directory" | "bookChapters" | "bookChapter" | "appSeries"
  | "mydramaPopuler" | "mydramaEksklusif" | "mydramaRank" | "mydramaLatest" | "mydramaSearch" | "mydramaCatalog" | "mydramaGenres" | "mydramaSeries" | "mydramaStream"
  | "pinedramaPopuler" | "pinedramaLatest" | "pinedramaSearch" | "pinedramaCatalog" | "pinedramaSeries" | "pinedramaStream"
  | "dramaboxHome" | "dramaboxDubindo" | "dramaboxGenres" | "dramaboxCatalog" | "dramaboxSearch" | "dramaboxSeries" | "dramaboxStream"
  | "reelshortHome" | "reelshortGenres" | "reelshortSearch" | "reelshortSeries" | "reelshortStream"
  | "shortmaxHome" | "shortmaxGenres" | "shortmaxCatalog" | "shortmaxSearch" | "shortmaxSeries" | "shortmaxStream"
  | "goodshortHome" | "goodshortGenres" | "goodshortCatalog" | "goodshortSearch" | "goodshortSeries" | "goodshortStream"
  | "netshortHome" | "netshortGenres" | "netshortCatalog" | "netshortSearch" | "netshortSeries" | "netshortStream"
  | "flickreelsHome" | "flickreelsGenres" | "flickreelsCatalog" | "flickreelsSearch" | "flickreelsSeries" | "flickreelsStream"
  | "downloaderPlatforms" | "downloaderAuto" | "downloaderTiktok" | "downloaderYoutube" | "downloaderTwitter" | "downloaderInstagram" | "downloaderFacebook" | "downloaderPinterest" | "downloaderThreads" | "downloaderBluesky" | "downloaderDouyin" | "downloaderKuaishou" | "downloaderCapcut" | "downloaderDailymotion" | "downloaderLinkedin" | "downloaderReddit" | "downloaderSnapchat" | "downloaderSoundcloud" | "downloaderSpotify" | "downloaderTerabox" | "downloaderTumblr";

export type PlaygroundEndpoint = {
  id: EndpointId;
  service: ServiceGroup;
  label: string;
  method: "GET";
  path: string;
  auth: boolean;
  format: EndpointFormat;
  hint: string;
};

export const SERVICE_GROUPS: ServiceGroup[] = [
  "Platform",
  "Melolo",
  "MyDrama",
  "PineDrama",
  "DramaBox",
  "ReelShort",
  "ShortMax",
  "GoodShort",
  "NetShort",
  "FlickReels",
  "Downloader",
];

export const PLAYGROUND_ENDPOINTS: PlaygroundEndpoint[] = [
  { id: "identity", service: "Platform", label: "API identity", method: "GET", path: "/api/v1", auth: false, format: "JSON", hint: "Public endpoint. Returns service name, package version and API version." },

  { id: "foryou", service: "Melolo", label: "For You", method: "GET", path: "/api/v1/melolo/foryou", auth: true, format: "JSON", hint: "Retrieve recommended For You dramas with cover, rating, genres and series_endpoint." },
  { id: "trending", service: "Melolo", label: "Trending", method: "GET", path: "/api/v1/melolo/trending", auth: true, format: "JSON", hint: "Retrieve top-ranked trending dramas from Melolo's public ranking page." },
  { id: "latest", service: "Melolo", label: "Latest", method: "GET", path: "/api/v1/melolo/latest", auth: true, format: "JSON", hint: "Retrieve the newest Melolo dramas from the public catalog." },
  { id: "genres", service: "Melolo", label: "Genres", method: "GET", path: "/api/v1/melolo/genres", auth: true, format: "JSON", hint: "Retrieve all 22 Melolo drama & novel genres with localized names." },
  { id: "search", service: "Melolo", label: "Search (Drama)", method: "GET", path: "/api/v1/melolo/search", auth: true, format: "JSON", hint: "Search Melolo dramas by Indonesian or English title." },
  { id: "catalog", service: "Melolo", label: "Catalog", method: "GET", path: "/api/v1/melolo/catalog", auth: true, format: "JSON", hint: "Discover drama slugs from the public Melolo sitemap." },
  { id: "series", service: "Melolo", label: "Series detail", method: "GET", path: "/api/v1/melolo/series/{slug}", auth: true, format: "JSON", hint: "Retrieve series metadata and episode_list (with /stream proxy URLs) for a slug." },
  { id: "stream", service: "Melolo", label: "Episode video stream", method: "GET", path: "/api/v1/melolo/series/{slug}/episodes/{episode_id}/stream", auth: true, format: "MP4", hint: "Stream MP4 video via the API proxy (attaches upstream Referer automatically)." },
  { id: "novelSearch", service: "Melolo", label: "Novel search & list", method: "GET", path: "/api/v1/melolo/novel", auth: true, format: "Novel", hint: "Search or browse Melolo novels by title or slug (e.g. Cinta Lima Belas Tahun)." },
  { id: "book", service: "Melolo", label: "Novel detail", method: "GET", path: "/api/v1/melolo/novel/{book_id}", auth: true, format: "Novel", hint: "Retrieve novel metadata, supplier, GoodNovel/Moonpage IDs, and chapter endpoints." },
  { id: "directory", service: "Melolo", label: "Novel directory", method: "GET", path: "/api/v1/melolo/novel/{book_id}/directory", auth: true, format: "Novel", hint: "Retrieve fast chapter list via Moonpage Scraper, GoodNovel, or Melolo public previews." },
  { id: "bookChapters", service: "Melolo", label: "Novel all chapters", method: "GET", path: "/api/v1/melolo/novel/{book_id}/chapters", auth: true, format: "Novel", hint: "Retrieve all novel chapters/episodes via Moonpage Scraper, GoodNovel, or Melolo web." },
  { id: "bookChapter", service: "Melolo", label: "Novel single chapter", method: "GET", path: "/api/v1/melolo/novel/{book_id}/chapters/{chapter_id}", auth: true, format: "Novel", hint: "Retrieve a single novel chapter full text via Moonpage Scraper or GoodNovel." },
  { id: "appSeries", service: "Melolo", label: "App series metadata", method: "GET", path: "/api/v1/melolo/app/series/{series_id}", auth: true, format: "JSON", hint: "Retrieve player episode metadata using a series slug or numeric app ID." },

  { id: "mydramaPopuler", service: "MyDrama", label: "Populer", method: "GET", path: "/api/v1/mydrama/populer", auth: true, format: "JSON", hint: "Retrieve popular MyDrama series (Pilihan Teratas & Eksklusif)." },
  { id: "mydramaEksklusif", service: "MyDrama", label: "Eksklusif", method: "GET", path: "/api/v1/mydrama/eksklusif", auth: true, format: "JSON", hint: "Retrieve MyDrama exclusive series from the public homepage." },
  { id: "mydramaRank", service: "MyDrama", label: "Rank", method: "GET", path: "/api/v1/mydrama/rank", auth: true, format: "JSON", hint: "Retrieve top-ranked MyDrama series (Pilihan Teratas)." },
  { id: "mydramaLatest", service: "MyDrama", label: "Latest", method: "GET", path: "/api/v1/mydrama/latest", auth: true, format: "JSON", hint: "Retrieve the newest MyDrama series from the public catalog." },
  { id: "mydramaSearch", service: "MyDrama", label: "Search", method: "GET", path: "/api/v1/mydrama/search", auth: true, format: "JSON", hint: "Search MyDrama series by keyword (e.g. rescue, married, secret)." },
  { id: "mydramaCatalog", service: "MyDrama", label: "Catalog", method: "GET", path: "/api/v1/mydrama/catalog", auth: true, format: "JSON", hint: "List all MyDrama series slugs from the public sitemap." },
  { id: "mydramaGenres", service: "MyDrama", label: "Genres", method: "GET", path: "/api/v1/mydrama/genres", auth: true, format: "JSON", hint: "Retrieve all available MyDrama genres." },
  { id: "mydramaSeries", service: "MyDrama", label: "Series detail", method: "GET", path: "/api/v1/mydrama/series/{slug}", auth: true, format: "JSON", hint: "Retrieve localized series metadata, HLS (.m3u8) episodes and VTT subtitles." },
  { id: "mydramaStream", service: "MyDrama", label: "Episode HLS stream", method: "GET", path: "/api/v1/mydrama/series/{slug}/episodes/{episode}/stream", auth: true, format: "HLS", hint: "Play HLS (.m3u8) video with localized VTT subtitles directly in the Playground." },

  { id: "pinedramaPopuler", service: "PineDrama", label: "Populer / For You", method: "GET", path: "/api/v1/pinedrama/populer", auth: true, format: "JSON", hint: "Retrieve Most Popular short dramas from pine-dramas.com." },
  { id: "pinedramaLatest", service: "PineDrama", label: "Latest", method: "GET", path: "/api/v1/pinedrama/latest", auth: true, format: "JSON", hint: "Retrieve New Release short dramas from pine-dramas.com." },
  { id: "pinedramaSearch", service: "PineDrama", label: "Search", method: "GET", path: "/api/v1/pinedrama/search", auth: true, format: "JSON", hint: "Search 440+ Pine Dramas titles by keyword (e.g. billionaire, heiress)." },
  { id: "pinedramaCatalog", service: "PineDrama", label: "Catalog", method: "GET", path: "/api/v1/pinedrama/catalog", auth: true, format: "JSON", hint: "Browse all 440+ Pine Dramas entries with poster URLs." },
  { id: "pinedramaSeries", service: "PineDrama", label: "Series detail", method: "GET", path: "/api/v1/pinedrama/series/{slug}", auth: true, format: "JSON", hint: "Retrieve drama metadata, total episodes and public preview MP4 links." },
  { id: "pinedramaStream", service: "PineDrama", label: "Episode MP4 stream", method: "GET", path: "/api/v1/pinedrama/series/{slug}/episodes/{episode}/stream", auth: true, format: "MP4", hint: "Play a public MP4 preview episode directly in the Playground." },

  { id: "dramaboxHome", service: "DramaBox", label: "Home / For You", method: "GET", path: "/api/v1/dramabox/home", auth: true, format: "JSON", hint: "Retrieve featured and curated DramaBox short dramas from dramaboxapp.com." },
  { id: "dramaboxDubindo", service: "DramaBox", label: "Dub Indo", method: "GET", path: "/api/v1/dramabox/dubindo", auth: true, format: "JSON", hint: "Retrieve Indonesian dubbed (Sulih Suara) dramas from DramaBox." },
  { id: "dramaboxGenres", service: "DramaBox", label: "Genres", method: "GET", path: "/api/v1/dramabox/genres", auth: true, format: "JSON", hint: "Retrieve all 39 DramaBox drama genres with localized names." },
  { id: "dramaboxCatalog", service: "DramaBox", label: "Catalog / Latest", method: "GET", path: "/api/v1/dramabox/catalog", auth: true, format: "JSON", hint: "Browse paginated DramaBox dramas (1,900+ titles) by genre_id and page." },
  { id: "dramaboxSearch", service: "DramaBox", label: "Search", method: "GET", path: "/api/v1/dramabox/search", auth: true, format: "JSON", hint: "Search DramaBox dramas by Indonesian or English title (e.g. Cinta)." },
  { id: "dramaboxSeries", service: "DramaBox", label: "Series detail", method: "GET", path: "/api/v1/dramabox/series/{book_id}", auth: true, format: "JSON", hint: "Retrieve DramaBox metadata, all episodes, and unlocked 720p MP4 links." },
  { id: "dramaboxStream", service: "DramaBox", label: "Episode MP4 stream", method: "GET", path: "/api/v1/dramabox/series/{book_id}/episodes/{episode}/stream", auth: true, format: "MP4", hint: "Play an unlocked 720p MP4 episode from DramaBox directly in the Playground." },

  { id: "reelshortHome", service: "ReelShort", label: "Home / For You", method: "GET", path: "/api/v1/reelshort/home", auth: true, format: "JSON", hint: "Retrieve banners and curated drama shelves from reelshort.com." },
  { id: "reelshortGenres", service: "ReelShort", label: "Genres", method: "GET", path: "/api/v1/reelshort/genres", auth: true, format: "JSON", hint: "Retrieve 90+ localized ReelShort drama categories and tags." },
  { id: "reelshortSearch", service: "ReelShort", label: "Search", method: "GET", path: "/api/v1/reelshort/search", auth: true, format: "JSON", hint: "Search ReelShort dramas by Indonesian or English title (e.g. Cinta)." },
  { id: "reelshortSeries", service: "ReelShort", label: "Series detail", method: "GET", path: "/api/v1/reelshort/series/{book_id}", auth: true, format: "JSON", hint: "Retrieve ReelShort metadata, all episodes, and free episode counts." },
  { id: "reelshortStream", service: "ReelShort", label: "Episode HLS stream", method: "GET", path: "/api/v1/reelshort/series/{book_id}/episodes/{episode}/stream", auth: true, format: "HLS", hint: "Play a free ReelShort HLS (.m3u8) episode directly in the Playground." },

  { id: "shortmaxHome", service: "ShortMax", label: "Home / For You", method: "GET", path: "/api/v1/shortmax/home", auth: true, format: "JSON", hint: "Retrieve 100+ trending short dramas from shorttv.live (ShortMax)." },
  { id: "shortmaxGenres", service: "ShortMax", label: "Genres", method: "GET", path: "/api/v1/shortmax/genres", auth: true, format: "JSON", hint: "Retrieve 56 localized ShortMax drama genres." },
  { id: "shortmaxCatalog", service: "ShortMax", label: "Catalog / Latest", method: "GET", path: "/api/v1/shortmax/catalog", auth: true, format: "JSON", hint: "Browse paginated ShortMax dramas by optional genre slug and page." },
  { id: "shortmaxSearch", service: "ShortMax", label: "Search", method: "GET", path: "/api/v1/shortmax/search", auth: true, format: "JSON", hint: "Search ShortMax dramas by Indonesian or English title." },
  { id: "shortmaxSeries", service: "ShortMax", label: "Series detail", method: "GET", path: "/api/v1/shortmax/series/{slug}", auth: true, format: "JSON", hint: "Retrieve ShortMax drama metadata, episodes, and unlocked HLS streams." },
  { id: "shortmaxStream", service: "ShortMax", label: "Episode HLS stream", method: "GET", path: "/api/v1/shortmax/series/{slug}/episodes/{episode}/stream", auth: true, format: "HLS", hint: "Play a free ShortMax 480p/720p/1080p HLS (.m3u8) episode with quality switcher." },

  { id: "goodshortHome", service: "GoodShort", label: "Home / For You", method: "GET", path: "/api/v1/goodshort/home", auth: true, format: "JSON", hint: "Retrieve banners and curated drama sections from goodshort.com." },
  { id: "goodshortGenres", service: "GoodShort", label: "Genres", method: "GET", path: "/api/v1/goodshort/genres", auth: true, format: "JSON", hint: "Retrieve localized GoodShort drama categories." },
  { id: "goodshortCatalog", service: "GoodShort", label: "Catalog / Latest", method: "GET", path: "/api/v1/goodshort/catalog", auth: true, format: "JSON", hint: "Browse 1,700+ paginated GoodShort dramas by genre and page." },
  { id: "goodshortSearch", service: "GoodShort", label: "Search", method: "GET", path: "/api/v1/goodshort/search", auth: true, format: "JSON", hint: "Search GoodShort dramas by Indonesian or English title." },
  { id: "goodshortSeries", service: "GoodShort", label: "Series detail", method: "GET", path: "/api/v1/goodshort/series/{slug}", auth: true, format: "JSON", hint: "Retrieve GoodShort drama metadata, episodes, and public HLS (.m3u8) links." },
  { id: "goodshortStream", service: "GoodShort", label: "Episode HLS stream", method: "GET", path: "/api/v1/goodshort/series/{slug}/episodes/{episode}/stream", auth: true, format: "HLS", hint: "Play a free GoodShort HLS (.m3u8) episode directly in the Playground." },

  { id: "netshortHome", service: "NetShort", label: "Home / For You", method: "GET", path: "/api/v1/netshort/home", auth: true, format: "JSON", hint: "Retrieve trending vertical microdramas from netshort.com." },
  { id: "netshortGenres", service: "NetShort", label: "Genres", method: "GET", path: "/api/v1/netshort/genres", auth: true, format: "JSON", hint: "Retrieve 33 localized NetShort plot genres." },
  { id: "netshortCatalog", service: "NetShort", label: "Catalog", method: "GET", path: "/api/v1/netshort/catalog", auth: true, format: "JSON", hint: "Browse NetShort dramas by optional genre slug." },
  { id: "netshortSearch", service: "NetShort", label: "Search", method: "GET", path: "/api/v1/netshort/search", auth: true, format: "JSON", hint: "Search NetShort dramas by Indonesian or English title." },
  { id: "netshortSeries", service: "NetShort", label: "Series detail", method: "GET", path: "/api/v1/netshort/series/{slug}", auth: true, format: "JSON", hint: "Retrieve NetShort drama metadata, episodes, and episode 1 MP4 stream." },
  { id: "netshortStream", service: "NetShort", label: "Episode MP4 stream", method: "GET", path: "/api/v1/netshort/series/{slug}/episodes/{episode}/stream", auth: true, format: "MP4", hint: "Play NetShort episode 1 MP4 stream directly in the Playground." },

  { id: "flickreelsHome", service: "FlickReels", label: "Home / For You", method: "GET", path: "/api/v1/flickreels/home", auth: true, format: "JSON", hint: "Retrieve trending short dramas from flickreels.net." },
  { id: "flickreelsGenres", service: "FlickReels", label: "Genres", method: "GET", path: "/api/v1/flickreels/genres", auth: true, format: "JSON", hint: "Retrieve localized FlickReels genre paths." },
  { id: "flickreelsCatalog", service: "FlickReels", label: "Catalog / Latest", method: "GET", path: "/api/v1/flickreels/catalog", auth: true, format: "JSON", hint: "Browse FlickReels dramas by optional genre path (e.g. romantis/1504) and page." },
  { id: "flickreelsSearch", service: "FlickReels", label: "Search", method: "GET", path: "/api/v1/flickreels/search", auth: true, format: "JSON", hint: "Search FlickReels dramas by title or slug." },
  { id: "flickreelsSeries", service: "FlickReels", label: "Series detail", method: "GET", path: "/api/v1/flickreels/series/{slug}", auth: true, format: "JSON", hint: "Retrieve FlickReels drama metadata and episode list." },
  { id: "flickreelsStream", service: "FlickReels", label: "Episode HLS stream", method: "GET", path: "/api/v1/flickreels/series/{slug}/episodes/{episode}/stream", auth: true, format: "HLS", hint: "Play a free FlickReels HLS (.m3u8) episode directly in the Playground." },

  { id: "downloaderPlatforms", service: "Downloader", label: "Supported platforms", method: "GET", path: "/api/v1/downloader/platforms", auth: true, format: "JSON", hint: "List all 19 supported downloader platforms and their routes." },
  { id: "downloaderAuto", service: "Downloader", label: "Auto-detect URL", method: "GET", path: "/api/v1/downloader", auth: true, format: "JSON", hint: "Automatically detect the platform from any supported public media URL." },
  { id: "downloaderTiktok", service: "Downloader", label: "TikTok", method: "GET", path: "/api/v1/downloader/tiktok", auth: true, format: "JSON", hint: "Fetch TikTok no-watermark video, audio MP3, or photo slides." },
  { id: "downloaderYoutube", service: "Downloader", label: "YouTube", method: "GET", path: "/api/v1/downloader/youtube", auth: true, format: "JSON", hint: "Fetch YouTube video and audio download links with quality metadata." },
  { id: "downloaderTwitter", service: "Downloader", label: "Twitter / X", method: "GET", path: "/api/v1/downloader/twitter", auth: true, format: "JSON", hint: "Fetch Twitter/X MP4 videos and photos." },
  { id: "downloaderInstagram", service: "Downloader", label: "Instagram", method: "GET", path: "/api/v1/downloader/instagram", auth: true, format: "JSON", hint: "Fetch public Instagram reel or post media links." },
  { id: "downloaderFacebook", service: "Downloader", label: "Facebook", method: "GET", path: "/api/v1/downloader/facebook", auth: true, format: "JSON", hint: "Fetch public Facebook video download links." },
  { id: "downloaderPinterest", service: "Downloader", label: "Pinterest", method: "GET", path: "/api/v1/downloader/pinterest", auth: true, format: "JSON", hint: "Fetch Pinterest direct video or image URLs." },
  { id: "downloaderThreads", service: "Downloader", label: "Threads", method: "GET", path: "/api/v1/downloader/threads", auth: true, format: "JSON", hint: "Fetch Threads post photos and MP4 videos." },
  { id: "downloaderBluesky", service: "Downloader", label: "Bluesky", method: "GET", path: "/api/v1/downloader/bluesky", auth: true, format: "JSON", hint: "Fetch Bluesky post photos and MP4 videos." },
  { id: "downloaderDouyin", service: "Downloader", label: "Douyin", method: "GET", path: "/api/v1/downloader/douyin", auth: true, format: "JSON", hint: "Fetch Douyin video metadata and download links." },
  { id: "downloaderKuaishou", service: "Downloader", label: "Kuaishou", method: "GET", path: "/api/v1/downloader/kuaishou", auth: true, format: "JSON", hint: "Fetch Kuaishou video download info." },
  { id: "downloaderCapcut", service: "Downloader", label: "CapCut", method: "GET", path: "/api/v1/downloader/capcut", auth: true, format: "JSON", hint: "Fetch CapCut template or video download info." },
  { id: "downloaderDailymotion", service: "Downloader", label: "Dailymotion", method: "GET", path: "/api/v1/downloader/dailymotion", auth: true, format: "JSON", hint: "Fetch Dailymotion video streams." },
  { id: "downloaderLinkedin", service: "Downloader", label: "LinkedIn", method: "GET", path: "/api/v1/downloader/linkedin", auth: true, format: "JSON", hint: "Fetch public LinkedIn post media." },
  { id: "downloaderReddit", service: "Downloader", label: "Reddit", method: "GET", path: "/api/v1/downloader/reddit", auth: true, format: "JSON", hint: "Fetch direct Reddit video download URL." },
  { id: "downloaderSnapchat", service: "Downloader", label: "Snapchat", method: "GET", path: "/api/v1/downloader/snapchat", auth: true, format: "JSON", hint: "Fetch public Snapchat Spotlight video." },
  { id: "downloaderSoundcloud", service: "Downloader", label: "SoundCloud", method: "GET", path: "/api/v1/downloader/soundcloud", auth: true, format: "JSON", hint: "Fetch SoundCloud audio stream info." },
  { id: "downloaderSpotify", service: "Downloader", label: "Spotify", method: "GET", path: "/api/v1/downloader/spotify", auth: true, format: "JSON", hint: "Fetch Spotify track metadata and audio info." },
  { id: "downloaderTerabox", service: "Downloader", label: "Terabox", method: "GET", path: "/api/v1/downloader/terabox", auth: true, format: "JSON", hint: "Resolve public Terabox share link." },
  { id: "downloaderTumblr", service: "Downloader", label: "Tumblr", method: "GET", path: "/api/v1/downloader/tumblr", auth: true, format: "JSON", hint: "Fetch Tumblr post media info." },
];

type ApiPlaygroundProps = {
  selectedEndpointId?: EndpointId;
  onSelectEndpointId?: (id: EndpointId) => void;
};

export function ApiPlayground({ selectedEndpointId, onSelectEndpointId }: ApiPlaygroundProps = {}) {
  const [internalEndpointId, setInternalEndpointId] = useState<EndpointId>("dramaboxHome");
  const endpointId = selectedEndpointId ?? internalEndpointId;
  const setEndpointId = (id: EndpointId) => {
    setInternalEndpointId(id);
    onSelectEndpointId?.(id);
  };

  const [token, setToken] = useState("");
  const [query, setQuery] = useState("Cinta");
  const [slug, setSlug] = useState("becoming-the-wolf");
  const [episodeId, setEpisodeId] = useState("1");
  const [bookId, setBookId] = useState("cinta-lima-belas-tahun");
  const [moonpageContentId, setMoonpageContentId] = useState("D27KCYROlSbJjJHO");
  const [moonpagePid, setMoonpagePid] = useState("460765910682624000");
  const [chapterId, setChapterId] = useState("265803323827339264");
  const [directoryPid, setDirectoryPid] = useState("");
  const [appSeriesId, setAppSeriesId] = useState("married-by-fate-feared-by-all");
  const [mydramaSlug, setMydramaSlug] = useState("rescue-mission-678bf851-9358-4d45-8e8d-39754bc2995b");
  const [pinedramaSlug, setPinedramaSlug] = useState("from-cast-off-heiress-to-the-billionaire-s-bride-31001906135");
  const [dramaboxBookId, setDramaboxBookId] = useState("41000119953");
  const [reelshortBookId, setReelshortBookId] = useState("6999c2e16563bbaa210e4fad");
  const [shortmaxSlug, setShortmaxSlug] = useState("airmata-terakhir-34525");
  const [shortmaxGenre, setShortmaxGenre] = useState("");
  const [goodshortSlug, setGoodshortSlug] = useState("aku-bukan-putri-cadangan-31001960915");
  const [goodshortGenre, setGoodshortGenre] = useState("");
  const [netshortSlug, setNetshortSlug] = useState("batal-nikah-bongkar-sahabat-2126583679798124545");
  const [netshortGenre, setNetshortGenre] = useState("");
  const [flickreelsSlug, setFlickreelsSlug] = useState("godaan-di-malam-hari-4009");
  const [flickreelsGenre, setFlickreelsGenre] = useState("");
  const [dramaboxPage, setDramaboxPage] = useState("1");
  const [dramaboxGenreId, setDramaboxGenreId] = useState("0");
  const [limit, setLimit] = useState("10");
  const [offset, setOffset] = useState("0");
  const [language, setLanguage] = useState("id");
  const [dubbedOnly, setDubbedOnly] = useState(false);
  const [mediaUrl, setMediaUrl] = useState("https://www.youtube.com/watch?v=dQw4w9WgXcQ");

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState("");
  const [responseTab, setResponseTab] = useState<"response" | "curl">("response");
  const [copied, setCopied] = useState<"" | "json" | "curl">("");
  const [videoUrl, setVideoUrl] = useState("");
  const [hlsUrl, setHlsUrl] = useState("");
  const [hlsQualities, setHlsQualities] = useState<Record<string, string>>({});
  const [activeQuality, setActiveQuality] = useState("");
  const [subtitleUrl, setSubtitleUrl] = useState("");
  const hlsVideoRef = useRef<HTMLVideoElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [responseBytes, setResponseBytes] = useState<number | null>(null);
  const [requestUrl, setRequestUrl] = useState("");
  const [error, setError] = useState("");

  // Persist bearer token in sessionStorage so refreshes don't wipe it.
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem("lapi_playground_token");
      if (saved) setToken(saved);
    } catch { /* ignore */ }
  }, []);

  function updateToken(next: string) {
    setToken(next);
    try {
      if (next) window.sessionStorage.setItem("lapi_playground_token", next);
      else window.sessionStorage.removeItem("lapi_playground_token");
    } catch { /* ignore */ }
  }

  useEffect(() => () => { if (videoUrl.startsWith("blob:")) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  useEffect(() => {
    const video = hlsVideoRef.current;
    if (!hlsUrl || !video) return;
    let hls: Hls | null = null;
    if (Hls.isSupported()) {
      hls = new Hls();
      hls.loadSource(hlsUrl);
      hls.attachMedia(video);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = hlsUrl;
    }
    return () => {
      if (hls) hls.destroy();
    };
  }, [hlsUrl]);

  const endpoint = PLAYGROUND_ENDPOINTS.find((item) => item.id === endpointId) ?? PLAYGROUND_ENDPOINTS[0];
  const activeService = endpoint.service;
  const serviceEndpoints = useMemo(
    () => PLAYGROUND_ENDPOINTS.filter((item) => item.service === activeService),
    [activeService],
  );

  function handleServiceChange(nextService: ServiceGroup) {
    const first = PLAYGROUND_ENDPOINTS.find((item) => item.service === nextService);
    if (first) {
      setEndpointId(first.id);
      setResult("");
      setError("");
    }
  }

  const ready = useMemo(() => {
    if (endpointId === "series") return /^[a-z0-9-]{1,180}$/.test(slug);
    if (endpointId === "stream") return /^[a-z0-9-]{1,180}$/.test(slug) && /^[A-Za-z0-9_-]{1,128}$/.test(episodeId);
    if (endpointId === "novelSearch") {
      return query.trim().length <= 120
        && Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 30
        && offset.trim().length > 0 && Number.isInteger(Number(offset)) && Number(offset) >= 0 && Number(offset) <= 10000;
    }
    if (endpointId === "book") return /^[a-z0-9-]{1,180}$/.test(bookId);
    if (endpointId === "directory") return /^[A-Za-z0-9_-]{1,180}$/.test(bookId) && (directoryPid.trim() === "" || /^[0-9]{1,32}$/.test(directoryPid.trim()));
    if (endpointId === "bookChapters") return /^[A-Za-z0-9_-]{1,180}$/.test(moonpageContentId.trim()) && (moonpagePid.trim() === "" || /^[0-9]{1,32}$/.test(moonpagePid.trim()));
    if (endpointId === "bookChapter") return /^[A-Za-z0-9_-]{1,64}$/.test(moonpageContentId.trim()) && /^[A-Za-z0-9_-]{1,64}$/.test(chapterId.trim()) && (moonpagePid.trim() === "" || /^[0-9]{1,32}$/.test(moonpagePid.trim()));
    if (endpointId === "appSeries") return /^[a-z0-9-]{1,180}$/.test(appSeriesId);
    if (endpointId === "search" || endpointId === "mydramaSearch" || endpointId === "pinedramaSearch") {
      return query.trim().length > 0 && query.trim().length <= 120
        && Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= (endpointId === "search" ? 30 : 50)
        && offset.trim().length > 0 && Number.isInteger(Number(offset)) && Number(offset) >= 0 && Number(offset) <= 10000;
    }
    if (endpointId === "catalog" || endpointId === "mydramaCatalog" || endpointId === "pinedramaCatalog") return Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 100;
    if (endpointId === "foryou") return Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 20;
    if (endpointId === "trending" || endpointId === "latest" || endpointId === "mydramaPopuler" || endpointId === "mydramaEksklusif" || endpointId === "mydramaRank" || endpointId === "mydramaLatest" || endpointId === "pinedramaPopuler" || endpointId === "pinedramaLatest") {
      return Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 50;
    }
    if (endpointId === "mydramaSeries") return /^[A-Za-z0-9-]{1,200}$/.test(mydramaSlug);
    if (endpointId === "mydramaStream") return /^[A-Za-z0-9-]{1,200}$/.test(mydramaSlug) && /^[1-9][0-9]*$/.test(episodeId);
    if (endpointId === "pinedramaSeries") return /^[A-Za-z0-9_-]{1,200}$/.test(pinedramaSlug);
    if (endpointId === "pinedramaStream") return /^[A-Za-z0-9_-]{1,200}$/.test(pinedramaSlug) && /^[1-9][0-9]*$/.test(episodeId);
    if (endpointId === "dramaboxSearch" || endpointId === "reelshortSearch" || endpointId === "shortmaxSearch" || endpointId === "goodshortSearch" || endpointId === "netshortSearch" || endpointId === "flickreelsSearch") {
      return query.trim().length > 0 && query.trim().length <= 120;
    }
    if (endpointId === "dramaboxSeries") return /^[0-9]{1,32}$/.test(dramaboxBookId.trim());
    if (endpointId === "dramaboxStream") return /^[0-9]{1,32}$/.test(dramaboxBookId.trim()) && /^[1-9][0-9]*$/.test(episodeId);
    if (endpointId === "reelshortSeries") return /^[A-Za-z0-9_-]{1,180}$/.test(reelshortBookId.trim());
    if (endpointId === "reelshortStream") return /^[A-Za-z0-9_-]{1,180}$/.test(reelshortBookId.trim()) && /^[A-Za-z0-9_-]{1,64}$/.test(episodeId);
    if (endpointId === "shortmaxSeries") return /^[A-Za-z0-9_-]{1,200}$/.test(shortmaxSlug.trim());
    if (endpointId === "shortmaxStream") return /^[A-Za-z0-9_-]{1,200}$/.test(shortmaxSlug.trim()) && /^[1-9][0-9]*$/.test(episodeId);
    if (endpointId === "goodshortSeries") return /^[A-Za-z0-9_-]{1,220}$/.test(goodshortSlug.trim());
    if (endpointId === "goodshortStream") return /^[A-Za-z0-9_-]{1,220}$/.test(goodshortSlug.trim()) && /^[1-9][0-9]*$/.test(episodeId);
    if (endpointId === "netshortSeries") return /^[A-Za-z0-9_%-]{1,220}$/.test(netshortSlug.trim());
    if (endpointId === "netshortStream") return /^[A-Za-z0-9_%-]{1,220}$/.test(netshortSlug.trim()) && /^[1-9][0-9]*$/.test(episodeId);
    if (endpointId === "flickreelsSeries") return /^[A-Za-z0-9_-]{1,220}$/.test(flickreelsSlug.trim());
    if (endpointId === "flickreelsStream") return /^[A-Za-z0-9_-]{1,220}$/.test(flickreelsSlug.trim()) && /^[1-9][0-9]*$/.test(episodeId);
    if (endpoint.service === "Downloader" && endpointId !== "downloaderPlatforms") {
      return /^https?:\/\/.{4,2000}$/i.test(mediaUrl.trim());
    }
    return true;
  }, [endpoint.service, endpointId, slug, episodeId, bookId, directoryPid, moonpageContentId, moonpagePid, chapterId, appSeriesId, mydramaSlug, pinedramaSlug, dramaboxBookId, reelshortBookId, shortmaxSlug, goodshortSlug, netshortSlug, flickreelsSlug, query, limit, offset, mediaUrl]);

  const builtUrl = useMemo(() => {
    let path = endpoint.path;
    if (endpointId === "series" || endpointId === "stream") path = path.replace("{slug}", encodeURIComponent(slug.trim()));
    if (endpointId === "mydramaSeries" || endpointId === "mydramaStream") path = path.replace("{slug}", encodeURIComponent(mydramaSlug.trim()));
    if (endpointId === "pinedramaSeries" || endpointId === "pinedramaStream") path = path.replace("{slug}", encodeURIComponent(pinedramaSlug.trim()));
    if (endpointId === "dramaboxSeries" || endpointId === "dramaboxStream") path = path.replace("{book_id}", encodeURIComponent(dramaboxBookId.trim()));
    if (endpointId === "reelshortSeries" || endpointId === "reelshortStream") path = path.replace("{book_id}", encodeURIComponent(reelshortBookId.trim()));
    if (endpointId === "shortmaxSeries" || endpointId === "shortmaxStream") path = path.replace("{slug}", encodeURIComponent(shortmaxSlug.trim()));
    if (endpointId === "goodshortSeries" || endpointId === "goodshortStream") path = path.replace("{slug}", encodeURIComponent(goodshortSlug.trim()));
    if (endpointId === "netshortSeries" || endpointId === "netshortStream") path = path.replace("{slug}", encodeURIComponent(netshortSlug.trim()));
    if (endpointId === "flickreelsSeries" || endpointId === "flickreelsStream") path = path.replace("{slug}", encodeURIComponent(flickreelsSlug.trim()));
    if (endpointId === "stream") path = path.replace("{episode_id}", encodeURIComponent(episodeId.trim()));
    if (endpointId === "mydramaStream" || endpointId === "pinedramaStream" || endpointId === "dramaboxStream" || endpointId === "reelshortStream" || endpointId === "shortmaxStream" || endpointId === "goodshortStream" || endpointId === "netshortStream" || endpointId === "flickreelsStream") {
      path = path.replace("{episode}", encodeURIComponent(episodeId.trim()));
    }
    if (endpointId === "book" || endpointId === "directory") path = path.replace("{book_id}", encodeURIComponent(bookId.trim()));
    if (endpointId === "bookChapters" || endpointId === "bookChapter") path = path.replace("{book_id}", encodeURIComponent(moonpageContentId.trim()));
    if (endpointId === "bookChapter") path = path.replace("{chapter_id}", encodeURIComponent(chapterId.trim()));
    if (endpointId === "appSeries") path = path.replace("{series_id}", encodeURIComponent(appSeriesId.trim()));

    const params = new URLSearchParams();
    if (endpointId === "novelSearch") {
      if (query.trim()) params.set("q", query.trim());
      params.set("limit", limit);
      params.set("offset", offset);
    }
    if (endpointId === "directory" && directoryPid.trim()) params.set("p_id", directoryPid.trim());
    if ((endpointId === "bookChapters" || endpointId === "bookChapter") && moonpagePid.trim()) params.set("p_id", moonpagePid.trim());
    if (endpointId === "search" || endpointId === "mydramaSearch" || endpointId === "pinedramaSearch") {
      params.set("q", query.trim());
      params.set("limit", limit);
      params.set("offset", offset);
    }
    if (endpointId === "catalog") {
      params.set("limit", limit);
      params.set("dubbed_only", String(dubbedOnly));
      if (query.trim()) params.set("q", query.trim());
    }
    if (endpointId === "mydramaCatalog" || endpointId === "pinedramaCatalog") {
      params.set("limit", limit);
      params.set("offset", offset);
      if (query.trim()) params.set("q", query.trim());
    }
    if (endpointId === "foryou" || endpointId === "trending" || endpointId === "latest" || endpointId === "mydramaPopuler" || endpointId === "mydramaEksklusif" || endpointId === "mydramaRank" || endpointId === "mydramaLatest" || endpointId === "pinedramaPopuler" || endpointId === "pinedramaLatest") {
      params.set("limit", limit);
    }
    if (endpointId === "dramaboxCatalog") {
      params.set("genre_id", dramaboxGenreId || "0");
      params.set("page", dramaboxPage || "1");
    }
    if (endpointId === "dramaboxSearch" || endpointId === "reelshortSearch" || endpointId === "goodshortSearch") {
      params.set("q", query.trim());
      params.set("page", dramaboxPage || "1");
    }
    if (endpointId === "shortmaxSearch" || endpointId === "netshortSearch" || endpointId === "flickreelsSearch") {
      params.set("q", query.trim());
    }
    if (endpointId === "shortmaxCatalog") {
      if (shortmaxGenre.trim()) params.set("genre", shortmaxGenre.trim());
      params.set("page", dramaboxPage || "1");
    }
    if (endpointId === "goodshortCatalog") {
      if (goodshortGenre.trim()) params.set("genre", goodshortGenre.trim());
      params.set("page", dramaboxPage || "1");
    }
    if (endpointId === "netshortCatalog" && netshortGenre.trim()) params.set("genre", netshortGenre.trim());
    if (endpointId === "flickreelsCatalog") {
      if (flickreelsGenre.trim()) params.set("genre", flickreelsGenre.trim());
      params.set("page", dramaboxPage || "1");
    }
    if (endpoint.service === "Downloader" && endpointId !== "downloaderPlatforms") {
      params.set("url", mediaUrl.trim());
    }
    if (endpointId !== "identity" && endpoint.service !== "Downloader" && language.trim()) {
      params.set("language", language.trim());
    }
    const qs = params.toString();
    return qs ? `${path}?${qs}` : path;
  }, [endpoint, endpointId, slug, mydramaSlug, pinedramaSlug, dramaboxBookId, reelshortBookId, shortmaxSlug, goodshortSlug, netshortSlug, flickreelsSlug, episodeId, bookId, moonpageContentId, chapterId, appSeriesId, query, limit, offset, directoryPid, moonpagePid, dubbedOnly, dramaboxGenreId, dramaboxPage, shortmaxGenre, goodshortGenre, netshortGenre, flickreelsGenre, language, mediaUrl]);

  const curlCommand = useMemo(() => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://api.suraweb.tech";
    const lines = [`curl -sS "${origin}${builtUrl}"`];
    if (endpoint.auth) {
      lines.push(`  -H "Authorization: Bearer ${token.trim() ? token.trim() : "YOUR_API_TOKEN"}"`);
    }
    lines.push(`  -H "Accept: ${endpointId === "stream" ? "video/mp4" : "application/json"}"`);
    return lines.join(" \\\n");
  }, [builtUrl, endpoint.auth, endpointId, token]);

  async function copyText(kind: "json" | "curl", text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied(""), 1600);
    } catch { /* ignore */ }
  }

  function cancelRequest() {
    abortRef.current?.abort();
  }

  async function sendRequest() {
    if (!ready || loading) return;
    const path = builtUrl;
    setLoading(true);
    setResponseTab("response");
    setError("");
    setResult("");
    if (videoUrl.startsWith("blob:")) URL.revokeObjectURL(videoUrl);
    if (videoUrl) setVideoUrl("");
    setHlsUrl("");
    setHlsQualities({});
    setActiveQuality("");
    setSubtitleUrl("");
    setStatus(null);
    setDuration(null);
    setResponseBytes(null);
    setRequestUrl(path);
    const started = performance.now();
    const controller = new AbortController();
    abortRef.current = controller;
    const isLongRunning = endpointId === "stream" || endpointId === "directory" || endpointId === "bookChapters" || endpointId === "bookChapter";
    const timeoutMs = isLongRunning ? 120000 : 25000;
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = new Headers({ Accept: endpointId === "stream" ? "video/mp4, */*" : "application/json" });
      if (endpoint.auth && token.trim()) headers.set("Authorization", `Bearer ${token.trim()}`);
      const response = await fetch(path, { method: "GET", headers, signal: controller.signal, cache: "no-store" });
      const elapsed = Math.round(performance.now() - started);
      setStatus(response.status);
      setDuration(elapsed);
      const contentType = response.headers.get("content-type") ?? "";
      if (response.ok && contentType.startsWith("video/")) {
        const blob = await response.blob();
        setResponseBytes(blob.size);
        setVideoUrl(URL.createObjectURL(blob));
        setResult(`Loaded ${contentType} (${(blob.size / 1024 / 1024).toFixed(2)} MB) via /stream proxy.`);
      } else {
        const body = await response.text();
        setResponseBytes(new Blob([body]).size);
        const clipped = body.length > 65536 ? `${body.slice(0, 65536)}\n\n… Response preview truncated at 64 KB.` : body;
        try {
          const parsed = JSON.parse(body);
          if ((endpointId === "mydramaStream" || endpointId === "reelshortStream" || endpointId === "shortmaxStream" || endpointId === "goodshortStream" || endpointId === "flickreelsStream") && response.ok && typeof parsed?.hls_url === "string") {
            setHlsUrl(parsed.hls_url);
            if (typeof parsed?.subtitle_url === "string") setSubtitleUrl(parsed.subtitle_url);
            if (parsed?.qualities && typeof parsed.qualities === "object" && !Array.isArray(parsed.qualities)) {
              const qMap: Record<string, string> = {};
              for (const [k, v] of Object.entries(parsed.qualities)) {
                if (typeof v === "string" && v.startsWith("https://")) qMap[k] = v;
              }
              if (Object.keys(qMap).length > 1) {
                setHlsQualities(qMap);
                const matched = Object.entries(qMap).find(([, v]) => v === parsed.hls_url)?.[0] ?? Object.keys(qMap)[0];
                setActiveQuality(matched);
              }
            }
          }
          if ((endpointId === "pinedramaStream" || endpointId === "dramaboxStream" || endpointId === "netshortStream") && response.ok && typeof parsed?.video_url === "string") {
            setVideoUrl(parsed.video_url);
          }
          setResult(JSON.stringify(parsed, null, 2).slice(0, 65536));
        } catch {
          setResult(clipped || "(empty response)");
        }
      }
    } catch (cause) {
      setDuration(Math.round(performance.now() - started));
      setError(cause instanceof Error && cause.name === "AbortError"
        ? `Request cancelled or timed out (${Math.round(timeoutMs / 1000)}s limit).`
        : "Request failed. Check your connection and try again.");
    } finally {
      window.clearTimeout(timeout);
      abortRef.current = null;
      setLoading(false);
    }
  }

  return (
    <section className="api-playground" id="playground" aria-labelledby="playground-title">
      <div className="playground-heading">
        <div>
          <span className="eyebrow">INTERACTIVE API EXPLORER</span>
          <h2 id="playground-title">API Playground</h2>
        </div>
        <span className="playground-live"><i />Live request</span>
      </div>
      <p className="playground-description">Pick a service and endpoint, customize query parameters, copy the cURL snippet, or send a live request with built-in MP4/HLS playback.</p>

      <div className="playground-form">
        <div className="playground-field-grid">
          <label className="playground-field">
            <span>Service</span>
            <select value={activeService} onChange={(e) => handleServiceChange(e.target.value as ServiceGroup)}>
              {SERVICE_GROUPS.map((group) => {
                const count = PLAYGROUND_ENDPOINTS.filter((ep) => ep.service === group).length;
                return <option key={group} value={group}>{group} ({count})</option>;
              })}
            </select>
          </label>
          <label className="playground-field">
            <span>Endpoint</span>
            <select value={endpointId} onChange={(e) => { setEndpointId(e.target.value as EndpointId); setResult(""); setError(""); }}>
              {serviceEndpoints.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
        </div>

        <div className="playground-request-line">
          <span className="method-chip method-get">GET</span>
          <code>{builtUrl}</code>
          <span className={`ref-format-badge ref-format-${endpoint.format.toLowerCase()}`}>{endpoint.format}</span>
          <span className="playground-auth">{endpoint.auth ? "AUTH" : "PUBLIC"}</span>
        </div>
        <p className="playground-hint">{endpoint.hint}</p>

        {endpointId !== "identity" && endpoint.service !== "Downloader" && (
          <label className="playground-field">
            <span>Language</span>
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="id">Indonesian (id)</option>
              <option value="en">English (en)</option>
              <option value="es">Spanish (es)</option>
              <option value="pt">Portuguese (pt)</option>
              <option value="ja">Japanese (ja)</option>
              <option value="ko">Korean (ko)</option>
              <option value="th">Thai (th)</option>
              <option value="fr">French (fr)</option>
              <option value="de">German (de)</option>
              <option value="ar">Arabic (ar)</option>
              <option value="zh">Chinese (zh)</option>
            </select>
          </label>
        )}

        {endpoint.service === "Downloader" && endpointId !== "downloaderPlatforms" && (
          <label className="playground-field">
            <span>Media URL (url)</span>
            <input
              type="url"
              value={mediaUrl}
              onChange={(e) => setMediaUrl(e.target.value)}
              placeholder="https://www.tiktok.com/... or https://www.youtube.com/watch?v=..."
            />
          </label>
        )}

        {(endpointId === "search" || endpointId === "novelSearch" || endpointId === "dramaboxSearch" || endpointId === "reelshortSearch" || endpointId === "shortmaxSearch" || endpointId === "goodshortSearch" || endpointId === "netshortSearch" || endpointId === "flickreelsSearch" || endpointId === "mydramaSearch" || endpointId === "pinedramaSearch" || endpointId === "catalog" || endpointId === "mydramaCatalog" || endpointId === "pinedramaCatalog") && (
          <label className="playground-field">
            <span>{endpointId === "novelSearch" ? "Novel search query (q, optional)" : (endpointId === "catalog" || endpointId === "mydramaCatalog" || endpointId === "pinedramaCatalog") ? "Slug filter (q, optional)" : "Search query (q)"}</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} maxLength={120} placeholder="Enter search term" />
          </label>
        )}

        {(endpointId === "dramaboxSeries" || endpointId === "dramaboxStream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>DramaBox book_id</span><input value={dramaboxBookId} onChange={(e) => setDramaboxBookId(e.target.value)} placeholder="41000119953" /></label>
            {endpointId === "dramaboxStream" && <label className="playground-field"><span>Episode</span><input type="number" min="1" value={episodeId} onChange={(e) => setEpisodeId(e.target.value)} /></label>}
          </div>
        )}
        {(endpointId === "dramaboxCatalog" || endpointId === "dramaboxSearch" || endpointId === "reelshortSearch") && (
          <div className="playground-field-grid">
            {endpointId === "dramaboxCatalog" && <label className="playground-field"><span>Genre ID</span><input type="number" min="0" value={dramaboxGenreId} onChange={(e) => setDramaboxGenreId(e.target.value)} /></label>}
            <label className="playground-field"><span>Page</span><input type="number" min="1" value={dramaboxPage} onChange={(e) => setDramaboxPage(e.target.value)} /></label>
          </div>
        )}
        {(endpointId === "reelshortSeries" || endpointId === "reelshortStream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>ReelShort book_id</span><input value={reelshortBookId} onChange={(e) => setReelshortBookId(e.target.value)} /></label>
            {endpointId === "reelshortStream" && <label className="playground-field"><span>Episode or chapter_id</span><input value={episodeId} onChange={(e) => setEpisodeId(e.target.value)} /></label>}
          </div>
        )}
        {(endpointId === "shortmaxSeries" || endpointId === "shortmaxStream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>ShortMax slug</span><input value={shortmaxSlug} onChange={(e) => setShortmaxSlug(e.target.value)} /></label>
            {endpointId === "shortmaxStream" && <label className="playground-field"><span>Episode</span><input type="number" min="1" value={episodeId} onChange={(e) => setEpisodeId(e.target.value)} /></label>}
          </div>
        )}
        {endpointId === "shortmaxCatalog" && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Genre slug (optional)</span><input value={shortmaxGenre} onChange={(e) => setShortmaxGenre(e.target.value)} placeholder="cinta-modern-200056" /></label>
            <label className="playground-field"><span>Page</span><input type="number" min="1" value={dramaboxPage} onChange={(e) => setDramaboxPage(e.target.value)} /></label>
          </div>
        )}
        {(endpointId === "goodshortSeries" || endpointId === "goodshortStream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>GoodShort slug</span><input value={goodshortSlug} onChange={(e) => setGoodshortSlug(e.target.value)} /></label>
            {endpointId === "goodshortStream" && <label className="playground-field"><span>Episode</span><input type="number" min="1" value={episodeId} onChange={(e) => setEpisodeId(e.target.value)} /></label>}
          </div>
        )}
        {(endpointId === "goodshortCatalog" || endpointId === "goodshortSearch") && (
          <div className="playground-field-grid">
            {endpointId === "goodshortCatalog" && <label className="playground-field"><span>Genre slug (optional)</span><input value={goodshortGenre} onChange={(e) => setGoodshortGenre(e.target.value)} placeholder="lakon" /></label>}
            <label className="playground-field"><span>Page</span><input type="number" min="1" value={dramaboxPage} onChange={(e) => setDramaboxPage(e.target.value)} /></label>
          </div>
        )}
        {(endpointId === "netshortSeries" || endpointId === "netshortStream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>NetShort slug</span><input value={netshortSlug} onChange={(e) => setNetshortSlug(e.target.value)} /></label>
            {endpointId === "netshortStream" && <label className="playground-field"><span>Episode</span><input type="number" min="1" value={episodeId} onChange={(e) => setEpisodeId(e.target.value)} /></label>}
          </div>
        )}
        {endpointId === "netshortCatalog" && (
          <label className="playground-field"><span>Genre slug (optional)</span><input value={netshortGenre} onChange={(e) => setNetshortGenre(e.target.value)} placeholder="Balas%20Dendam-1983832036302733324" /></label>
        )}
        {(endpointId === "flickreelsSeries" || endpointId === "flickreelsStream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>FlickReels slug</span><input value={flickreelsSlug} onChange={(e) => setFlickreelsSlug(e.target.value)} /></label>
            {endpointId === "flickreelsStream" && <label className="playground-field"><span>Episode</span><input type="number" min="1" value={episodeId} onChange={(e) => setEpisodeId(e.target.value)} /></label>}
          </div>
        )}
        {endpointId === "flickreelsCatalog" && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Genre path (optional)</span><input value={flickreelsGenre} onChange={(e) => setFlickreelsGenre(e.target.value)} placeholder="romantis/1504" /></label>
            <label className="playground-field"><span>Page</span><input type="number" min="1" value={dramaboxPage} onChange={(e) => setDramaboxPage(e.target.value)} /></label>
          </div>
        )}
        {(endpointId === "pinedramaSeries" || endpointId === "pinedramaStream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>PineDrama slug</span><input value={pinedramaSlug} onChange={(e) => setPinedramaSlug(e.target.value)} /></label>
            {endpointId === "pinedramaStream" && <label className="playground-field"><span>Episode</span><input type="number" min="1" value={episodeId} onChange={(e) => setEpisodeId(e.target.value)} /></label>}
          </div>
        )}
        {(endpointId === "mydramaSeries" || endpointId === "mydramaStream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>MyDrama slug</span><input value={mydramaSlug} onChange={(e) => setMydramaSlug(e.target.value)} /></label>
            {endpointId === "mydramaStream" && <label className="playground-field"><span>Episode</span><input type="number" min="1" value={episodeId} onChange={(e) => setEpisodeId(e.target.value)} /></label>}
          </div>
        )}
        {(endpointId === "series" || endpointId === "stream") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Series slug</span><input value={slug} onChange={(e) => setSlug(e.target.value)} /></label>
            {endpointId === "stream" && <label className="playground-field"><span>Episode ID</span><input value={episodeId} onChange={(e) => setEpisodeId(e.target.value)} maxLength={128} /></label>}
          </div>
        )}
        {endpointId === "book" && (
          <label className="playground-field"><span>Novel slug or numeric ID</span><input value={bookId} onChange={(e) => setBookId(e.target.value)} /></label>
        )}
        {endpointId === "directory" && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Novel slug or Moonpage contentId</span><input value={bookId} onChange={(e) => setBookId(e.target.value)} /></label>
            <label className="playground-field"><span>Moonpage p_id (optional)</span><input value={directoryPid} onChange={(e) => setDirectoryPid(e.target.value)} placeholder="460765910682624000" /></label>
          </div>
        )}
        {(endpointId === "bookChapters" || endpointId === "bookChapter") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Novel slug or Moonpage contentId</span><input value={moonpageContentId} onChange={(e) => setMoonpageContentId(e.target.value)} /></label>
            <label className="playground-field"><span>Moonpage p_id (optional for Melolo/GoodNovel)</span><input value={moonpagePid} onChange={(e) => setMoonpagePid(e.target.value)} /></label>
            {endpointId === "bookChapter" && <label className="playground-field"><span>Chapter ID</span><input value={chapterId} onChange={(e) => setChapterId(e.target.value)} /></label>}
          </div>
        )}
        {endpointId === "appSeries" && (
          <label className="playground-field"><span>Series slug or numeric ID</span><input value={appSeriesId} onChange={(e) => setAppSeriesId(e.target.value)} /></label>
        )}
        {(endpointId === "search" || endpointId === "novelSearch" || endpointId === "mydramaSearch" || endpointId === "pinedramaSearch" || endpointId === "catalog" || endpointId === "foryou" || endpointId === "trending" || endpointId === "latest" || endpointId === "mydramaPopuler" || endpointId === "mydramaEksklusif" || endpointId === "mydramaRank" || endpointId === "mydramaLatest" || endpointId === "mydramaCatalog" || endpointId === "pinedramaPopuler" || endpointId === "pinedramaLatest" || endpointId === "pinedramaCatalog") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Limit</span><input type="number" min="1" max={(endpointId === "search" || endpointId === "novelSearch") ? "30" : endpointId === "foryou" ? "20" : (endpointId === "catalog" || endpointId === "mydramaCatalog" || endpointId === "pinedramaCatalog") ? "100" : "50"} value={limit} onChange={(e) => setLimit(e.target.value)} /></label>
            {(endpointId === "search" || endpointId === "novelSearch" || endpointId === "mydramaSearch" || endpointId === "pinedramaSearch" || endpointId === "mydramaCatalog" || endpointId === "pinedramaCatalog") && <label className="playground-field"><span>Offset</span><input type="number" min="0" max="10000" value={offset} onChange={(e) => setOffset(e.target.value)} /></label>}
            {endpointId === "catalog" && <label className="playground-checkbox"><input type="checkbox" checked={dubbedOnly} onChange={(e) => setDubbedOnly(e.target.checked)} /><span>Dubbed only</span></label>}
          </div>
        )}

        {endpoint.auth && (
          <label className="playground-field">
            <span>Bearer token <small>Saved for this browser session only</small></span>
            <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => updateToken(e.target.value)} placeholder="Paste your API credential" />
          </label>
        )}

        <div className="playground-actions">
          <button type="button" className="button button-primary" onClick={sendRequest} disabled={!ready || loading}>
            {loading ? "Sending request…" : "Send request"} <span aria-hidden="true">↗</span>
          </button>
          {loading && (
            <button type="button" className="button button-quiet" onClick={cancelRequest}>Cancel</button>
          )}
          <button type="button" className="button button-quiet" onClick={() => copyText("curl", curlCommand)}>
            {copied === "curl" ? "Copied cURL ✓" : "Copy cURL"}
          </button>
          <button type="button" className="button button-quiet" onClick={() => { if (videoUrl.startsWith("blob:")) URL.revokeObjectURL(videoUrl); setVideoUrl(""); setHlsUrl(""); setHlsQualities({}); setSubtitleUrl(""); setResult(""); setError(""); setStatus(null); setDuration(null); setResponseBytes(null); setRequestUrl(""); }}>
            Clear output
          </button>
          {!ready && <span className="playground-validation">Enter valid parameters to continue.</span>}
        </div>
      </div>

      <div className="playground-response" aria-live="polite">
        <div className="playground-response-head">
          <div className="ref-tabs">
            <button type="button" className={responseTab === "response" ? "active" : undefined} onClick={() => setResponseTab("response")}>
              Response
            </button>
            <button type="button" className={responseTab === "curl" ? "active" : undefined} onClick={() => setResponseTab("curl")}>
              cURL
            </button>
          </div>
          <div className="ref-response-meta">
            {status !== null && <span className={status >= 200 && status < 300 ? "response-success" : "response-error"}>{status}</span>}
            {duration !== null && <span>{duration} ms</span>}
            {responseBytes !== null && <span>{(responseBytes / 1024).toFixed(1)} KB</span>}
            {responseTab === "response" && result && (
              <button type="button" className="ref-mini-btn" onClick={() => copyText("json", result)}>
                {copied === "json" ? "Copied ✓" : "Copy JSON"}
              </button>
            )}
            {responseTab === "curl" && (
              <button type="button" className="ref-mini-btn" onClick={() => copyText("curl", curlCommand)}>
                {copied === "curl" ? "Copied ✓" : "Copy cURL"}
              </button>
            )}
          </div>
        </div>

        {responseTab === "curl" ? (
          <pre className="code-block" style={{ margin: 0, borderRadius: 0, border: "none" }}>{curlCommand}</pre>
        ) : (
          <>
            {requestUrl && <code className="playground-response-url">{requestUrl}</code>}
            {videoUrl && (
              <div className="ref-video-wrap">
                <video controls autoPlay playsInline src={videoUrl} style={{ maxHeight: "460px", maxWidth: "100%", borderRadius: "8px" }} />
              </div>
            )}
            {hlsUrl && (
              <div className="ref-video-wrap">
                {Object.keys(hlsQualities).length > 1 && (
                  <div className="ref-quality-bar">
                    <span>Quality:</span>
                    {Object.entries(hlsQualities).map(([label, url]) => (
                      <button
                        key={label}
                        type="button"
                        className={activeQuality === label ? "active" : undefined}
                        onClick={() => { setActiveQuality(label); setHlsUrl(url); }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <video ref={hlsVideoRef} controls autoPlay playsInline crossOrigin="anonymous" style={{ maxHeight: "460px", maxWidth: "100%", borderRadius: "8px" }}>
                  {subtitleUrl && <track kind="subtitles" src={subtitleUrl} srcLang={language} label={language.toUpperCase()} default />}
                </video>
              </div>
            )}
            {loading && <div className="ref-loading-bar">Fetching live response from API…</div>}
            {error && <div className="playground-error">{error}</div>}
            {result ? (
              <pre className="code-block" style={{ margin: 0, borderRadius: 0, border: "none", maxHeight: "460px", overflow: "auto" }}>{result}</pre>
            ) : !loading && !error && (
              <div className="ref-empty-response">Click <strong>Send request</strong> above to inspect the live response, or switch to the <strong>cURL</strong> tab to copy the command.</div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
