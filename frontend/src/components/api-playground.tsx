"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import { CodeHighlight } from "./code-highlight";
import { StreamingPlayer, type StreamingSource } from "./streaming-player";
import { IconCheck, IconCopy, IconDownload, IconExternalLink, IconPlay, IconSliders, IconXCircle } from "./icons";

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
  | "Streaming"
  | "Komiku"
  | "KomikIndo"
  | "Komikcast"
  | "Mangaku"
  | "MangaToon"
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
  | "streamingSearch" | "streamingTrending" | "streamingMovie" | "streamingMovieStream" | "streamingTv" | "streamingSeason" | "streamingEpisodeStream" | "streamingSources"
  | "komikuLatest" | "komikuPopular" | "komikuGenres" | "komikuGenre" | "komikuSearch" | "komikuManga" | "komikuChapter"
  | "komikindoLatest" | "komikindoPopular" | "komikindoGenres" | "komikindoGenre" | "komikindoSearch" | "komikindoManga" | "komikindoChapter"
  | "komikcastLatest" | "komikcastPopular" | "komikcastSearch" | "komikcastManga" | "komikcastChapter"
  | "mangakuLatest" | "mangakuIndex" | "mangakuGenres" | "mangakuGenre" | "mangakuSearch" | "mangakuManga" | "mangakuChapter"
  | "mangatoonHot" | "mangatoonNew" | "mangatoonGenres" | "mangatoonGenre" | "mangatoonSearch" | "mangatoonComic" | "mangatoonEpisode"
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
  "Streaming",
  "Komiku",
  "KomikIndo",
  "Komikcast",
  "Mangaku",
  "MangaToon",
  "Downloader",
];

export const PLAYGROUND_ENDPOINTS: PlaygroundEndpoint[] = [
  { id: "streamingSearch", service: "Streaming", label: "Search", method: "GET", path: "/api/v1/streaming/search", auth: true, format: "JSON", hint: "Movies and TV by TMDB ID." },
  { id: "streamingTrending", service: "Streaming", label: "Trending", method: "GET", path: "/api/v1/streaming/trending", auth: true, format: "JSON", hint: "Trending movies and TV — filter by region (Global, ID, US, KR, JP, etc.), type, and time window." },
  { id: "streamingMovie", service: "Streaming", label: "Movie detail", method: "GET", path: "/api/v1/streaming/movie/{id}", auth: true, format: "JSON", hint: "Movies and TV by TMDB ID." },
  { id: "streamingMovieStream", service: "Streaming", label: "Movie streams", method: "GET", path: "/api/v1/streaming/movie/{id}/stream", auth: true, format: "JSON", hint: "Movies and TV by TMDB ID." },
  { id: "streamingTv", service: "Streaming", label: "TV detail", method: "GET", path: "/api/v1/streaming/tv/{id}", auth: true, format: "JSON", hint: "Movies and TV by TMDB ID." },
  { id: "streamingSeason", service: "Streaming", label: "Season episodes", method: "GET", path: "/api/v1/streaming/tv/{id}/season/{season}", auth: true, format: "JSON", hint: "Movies and TV by TMDB ID." },
  { id: "streamingEpisodeStream", service: "Streaming", label: "Episode streams", method: "GET", path: "/api/v1/streaming/tv/{id}/season/{season}/episode/{episode}/stream", auth: true, format: "JSON", hint: "Movies and TV by TMDB ID." },
  { id: "streamingSources", service: "Streaming", label: "Sources", method: "GET", path: "/api/v1/streaming/sources", auth: true, format: "JSON", hint: "Movies and TV by TMDB ID." },
  { id: "identity", service: "Platform", label: "API identity", method: "GET", path: "/api/v1", auth: false, format: "JSON", hint: "Public endpoint. Returns service name, package version and API version." },

  { id: "foryou", service: "Melolo", label: "For You", method: "GET", path: "/api/v1/melolo/foryou", auth: true, format: "JSON", hint: "Retrieve recommended For You dramas with cover, rating, genres and series_endpoint." },
  { id: "trending", service: "Melolo", label: "Trending", method: "GET", path: "/api/v1/melolo/trending", auth: true, format: "JSON", hint: "Retrieve top-ranked trending dramas from Melolo's public ranking page." },
  { id: "latest", service: "Melolo", label: "Latest", method: "GET", path: "/api/v1/melolo/latest", auth: true, format: "JSON", hint: "Retrieve the newest Melolo dramas from the public catalog." },
  { id: "genres", service: "Melolo", label: "Genres", method: "GET", path: "/api/v1/melolo/genres", auth: true, format: "JSON", hint: "Retrieve all 22 Melolo drama & novel genres with localized names." },
  { id: "search", service: "Melolo", label: "Search (Drama)", method: "GET", path: "/api/v1/melolo/search", auth: true, format: "JSON", hint: "Search Melolo dramas by Indonesian or English title." },
  { id: "catalog", service: "Melolo", label: "Catalog", method: "GET", path: "/api/v1/melolo/catalog", auth: true, format: "JSON", hint: "Discover drama slugs from the public Melolo sitemap." },
  { id: "series", service: "Melolo", label: "Series detail", method: "GET", path: "/api/v1/melolo/series/{slug}", auth: true, format: "JSON", hint: "Retrieve series metadata and episode_list (with /stream proxy URLs) for a slug." },
  { id: "stream", service: "Melolo", label: "Episode video stream", method: "GET", path: "/api/v1/melolo/series/{slug}/episodes/{episode_id}/stream", auth: true, format: "MP4", hint: "Stream MP4 video via the API range-enabled media proxy." },
  { id: "novelSearch", service: "Melolo", label: "Novel search & list", method: "GET", path: "/api/v1/melolo/novel", auth: true, format: "Novel", hint: "Search or browse Melolo novels by title or slug (e.g. Cinta Lima Belas Tahun)." },
  { id: "book", service: "Melolo", label: "Novel detail", method: "GET", path: "/api/v1/melolo/novel/{book_id}", auth: true, format: "Novel", hint: "Retrieve novel metadata, genres, rating, and chapter endpoints." },
  { id: "directory", service: "Melolo", label: "Novel directory", method: "GET", path: "/api/v1/melolo/novel/{book_id}/directory", auth: true, format: "Novel", hint: "Retrieve fast chapter directory list for a web novel." },
  { id: "bookChapters", service: "Melolo", label: "Novel all chapters", method: "GET", path: "/api/v1/melolo/novel/{book_id}/chapters", auth: true, format: "Novel", hint: "Retrieve all novel chapters and readable chapter text." },
  { id: "bookChapter", service: "Melolo", label: "Novel single chapter", method: "GET", path: "/api/v1/melolo/novel/{book_id}/chapters/{chapter_id}", auth: true, format: "Novel", hint: "Retrieve a single novel chapter full text." },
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

  { id: "pinedramaPopuler", service: "PineDrama", label: "Populer / For You", method: "GET", path: "/api/v1/pinedrama/populer", auth: true, format: "JSON", hint: "Retrieve Most Popular PineDrama short dramas." },
  { id: "pinedramaLatest", service: "PineDrama", label: "Latest", method: "GET", path: "/api/v1/pinedrama/latest", auth: true, format: "JSON", hint: "Retrieve New Release PineDrama short dramas." },
  { id: "pinedramaSearch", service: "PineDrama", label: "Search", method: "GET", path: "/api/v1/pinedrama/search", auth: true, format: "JSON", hint: "Search 440+ Pine Dramas titles by keyword (e.g. billionaire, heiress)." },
  { id: "pinedramaCatalog", service: "PineDrama", label: "Catalog", method: "GET", path: "/api/v1/pinedrama/catalog", auth: true, format: "JSON", hint: "Browse all 440+ Pine Dramas entries with poster URLs." },
  { id: "pinedramaSeries", service: "PineDrama", label: "Series detail", method: "GET", path: "/api/v1/pinedrama/series/{slug}", auth: true, format: "JSON", hint: "Retrieve drama metadata, total episodes and public preview MP4 links." },
  { id: "pinedramaStream", service: "PineDrama", label: "Episode MP4 stream", method: "GET", path: "/api/v1/pinedrama/series/{slug}/episodes/{episode}/stream", auth: true, format: "MP4", hint: "Play a public MP4 preview episode directly in the Playground." },

  { id: "dramaboxHome", service: "DramaBox", label: "Home / For You", method: "GET", path: "/api/v1/dramabox/home", auth: true, format: "JSON", hint: "Retrieve featured and curated DramaBox short dramas." },
  { id: "dramaboxDubindo", service: "DramaBox", label: "Dub Indo", method: "GET", path: "/api/v1/dramabox/dubindo", auth: true, format: "JSON", hint: "Retrieve Indonesian dubbed (Sulih Suara) dramas from DramaBox." },
  { id: "dramaboxGenres", service: "DramaBox", label: "Genres", method: "GET", path: "/api/v1/dramabox/genres", auth: true, format: "JSON", hint: "Retrieve all 39 DramaBox drama genres with localized names." },
  { id: "dramaboxCatalog", service: "DramaBox", label: "Catalog / Latest", method: "GET", path: "/api/v1/dramabox/catalog", auth: true, format: "JSON", hint: "Browse paginated DramaBox dramas (1,900+ titles) by genre_id and page." },
  { id: "dramaboxSearch", service: "DramaBox", label: "Search", method: "GET", path: "/api/v1/dramabox/search", auth: true, format: "JSON", hint: "Search DramaBox dramas by Indonesian or English title (e.g. Cinta)." },
  { id: "dramaboxSeries", service: "DramaBox", label: "Series detail", method: "GET", path: "/api/v1/dramabox/series/{book_id}", auth: true, format: "JSON", hint: "Retrieve DramaBox metadata, all episodes, and unlocked 720p MP4 links." },
  { id: "dramaboxStream", service: "DramaBox", label: "Episode MP4 stream", method: "GET", path: "/api/v1/dramabox/series/{book_id}/episodes/{episode}/stream", auth: true, format: "MP4", hint: "Play an unlocked 720p MP4 episode from DramaBox directly in the Playground." },

  { id: "reelshortHome", service: "ReelShort", label: "Home / For You", method: "GET", path: "/api/v1/reelshort/home", auth: true, format: "JSON", hint: "Retrieve banners and curated ReelShort drama shelves." },
  { id: "reelshortGenres", service: "ReelShort", label: "Genres", method: "GET", path: "/api/v1/reelshort/genres", auth: true, format: "JSON", hint: "Retrieve 90+ localized ReelShort drama categories and tags." },
  { id: "reelshortSearch", service: "ReelShort", label: "Search", method: "GET", path: "/api/v1/reelshort/search", auth: true, format: "JSON", hint: "Search ReelShort dramas by Indonesian or English title (e.g. Cinta)." },
  { id: "reelshortSeries", service: "ReelShort", label: "Series detail", method: "GET", path: "/api/v1/reelshort/series/{book_id}", auth: true, format: "JSON", hint: "Retrieve ReelShort metadata, all episodes, and free episode counts." },
  { id: "reelshortStream", service: "ReelShort", label: "Episode HLS stream", method: "GET", path: "/api/v1/reelshort/series/{book_id}/episodes/{episode}/stream", auth: true, format: "HLS", hint: "Play a free ReelShort HLS (.m3u8) episode directly in the Playground." },

  { id: "shortmaxHome", service: "ShortMax", label: "Home / For You", method: "GET", path: "/api/v1/shortmax/home", auth: true, format: "JSON", hint: "Retrieve 100+ trending ShortMax short dramas." },
  { id: "shortmaxGenres", service: "ShortMax", label: "Genres", method: "GET", path: "/api/v1/shortmax/genres", auth: true, format: "JSON", hint: "Retrieve 56 localized ShortMax drama genres." },
  { id: "shortmaxCatalog", service: "ShortMax", label: "Catalog / Latest", method: "GET", path: "/api/v1/shortmax/catalog", auth: true, format: "JSON", hint: "Browse paginated ShortMax dramas by optional genre slug and page." },
  { id: "shortmaxSearch", service: "ShortMax", label: "Search", method: "GET", path: "/api/v1/shortmax/search", auth: true, format: "JSON", hint: "Search ShortMax dramas by Indonesian or English title." },
  { id: "shortmaxSeries", service: "ShortMax", label: "Series detail", method: "GET", path: "/api/v1/shortmax/series/{slug}", auth: true, format: "JSON", hint: "Retrieve ShortMax drama metadata, episodes, and unlocked HLS streams." },
  { id: "shortmaxStream", service: "ShortMax", label: "Episode HLS stream", method: "GET", path: "/api/v1/shortmax/series/{slug}/episodes/{episode}/stream", auth: true, format: "HLS", hint: "Play a free ShortMax 480p/720p/1080p HLS (.m3u8) episode with quality switcher." },

  { id: "goodshortHome", service: "GoodShort", label: "Home / For You", method: "GET", path: "/api/v1/goodshort/home", auth: true, format: "JSON", hint: "Retrieve banners and curated GoodShort drama sections." },
  { id: "goodshortGenres", service: "GoodShort", label: "Genres", method: "GET", path: "/api/v1/goodshort/genres", auth: true, format: "JSON", hint: "Retrieve localized GoodShort drama categories." },
  { id: "goodshortCatalog", service: "GoodShort", label: "Catalog / Latest", method: "GET", path: "/api/v1/goodshort/catalog", auth: true, format: "JSON", hint: "Browse 1,700+ paginated GoodShort dramas by genre and page." },
  { id: "goodshortSearch", service: "GoodShort", label: "Search", method: "GET", path: "/api/v1/goodshort/search", auth: true, format: "JSON", hint: "Search GoodShort dramas by Indonesian or English title." },
  { id: "goodshortSeries", service: "GoodShort", label: "Series detail", method: "GET", path: "/api/v1/goodshort/series/{slug}", auth: true, format: "JSON", hint: "Retrieve GoodShort drama metadata, episodes, and public HLS (.m3u8) links." },
  { id: "goodshortStream", service: "GoodShort", label: "Episode HLS stream", method: "GET", path: "/api/v1/goodshort/series/{slug}/episodes/{episode}/stream", auth: true, format: "HLS", hint: "Play a free GoodShort HLS (.m3u8) episode directly in the Playground." },

  { id: "netshortHome", service: "NetShort", label: "Home / For You", method: "GET", path: "/api/v1/netshort/home", auth: true, format: "JSON", hint: "Retrieve trending NetShort vertical microdramas." },
  { id: "netshortGenres", service: "NetShort", label: "Genres", method: "GET", path: "/api/v1/netshort/genres", auth: true, format: "JSON", hint: "Retrieve 33 localized NetShort plot genres." },
  { id: "netshortCatalog", service: "NetShort", label: "Catalog", method: "GET", path: "/api/v1/netshort/catalog", auth: true, format: "JSON", hint: "Browse NetShort dramas by optional genre slug." },
  { id: "netshortSearch", service: "NetShort", label: "Search", method: "GET", path: "/api/v1/netshort/search", auth: true, format: "JSON", hint: "Search NetShort dramas by Indonesian or English title." },
  { id: "netshortSeries", service: "NetShort", label: "Series detail", method: "GET", path: "/api/v1/netshort/series/{slug}", auth: true, format: "JSON", hint: "Retrieve NetShort drama metadata, episodes, and episode 1 MP4 stream." },
  { id: "netshortStream", service: "NetShort", label: "Episode MP4 stream", method: "GET", path: "/api/v1/netshort/series/{slug}/episodes/{episode}/stream", auth: true, format: "MP4", hint: "Play NetShort episode 1 MP4 stream directly in the Playground." },

  { id: "flickreelsHome", service: "FlickReels", label: "Home / For You", method: "GET", path: "/api/v1/flickreels/home", auth: true, format: "JSON", hint: "Retrieve trending FlickReels short dramas." },
  { id: "flickreelsGenres", service: "FlickReels", label: "Genres", method: "GET", path: "/api/v1/flickreels/genres", auth: true, format: "JSON", hint: "Retrieve localized FlickReels genre paths." },
  { id: "flickreelsCatalog", service: "FlickReels", label: "Catalog / Latest", method: "GET", path: "/api/v1/flickreels/catalog", auth: true, format: "JSON", hint: "Browse FlickReels dramas by optional genre path (e.g. romantis/1504) and page." },
  { id: "flickreelsSearch", service: "FlickReels", label: "Search", method: "GET", path: "/api/v1/flickreels/search", auth: true, format: "JSON", hint: "Search FlickReels dramas by title or slug." },
  { id: "flickreelsSeries", service: "FlickReels", label: "Series detail", method: "GET", path: "/api/v1/flickreels/series/{slug}", auth: true, format: "JSON", hint: "Retrieve FlickReels drama metadata and episode list." },
  { id: "flickreelsStream", service: "FlickReels", label: "Episode HLS stream", method: "GET", path: "/api/v1/flickreels/series/{slug}/episodes/{episode}/stream", auth: true, format: "HLS", hint: "Play a free FlickReels HLS (.m3u8) episode directly in the Playground." },

  { id: "komikuLatest", service: "Komiku", label: "Latest comics", method: "GET", path: "/api/v1/komiku/latest", auth: true, format: "JSON", hint: "Browse latest updated Manga, Manhwa, and Manhua." },
  { id: "komikuPopular", service: "Komiku", label: "Popular comics", method: "GET", path: "/api/v1/komiku/popular", auth: true, format: "JSON", hint: "Browse most popular comics with optional type filter." },
  { id: "komikuGenres", service: "Komiku", label: "Genres", method: "GET", path: "/api/v1/komiku/genres", auth: true, format: "JSON", hint: "List 30 supported Komiku comic genres and slugs." },
  { id: "komikuGenre", service: "Komiku", label: "By genre", method: "GET", path: "/api/v1/komiku/genre/{slug}", auth: true, format: "JSON", hint: "Browse comics in a specific genre (e.g. action, isekai, romance)." },
  { id: "komikuSearch", service: "Komiku", label: "Search", method: "GET", path: "/api/v1/komiku/search", auth: true, format: "JSON", hint: "Search Manga, Manhwa, and Manhua titles." },
  { id: "komikuManga", service: "Komiku", label: "Manga detail & chapters", method: "GET", path: "/api/v1/komiku/manga/{slug}", auth: true, format: "JSON", hint: "Retrieve full metadata, synopsis, genres, and complete chapter list." },
  { id: "komikuChapter", service: "Komiku", label: "Chapter images", method: "GET", path: "/api/v1/komiku/chapter/{chapter_slug}", auth: true, format: "JSON", hint: "Retrieve all page image URLs for a comic chapter plus next_chapter link." },

  { id: "komikindoLatest", service: "KomikIndo", label: "Latest comics", method: "GET", path: "/api/v1/komikindo/latest", auth: true, format: "JSON", hint: "Browse latest updated comics (40 per page)." },
  { id: "komikindoPopular", service: "KomikIndo", label: "Popular comics", method: "GET", path: "/api/v1/komikindo/popular", auth: true, format: "JSON", hint: "Browse popular comics with optional type filter." },
  { id: "komikindoGenres", service: "KomikIndo", label: "Genres", method: "GET", path: "/api/v1/komikindo/genres", auth: true, format: "JSON", hint: "List 28 supported KomikIndo comic genres and slugs." },
  { id: "komikindoGenre", service: "KomikIndo", label: "By genre", method: "GET", path: "/api/v1/komikindo/genre/{slug}", auth: true, format: "JSON", hint: "Browse KomikIndo comics in a specific genre (e.g. action, fantasy)." },
  { id: "komikindoSearch", service: "KomikIndo", label: "Search", method: "GET", path: "/api/v1/komikindo/search", auth: true, format: "JSON", hint: "Search Manga, Manhwa, and Manhua titles." },
  { id: "komikindoManga", service: "KomikIndo", label: "Manga detail & chapters", method: "GET", path: "/api/v1/komikindo/manga/{slug}", auth: true, format: "JSON", hint: "Retrieve full metadata, rating, synopsis, genres, and complete chapter list." },
  { id: "komikindoChapter", service: "KomikIndo", label: "Chapter images", method: "GET", path: "/api/v1/komikindo/chapter/{chapter_slug}", auth: true, format: "JSON", hint: "Retrieve all page image URLs plus prev_chapter and next_chapter links." },

  { id: "komikcastLatest", service: "Komikcast", label: "Latest comics", method: "GET", path: "/api/v1/komikcast/latest", auth: true, format: "JSON", hint: "Browse latest updated Manga, Manhwa, and Manhua." },
  { id: "komikcastPopular", service: "Komikcast", label: "Popular comics", method: "GET", path: "/api/v1/komikcast/popular", auth: true, format: "JSON", hint: "Browse most popular comics with type filter." },
  { id: "komikcastSearch", service: "Komikcast", label: "Search", method: "GET", path: "/api/v1/komikcast/search", auth: true, format: "JSON", hint: "Fast JSON search across manga, anime, and novels." },
  { id: "komikcastManga", service: "Komikcast", label: "Manga detail & chapters", method: "GET", path: "/api/v1/komikcast/manga/{slug}", auth: true, format: "JSON", hint: "Retrieve structured series metadata, genres, rating, and chapter list." },
  { id: "komikcastChapter", service: "Komikcast", label: "Chapter images", method: "GET", path: "/api/v1/komikcast/manga/{slug}/chapter/{chapter}", auth: true, format: "JSON", hint: "Retrieve all page image URLs for a Komikcast chapter (e.g. 430.00)." },

  { id: "mangakuLatest", service: "Mangaku", label: "Latest comics", method: "GET", path: "/api/v1/mangaku/latest", auth: true, format: "JSON", hint: "Browse latest updated comics." },
  { id: "mangakuIndex", service: "Mangaku", label: "A–Z Index", method: "GET", path: "/api/v1/mangaku/index/{letter}", auth: true, format: "JSON", hint: "Browse Mangaku comic index by letter (a-z or 0)." },
  { id: "mangakuGenres", service: "Mangaku", label: "Genres", method: "GET", path: "/api/v1/mangaku/genres", auth: true, format: "JSON", hint: "List 20 Indonesian Mangaku comic genres and slugs." },
  { id: "mangakuGenre", service: "Mangaku", label: "By genre", method: "GET", path: "/api/v1/mangaku/genre/{slug}", auth: true, format: "JSON", hint: "Browse Mangaku comics by genre (60 per page, e.g. aksi, fantasi)." },
  { id: "mangakuSearch", service: "Mangaku", label: "Search", method: "GET", path: "/api/v1/mangaku/search", auth: true, format: "JSON", hint: "Search Manga, Manhwa, and Manhua titles." },
  { id: "mangakuManga", service: "Mangaku", label: "Manga detail & chapters", method: "GET", path: "/api/v1/mangaku/manga/{slug}", auth: true, format: "JSON", hint: "Retrieve metadata, author, genres, synopsis, and chapter list." },
  { id: "mangakuChapter", service: "Mangaku", label: "Chapter images", method: "GET", path: "/api/v1/mangaku/manga/{slug}/chapter/{chapter}", auth: true, format: "JSON", hint: "Retrieve all page image URLs plus prev_chapter and next_chapter links." },

  { id: "mangatoonHot", service: "MangaToon", label: "Hot comics", method: "GET", path: "/api/v1/mangatoon/hot", auth: true, format: "JSON", hint: "Browse hot trending comics (supports multi-language)." },
  { id: "mangatoonNew", service: "MangaToon", label: "New comics", method: "GET", path: "/api/v1/mangatoon/new", auth: true, format: "JSON", hint: "Browse newest comic releases." },
  { id: "mangatoonGenres", service: "MangaToon", label: "Genres / Tags", method: "GET", path: "/api/v1/mangatoon/genres", auth: true, format: "JSON", hint: "List MangaToon genre tag IDs (Romance, Fantasy, CEO, Action, etc.)." },
  { id: "mangatoonGenre", service: "MangaToon", label: "By tag_id", method: "GET", path: "/api/v1/mangatoon/genre/{tag_id}", auth: true, format: "JSON", hint: "Browse MangaToon comics by numeric tag_id (e.g. 8 = Romance)." },
  { id: "mangatoonSearch", service: "MangaToon", label: "Search", method: "GET", path: "/api/v1/mangatoon/search", auth: true, format: "JSON", hint: "Search MangaToon comics by keyword." },
  { id: "mangatoonComic", service: "MangaToon", label: "Comic detail & episodes", method: "GET", path: "/api/v1/mangatoon/comic/{content_id}", auth: true, format: "JSON", hint: "Retrieve comic metadata, tags, synopsis, and full episode list." },
  { id: "mangatoonEpisode", service: "MangaToon", label: "Episode images", method: "GET", path: "/api/v1/mangatoon/comic/{content_id}/episodes/{episode_id}", auth: true, format: "JSON", hint: "Retrieve all page image URLs for a public/free MangaToon episode." },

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

type CatalogPreviewItem = {
  id: string;
  title: string;
  cover: string;
  badge?: string;
  meta?: string;
  description?: string;
};

function pickStr(obj: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function toCatalogItem(raw: unknown, idx: number): CatalogPreviewItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const title = pickStr(obj, ["title", "name", "book_name", "series_title", "drama_title", "slug", "platform"]);
  if (!title) return null;

  const rawCover = pickStr(obj, [
    "cover_url",
    "cover",
    "banner_url",
    "poster",
    "poster_url",
    "poster_path",
    "still_path",
    "backdrop_path",
    "thumbnail",
    "thumb",
    "image",
    "book_cover",
    "img",
  ]);
  const isTmdbImage =
    rawCover.startsWith("/") &&
    !rawCover.startsWith("//") &&
    !rawCover.startsWith("/api/") &&
    !rawCover.startsWith("/media/") &&
    /\.(jpg|jpeg|png|webp)$/i.test(rawCover);
  const cover = isTmdbImage
    ? `https://image.tmdb.org/t/p/w500${rawCover}`
    : rawCover.startsWith("http://") ||
        rawCover.startsWith("https://") ||
        (rawCover.startsWith("/") && !rawCover.startsWith("//"))
      ? rawCover
      : "";

  const epCount = obj.episode_count ?? obj.chapter_count ?? obj.total_episodes ?? obj.total_chapters ?? obj.number_of_episodes;
  const epNum = obj.episode_number;
  const rank = obj.rank;
  const latestCh = pickStr(obj, ["latest_chapter", "last_chapter", "duration"]);
  const rawRating = obj.rating ?? obj.vote_average;
  const rating =
    typeof rawRating === "number" && rawRating > 0
      ? rawRating.toFixed(1)
      : rawRating
        ? String(rawRating)
        : "";
  let badge = "";
  if (typeof epNum === "number" && epNum > 0) badge = `Ep ${epNum}`;
  else if (typeof epCount === "number" && epCount > 0) badge = `${epCount} eps`;
  else if (typeof epCount === "string" && epCount.trim()) badge = epCount.trim();
  else if (typeof rank === "number" && rank > 0) badge = `#${rank}`;
  else if (latestCh) badge = latestCh;
  else if (rating && rating !== "null" && rating !== "0") badge = `★ ${rating}`;

  let meta = "";
  if (Array.isArray(obj.genres) && obj.genres.length > 0) {
    const names = obj.genres
      .slice(0, 2)
      .map((g) => (typeof g === "string" ? g : typeof g === "object" && g && "name" in g ? String((g as { name?: unknown }).name ?? "") : ""))
      .filter(Boolean);
    meta = names.join(" · ");
  } else {
    const mediaType = pickStr(obj, ["media_type", "artist", "type", "status", "genre", "category"]);
    const releaseDate = pickStr(obj, ["release_date", "first_air_date", "air_date"]);
    const year = releaseDate ? releaseDate.slice(0, 4) : "";
    meta = [mediaType, year].filter(Boolean).join(" · ") || pickStr(obj, ["slug", "id"]);
  }

  const description = pickStr(obj, ["short_description", "description", "synopsis", "overview", "intro"]);
  const id = String(obj.book_id ?? obj.playlet_id ?? obj.id ?? obj.slug ?? idx);
  return { id, title, cover, badge: badge || undefined, meta: meta || undefined, description: description || undefined };
}

function extractCatalogPreview(parsed: unknown): CatalogPreviewItem[] {
  if (!parsed || typeof parsed !== "object") return [];
  const items: CatalogPreviewItem[] = [];
  const seen = new Set<string>();

  const pushArr = (arr: unknown) => {
    if (!Array.isArray(arr)) return;
    for (let i = 0; i < arr.length && items.length < 12; i++) {
      const mapped = toCatalogItem(arr[i], items.length);
      if (mapped && !seen.has(mapped.title)) {
        seen.add(mapped.title);
        items.push(mapped);
      }
    }
  };

  if (Array.isArray(parsed)) {
    pushArr(parsed);
    return items;
  }

  const root = parsed as Record<string, unknown>;
  for (const key of [
    "featured",
    "items",
    "results",
    "dramas",
    "books",
    "comics",
    "novels",
    "list",
    "banners",
    "recommendations",
    "genres",
    "platforms",
    "data",
  ]) {
    pushArr(root[key]);
  }
  for (const groupKey of ["sections", "shelves", "categories"]) {
    const groups = root[groupKey];
    if (Array.isArray(groups)) {
      for (const sec of groups) {
        if (sec && typeof sec === "object") {
          const s = sec as Record<string, unknown>;
          pushArr(s.items ?? s.dramas ?? s.books ?? s.list ?? s.records);
        }
      }
    }
  }
  if (items.length === 0) {
    const nested = (root.data && typeof root.data === "object" && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : null);
    if (nested) {
      for (const nestedKey of ["results", "episodes", "movies", "tv", "items", "seasons"]) {
        pushArr(nested[nestedKey]);
      }
    }
    if (items.length === 0) {
      const track = nested?.data && typeof nested.data === "object"
        ? (nested.data as Record<string, unknown>).track ?? (nested.data as Record<string, unknown>).metadata
        : nested?.track ?? nested?.metadata;
      const single = toCatalogItem(root, 0) ?? toCatalogItem(nested, 0) ?? toCatalogItem(track, 0);
      if (single && single.cover) items.push(single);
    }
  }
  return items;
}

const LANGUAGE_LABELS: Record<string, string> = {
  id: "Indonesian (id)",
  en: "English (en)",
  es: "Spanish (es)",
  pt: "Portuguese (pt)",
  ja: "Japanese (ja)",
  ko: "Korean (ko)",
  th: "Thai (th)",
  fr: "French (fr)",
  de: "German (de)",
  ar: "Arabic (ar)",
  zh: "Chinese (zh)",
  vi: "Vietnamese (vi)",
};

const TEN_LANGS = ["id", "en", "es", "pt", "ja", "ko", "th", "fr", "de", "zh"];
const ELEVEN_LANGS = ["id", "en", "es", "pt", "ja", "ko", "th", "fr", "de", "ar", "zh"];

const SERVICE_LANGUAGES: Partial<Record<ServiceGroup, string[]>> = {
  DramaBox: TEN_LANGS,
  FlickReels: TEN_LANGS,
  ReelShort: TEN_LANGS,
  ShortMax: ELEVEN_LANGS,
  GoodShort: ELEVEN_LANGS,
  NetShort: ELEVEN_LANGS,
  MyDrama: ELEVEN_LANGS,
  MangaToon: ["id", "en", "es", "pt", "vi", "th", "fr", "ar"],
  Melolo: ["id", "en"],
};

const NO_LANGUAGE_ENDPOINTS = new Set<EndpointId>([
  "identity",
  "directory",
  "bookChapters",
  "bookChapter",
]);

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
  const [streamingId, setStreamingId] = useState("550");
  const [streamingSeason, setStreamingSeason] = useState("1");
  const [streamingEpisode, setStreamingEpisode] = useState("1");
  const [streamingType, setStreamingType] = useState("multi");
  const [streamingRegion, setStreamingRegion] = useState("");
  const [streamingTrendingType, setStreamingTrendingType] = useState("all");
  const [streamingWindow, setStreamingWindow] = useState("day");
  const [komikuType, setKomikuType] = useState("");
  const [komikuGenre, setKomikuGenre] = useState("action");
  const [komikuSlug, setKomikuSlug] = useState("komik-one-piece-indo");
  const [komikuChapterSlug, setKomikuChapterSlug] = useState("one-piece-chapter-1");
  const [komikindoSlug, setKomikindoSlug] = useState("846048-eleceed");
  const [komikindoChapterSlug, setKomikindoChapterSlug] = useState("eleceed-chapter-1");
  const [komikcastSlug, setKomikcastSlug] = useState("eleceed");
  const [komikcastChapter, setKomikcastChapter] = useState("430.00");
  const [mangakuLetter, setMangakuLetter] = useState("a");
  const [mangakuGenre, setMangakuGenre] = useState("aksi");
  const [mangakuSlug, setMangakuSlug] = useState("the-shamans-blade");
  const [mangakuChapter, setMangakuChapter] = useState("01");
  const [mangatoonTagId, setMangatoonTagId] = useState("8");
  const [mangatoonContentId, setMangatoonContentId] = useState("599376");
  const [mangatoonEpisodeId, setMangatoonEpisodeId] = useState("67515");

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState("");
  const [responseTab, setResponseTab] = useState<"preview" | "json" | "curl">("preview");
  const [copied, setCopied] = useState<"" | "json" | "curl" | "url">("");
  const [streamingSources, setStreamingSources] = useState<StreamingSource[]>([]);
  const [sourcesCollecting, setSourcesCollecting] = useState(false);
  const activeStreamingUrl = useRef("");
  const [videoUrl, setVideoUrl] = useState("");
  const [hlsUrl, setHlsUrl] = useState("");
  const [hlsQualities, setHlsQualities] = useState<Record<string, string>>({});
  const [activeQuality, setActiveQuality] = useState("");
  const [subtitleUrl, setSubtitleUrl] = useState("");
  const [iframeUrl, setIframeUrl] = useState("");
  const [comicImages, setComicImages] = useState<{ page: number; url: string }[]>([]);
  const [downloadLinks, setDownloadLinks] = useState<{ label: string; url: string }[]>([]);
  const [catalogItems, setCatalogItems] = useState<CatalogPreviewItem[]>([]);
  const hlsVideoRef = useRef<HTMLVideoElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [responseBytes, setResponseBytes] = useState<number | null>(null);
  const [requestUrl, setRequestUrl] = useState("");
  const [error, setError] = useState("");
  const [playerError, setPlayerError] = useState("");

  const isPlayableUrl = (u: unknown): u is string =>
    typeof u === "string" &&
    (u.startsWith("https://") || u.startsWith("http://") || (u.startsWith("/") && !u.startsWith("//")));

  // Persist bearer token in sessionStorage so refreshes don't wipe it.
  const normalizeStreamingSources = (items: unknown[]): StreamingSource[] => items.flatMap((item: unknown, index: number) => {
                if (!item || typeof item !== "object") return [];
                const source = item as Record<string, unknown>;
                if (!isPlayableUrl(source.url) || typeof source.type !== "string") return [];
                const subtitles = Array.isArray(source.subtitles) ? source.subtitles.flatMap((entry: unknown) => {
                  if (!entry || typeof entry !== "object") return [];
                  const subtitle = entry as Record<string, unknown>;
                  if (!isPlayableUrl(subtitle.url) || typeof subtitle.language !== "string") return [];
                  return [{ url: subtitle.url, language: subtitle.language, label: typeof subtitle.label === "string" ? subtitle.label : subtitle.language, releases: Array.isArray(subtitle.releases) ? subtitle.releases.filter((value: unknown): value is string => typeof value === "string") : [], fps: typeof subtitle.fps === "number" ? subtitle.fps : null, match: typeof subtitle.match === "string" ? subtitle.match : "unknown" }];
                }) : [];
                return [{ provider: typeof source.provider === "string" ? source.provider : `Source ${index + 1}`, type: source.type, url: source.url, quality: typeof source.quality === "string" ? source.quality : null, qualities: Array.isArray(source.qualities) ? source.qualities.filter((q: unknown) => q && typeof q === "object" && typeof (q as { label?: unknown }).label === "string") as StreamingSource["qualities"] : [], subtitles, subtitles_status: typeof source.subtitles_status === "string" ? source.subtitles_status : undefined }];
              });
  useEffect(() => {
    if (!sourcesCollecting || !requestUrl) return;
    let cancelled = false;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const headers = new Headers({ Accept: "application/json" });
        if (token.trim()) headers.set("Authorization", `Bearer ${token.trim()}`);
        const response = await fetch(requestUrl, { headers, cache: "no-store" });
        const payload = await response.json();
        if (cancelled) return;
        if (!response.ok || !Array.isArray(payload?.data?.streams)) throw new Error("poll failed");
        const incoming = normalizeStreamingSources(payload.data.streams);
        setStreamingSources((previous) => {
          const existing = new Map(previous.map((item) => [item.url, item]));
          if (payload.data.sources_status === "collecting") {
            return [...previous, ...incoming.filter((item) => !existing.has(item.url)).map((item, index) => ({ ...item, provider: `Source ${previous.length + index + 1}` }))];
          }
          const next = incoming;
          const active = existing.get(activeStreamingUrl.current);
          if (active && !next.some((item) => item.url === active.url)) next.unshift(active);
          return next;

        });
        setResult(JSON.stringify(payload, null, 2));
        if (payload.data.sources_status !== "collecting") { setSourcesCollecting(false); return; }
      } catch { if (cancelled) return; }
      timer = window.setTimeout(poll, 3000);
    };
    timer = window.setTimeout(poll, 3000);
    return () => { cancelled = true; if (timer !== undefined) window.clearTimeout(timer); };
  // normalizeStreamingSources uses only stable parsing helpers.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourcesCollecting, requestUrl, token]);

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
    setPlayerError("");
    let hls: Hls | null = null;
    let recoveredMedia = false;
    const authBearer = token.trim();
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    if (Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        xhrSetup: (xhr, url) => {
          // Only send Bearer credentials to same-origin /api/v1/* endpoints, never to third-party hosts.
          const isSameOriginApi =
            url.startsWith("/api/v1/") || (origin && url.startsWith(`${origin}/api/v1/`));
          if (isSameOriginApi && authBearer) {
            xhr.setRequestHeader("Authorization", `Bearer ${authBearer}`);
          }
        },
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recoveredMedia) {
          recoveredMedia = true;
          hls?.recoverMediaError();
          return;
        }
        const httpCode = data.response?.code ? ` (HTTP ${data.response.code})` : "";
        setPlayerError(
          `HLS playback failed: ${data.details}${httpCode}. Check that the stream format is supported and accessible.`
        );
      });
      hls.loadSource(hlsUrl);
      hls.attachMedia(video);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = hlsUrl;
    } else {
      setPlayerError("HLS playback is not supported in this browser.");
    }
    return () => {
      if (hls) hls.destroy();
    };
  }, [hlsUrl, token]);

  const endpoint = PLAYGROUND_ENDPOINTS.find((item) => item.id === endpointId) ?? PLAYGROUND_ENDPOINTS[0];
  const activeService = endpoint.service;
  const supportedLanguages = NO_LANGUAGE_ENDPOINTS.has(endpointId)
    ? []
    : (SERVICE_LANGUAGES[endpoint.service] ?? []);
  const supportsLanguage = supportedLanguages.length > 0;
  const effectiveLanguage = supportsLanguage
    ? (supportedLanguages.includes(language) ? language : supportedLanguages[0])
    : "";
  const serviceEndpoints = useMemo(
    () => PLAYGROUND_ENDPOINTS.filter((item) => item.service === activeService),
    [activeService],
  );

  function handleServiceChange(nextService: ServiceGroup) {
    const first = PLAYGROUND_ENDPOINTS.find((item) => item.service === nextService);
    if (first) {
      clearOutput();
      setEndpointId(first.id);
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
    if (endpointId === "streamingSearch") return query.trim().length > 0 && query.trim().length <= 120;
    if (endpoint.service === "Streaming" && endpoint.path.includes("{id}")) return /^[1-9][0-9]*$/.test(streamingId) && /^[0-9]+$/.test(streamingSeason) && /^[1-9][0-9]*$/.test(streamingEpisode);
    if (endpointId === "komikuSearch" || endpointId === "komikindoSearch" || endpointId === "komikcastSearch" || endpointId === "mangakuSearch" || endpointId === "mangatoonSearch") return query.trim().length > 0 && query.trim().length <= 120;
    if (endpointId === "komikuGenre" || endpointId === "komikindoGenre") return /^[a-z0-9-]{1,80}$/.test(komikuGenre.trim());
    if (endpointId === "komikuManga") return /^[A-Za-z0-9._-]{1,220}$/.test(komikuSlug.trim());
    if (endpointId === "komikuChapter") return /^[A-Za-z0-9._-]{1,220}$/.test(komikuChapterSlug.trim());
    if (endpointId === "komikindoManga") return /^[A-Za-z0-9._-]{1,240}$/.test(komikindoSlug.trim());
    if (endpointId === "komikindoChapter") return /^[A-Za-z0-9._-]{1,240}$/.test(komikindoChapterSlug.trim());
    if (endpointId === "komikcastManga") return /^[A-Za-z0-9._-]{1,240}$/.test(komikcastSlug.trim());
    if (endpointId === "komikcastChapter") return /^[A-Za-z0-9._-]{1,240}$/.test(komikcastSlug.trim()) && /^[A-Za-z0-9._-]{1,64}$/.test(komikcastChapter.trim());
    if (endpointId === "mangakuIndex") return /^[a-z0]$/i.test(mangakuLetter.trim());
    if (endpointId === "mangakuGenre") return /^[a-z0-9-]{1,80}$/.test(mangakuGenre.trim());
    if (endpointId === "mangakuManga") return /^[A-Za-z0-9._-]{1,240}$/.test(mangakuSlug.trim());
    if (endpointId === "mangakuChapter") return /^[A-Za-z0-9._-]{1,240}$/.test(mangakuSlug.trim()) && /^[A-Za-z0-9._-]{1,64}$/.test(mangakuChapter.trim());
    if (endpointId === "mangatoonGenre") return /^[0-9]{1,16}$/.test(mangatoonTagId.trim());
    if (endpointId === "mangatoonComic") return /^[0-9]{1,32}$/.test(mangatoonContentId.trim());
    if (endpointId === "mangatoonEpisode") return /^[0-9]{1,32}$/.test(mangatoonContentId.trim()) && /^[0-9]{1,32}$/.test(mangatoonEpisodeId.trim());
    return true;
  }, [streamingId, streamingSeason, streamingEpisode, endpoint.path, endpoint.service, endpointId, slug, episodeId, bookId, directoryPid, moonpageContentId, moonpagePid, chapterId, appSeriesId, mydramaSlug, pinedramaSlug, dramaboxBookId, reelshortBookId, shortmaxSlug, goodshortSlug, netshortSlug, flickreelsSlug, query, limit, offset, mediaUrl, komikuGenre, komikuSlug, komikuChapterSlug, komikindoSlug, komikindoChapterSlug, komikcastSlug, komikcastChapter, mangakuLetter, mangakuGenre, mangakuSlug, mangakuChapter, mangatoonTagId, mangatoonContentId, mangatoonEpisodeId]);

  const builtUrl = useMemo(() => {
    let path = endpoint.path;
    if (endpoint.service === "Streaming") path = path.replace("{id}", streamingId).replace("{season}", streamingSeason).replace("{episode}", streamingEpisode);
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
    if (endpointId === "komikuGenre" || endpointId === "komikindoGenre") path = path.replace("{slug}", encodeURIComponent(komikuGenre.trim()));
    if (endpointId === "komikuManga") path = path.replace("{slug}", encodeURIComponent(komikuSlug.trim()));
    if (endpointId === "komikuChapter") path = path.replace("{chapter_slug}", encodeURIComponent(komikuChapterSlug.trim()));
    if (endpointId === "komikindoManga") path = path.replace("{slug}", encodeURIComponent(komikindoSlug.trim()));
    if (endpointId === "komikindoChapter") path = path.replace("{chapter_slug}", encodeURIComponent(komikindoChapterSlug.trim()));
    if (endpointId === "komikcastManga" || endpointId === "komikcastChapter") path = path.replace("{slug}", encodeURIComponent(komikcastSlug.trim()));
    if (endpointId === "komikcastChapter") path = path.replace("{chapter}", encodeURIComponent(komikcastChapter.trim()));
    if (endpointId === "mangakuIndex") path = path.replace("{letter}", encodeURIComponent(mangakuLetter.trim().toLowerCase()));
    if (endpointId === "mangakuGenre") path = path.replace("{slug}", encodeURIComponent(mangakuGenre.trim()));
    if (endpointId === "mangakuManga" || endpointId === "mangakuChapter") path = path.replace("{slug}", encodeURIComponent(mangakuSlug.trim()));
    if (endpointId === "mangakuChapter") path = path.replace("{chapter}", encodeURIComponent(mangakuChapter.trim()));
    if (endpointId === "mangatoonGenre") path = path.replace("{tag_id}", encodeURIComponent(mangatoonTagId.trim()));
    if (endpointId === "mangatoonComic" || endpointId === "mangatoonEpisode") path = path.replace("{content_id}", encodeURIComponent(mangatoonContentId.trim()));
    if (endpointId === "mangatoonEpisode") path = path.replace("{episode_id}", encodeURIComponent(mangatoonEpisodeId.trim()));

    const params = new URLSearchParams();
    if (endpointId === "streamingSearch") { params.set("q", query.trim()); params.set("type", streamingType); params.set("page", dramaboxPage || "1"); }
    if (endpointId === "streamingTrending") {
      if (streamingRegion.trim()) params.set("region", streamingRegion.trim());
      if (streamingTrendingType !== "all") params.set("type", streamingTrendingType);
      if (streamingWindow !== "day") params.set("window", streamingWindow);
      if (dramaboxPage && dramaboxPage !== "1") params.set("page", dramaboxPage);
    }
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
    if (endpointId === "komikuLatest" || endpointId === "komikuPopular" || endpointId === "komikindoPopular" || endpointId === "komikcastLatest" || endpointId === "komikcastPopular") {
      if (komikuType.trim()) params.set("type", komikuType.trim());
      params.set("page", dramaboxPage || "1");
    }
    if (endpointId === "komikuGenre" || endpointId === "komikindoLatest" || endpointId === "komikindoGenre" || endpointId === "mangakuLatest" || endpointId === "mangakuIndex" || endpointId === "mangakuGenre" || endpointId === "mangatoonHot" || endpointId === "mangatoonNew" || endpointId === "mangatoonGenre") {
      params.set("page", dramaboxPage || "1");
    }
    if (endpointId === "komikuSearch" || endpointId === "komikindoSearch" || endpointId === "komikcastSearch" || endpointId === "mangakuSearch" || endpointId === "mangatoonSearch") {
      params.set("q", query.trim());
      if (endpointId === "komikindoSearch") params.set("page", dramaboxPage || "1");
    }
    if (effectiveLanguage) {
      params.set("language", effectiveLanguage);
    }
    const qs = params.toString();
    return qs ? `${path}?${qs}` : path;
  }, [streamingId, streamingSeason, streamingEpisode, streamingType, streamingRegion, streamingTrendingType, streamingWindow, endpoint, endpointId, effectiveLanguage, slug, mydramaSlug, pinedramaSlug, dramaboxBookId, reelshortBookId, shortmaxSlug, goodshortSlug, netshortSlug, flickreelsSlug, episodeId, bookId, moonpageContentId, chapterId, appSeriesId, query, limit, offset, directoryPid, moonpagePid, dubbedOnly, dramaboxGenreId, dramaboxPage, shortmaxGenre, goodshortGenre, netshortGenre, flickreelsGenre, language, mediaUrl, komikuType, komikuGenre, komikuSlug, komikuChapterSlug, komikindoSlug, komikindoChapterSlug, komikcastSlug, komikcastChapter, mangakuLetter, mangakuGenre, mangakuSlug, mangakuChapter, mangatoonTagId, mangatoonContentId, mangatoonEpisodeId]);

  const curlCommand = useMemo(() => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://api.suraweb.tech";
    const lines = [`curl -sS "${origin}${builtUrl}"`];
    if (endpoint.auth) {
      lines.push(`  -H "Authorization: Bearer ${token.trim() ? token.trim() : "YOUR_API_TOKEN"}"`);
    }
    lines.push(`  -H "Accept: ${endpointId === "stream" ? "video/mp4" : "application/json"}"`);
    return lines.join(" \\\n");
  }, [builtUrl, endpoint.auth, endpointId, token]);

  async function copyText(kind: "json" | "curl" | "url", text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied(""), 1600);
    } catch { /* ignore */ }
  }

  function clearOutput() {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    if (videoUrl.startsWith("blob:")) URL.revokeObjectURL(videoUrl);
    setVideoUrl("");
    setStreamingSources([]);
    setSourcesCollecting(false);
    setHlsUrl("");
    setIframeUrl("");
    setHlsQualities({});
    setActiveQuality("");
    setSubtitleUrl("");
    setComicImages([]);
    setDownloadLinks([]);
    setCatalogItems([]);
    setResult("");
    setError("");
    setPlayerError("");
    setStatus(null);
    setDuration(null);
    setResponseBytes(null);
    setRequestUrl("");
  }

  function applyPreset(preset: "dramabox" | "komiku" | "spotify" | "novel") {
    clearOutput();
    if (preset === "dramabox") {
      setEndpointId("dramaboxStream");
      setDramaboxBookId("41000119953");
      setEpisodeId("1");
    } else if (preset === "komiku") {
      setEndpointId("komikuChapter");
      setKomikuChapterSlug("one-piece-chapter-1");
    } else if (preset === "spotify") {
      setEndpointId("downloaderSpotify");
      setMediaUrl("https://open.spotify.com/intl-id/track/4e6TmHCC4PRUj75knNplNP");
    } else if (preset === "novel") {
      setEndpointId("book");
      setBookId("cinta-lima-belas-tahun");
    }
  }

  function cancelRequest() {
    abortRef.current?.abort();
  }

  async function sendRequest() {
    if (!ready || loading) return;
    const path = builtUrl;
    setLoading(true);
    setResponseTab("preview");
    setError("");
    setPlayerError("");
    setResult("");
    if (videoUrl.startsWith("blob:")) URL.revokeObjectURL(videoUrl);
    if (videoUrl) setVideoUrl("");
    setStreamingSources([]);
    setSourcesCollecting(false);
    setHlsUrl("");
    setHlsQualities({});
    setActiveQuality("");
    setSubtitleUrl("");
    setComicImages([]);
    setDownloadLinks([]);
    setCatalogItems([]);
    setStatus(null);
    setDuration(null);
    setResponseBytes(null);
    setRequestUrl(path);
    const started = performance.now();
    const controller = new AbortController();
    abortRef.current = controller;
    const isLongRunning = endpointId === "stream" || endpointId === "directory" || endpointId === "bookChapters" || endpointId === "bookChapter";
    const isStreamingSearch = endpointId === "streamingMovieStream" || endpointId === "streamingEpisodeStream";
    const timeoutMs = isStreamingSearch ? 200000 : isLongRunning ? 120000 : 25000;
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
        try {
          const parsed = JSON.parse(body);
          if (response.ok) {
            if ((endpointId === "streamingMovieStream" || endpointId === "streamingEpisodeStream") && Array.isArray(parsed?.data?.streams)) {
              const sources = normalizeStreamingSources(parsed.data.streams);
              setSourcesCollecting(parsed.data.sources_status === "collecting");
              setStreamingSources(sources);
            }
            // 1. Direct HLS field (MyDrama, ReelShort, ShortMax, GoodShort, FlickReels, etc.)
            if (isPlayableUrl(parsed?.hls_url)) {
              setHlsUrl(parsed.hls_url);
              if (isPlayableUrl(parsed?.subtitle_url)) setSubtitleUrl(parsed.subtitle_url);
              if (parsed?.qualities && typeof parsed.qualities === "object" && !Array.isArray(parsed.qualities)) {
                const qMap: Record<string, string> = {};
                for (const [k, v] of Object.entries(parsed.qualities)) {
                  if (isPlayableUrl(v)) qMap[k] = v;
                }
                if (Object.keys(qMap).length > 1) {
                  setHlsQualities(qMap);
                  const matched =
                    Object.entries(qMap).find(([, v]) => v === parsed.hls_url)?.[0] ??
                    Object.keys(qMap)[0];
                  setActiveQuality(matched);
                }
              }
            } else if (isPlayableUrl(parsed?.video_url)) {
              // 2. Direct MP4/WebM field (PineDrama, DramaBox, NetShort, etc.)
              setVideoUrl(parsed.video_url);
            } else if (Array.isArray(parsed?.streams) && parsed.streams.length > 0) {
              // 3. Normalized streams[] array: [{ type: "hls" | "mp4", url, quality, label }]
              const validStreams = parsed.streams.filter(
                (s: unknown): s is { type?: string; url?: string; quality?: string; label?: string; source_name?: string } =>
                  typeof s === "object" && s !== null && isPlayableUrl((s as { url?: unknown }).url)
              );
              const firstHls = validStreams.find(
                (s: { type?: string; url?: string }) =>
                  s.type?.toLowerCase() === "hls" || (s.url ?? "").toLowerCase().includes(".m3u8")
              );
              const firstMp4 = validStreams.find(
                (s: { type?: string; url?: string }) =>
                  s.type?.toLowerCase() === "mp4" || (s.url ?? "").toLowerCase().includes(".mp4")
              );
              if (firstHls?.url) {
                setHlsUrl(firstHls.url);
                const qMap: Record<string, string> = {};
                validStreams.forEach((s: { quality?: string; label?: string; source_name?: string; url?: string }, idx: number) => {
                  if (!s.url) return;
                  const lbl = s.quality || s.label || s.source_name || `Stream ${idx + 1}`;
                  qMap[lbl] = s.url;
                });
                if (Object.keys(qMap).length > 1) {
                  setHlsQualities(qMap);
                  setActiveQuality(Object.keys(qMap)[0]);
                }
              } else if (firstMp4?.url) {
                setVideoUrl(firstMp4.url);
              }
            } else if (Array.isArray(parsed?.streams) && parsed.streams.length > 0 && parsed.code === 0) {
              // 4. Generic streams array format: { code: 0, streams: [{ url, type, quality }] }
              const streamStreams = parsed.streams.filter(
                (s: unknown): s is { type?: string; url?: string; source_name?: string; quality?: string; proxy_required?: boolean; original_url?: string } =>
                  typeof s === "object" && s !== null && isPlayableUrl((s as { url?: unknown }).url)
              );
              const firstHlsStream = streamStreams.find(
                (s: { type?: string; url?: string }) =>
                  s.type?.toLowerCase() === "hls" || (s.url ?? "").toLowerCase().includes(".m3u8")
              );
              const firstMp4Stream = streamStreams.find(
                (s: { type?: string; url?: string }) =>
                  s.type?.toLowerCase() === "mp4" || (s.url ?? "").toLowerCase().includes(".mp4")
              );
              const firstIframeStream = streamStreams.find(
                (s: { type?: string; url?: string; original_url?: string }) =>
                  s.type?.toLowerCase() === "iframe"
              );
              if (firstHlsStream?.url) {
                setHlsUrl(firstHlsStream.url);
                const qMap: Record<string, string> = {};
                streamStreams.forEach((s: { quality?: string; source_name?: string; url?: string }, idx: number) => {
                  if (!s.url) return;
                  const lbl = s.quality || s.source_name || `Stream ${idx + 1}`;
                  qMap[lbl] = s.url;
                });
                if (Object.keys(qMap).length > 1) {
                  setHlsQualities(qMap);
                  setActiveQuality(Object.keys(qMap)[0]);
                }
              } else if (firstMp4Stream?.url) {
                setVideoUrl(firstMp4Stream.url);
              } else if (firstIframeStream?.url) {
                // For iframe type, use original_url (embed URL) directly
                setIframeUrl(firstIframeStream.original_url || firstIframeStream.url);
              }
            }

            if (Array.isArray(parsed?.images)) {
              const imgs = parsed.images
                .filter((x: unknown): x is { page?: number; url?: string } => typeof x === "object" && x !== null)
                .map((x: { page?: number; url?: string }, i: number) => ({ page: x.page ?? i + 1, url: x.url ?? "" }))
                .filter((x: { url: string }) => isPlayableUrl(x.url));
              if (imgs.length > 0) setComicImages(imgs);
            }

            if (endpoint.service === "Downloader") {
              const links: { label: string; url: string }[] = [];
              if (isPlayableUrl(parsed?.download_url)) {
                links.push({ label: parsed?.title ? `Download ${parsed.title}` : "Direct Download", url: parsed.download_url });
              }
              const spotifyUrl = parsed?.data?.data?.track?.downloadUrl ?? parsed?.data?.data?.metadata?.download;
              if (isPlayableUrl(spotifyUrl)) {
                const trackTitle = parsed?.data?.data?.track?.title ?? "Audio MP3";
                links.push({ label: `Download ${trackTitle}`, url: spotifyUrl });
              }
              if (Array.isArray(parsed?.downloads)) {
                for (const d of parsed.downloads) {
                  if (isPlayableUrl(d?.url)) {
                    links.push({ label: String(d.text ?? d.label ?? "Download"), url: d.url });
                  }
                }
              }
              if (links.length > 0) setDownloadLinks(links);
            }

            const visualItems = extractCatalogPreview(parsed);
            if (visualItems.length > 0) setCatalogItems(visualItems);
          }
          setResult(JSON.stringify(parsed, null, 2));
        } catch {
          setResult(body || "(empty response)");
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
    <section className="st-studio not-prose" id="playground" aria-labelledby="playground-title">
      <div className="st-studio-head">
        <div className="st-studio-title-row">
          <span className="st-studio-badge">LIVE STUDIO</span>
          <h2 id="playground-title">Interactive API Studio</h2>
        </div>
        <span className="playground-live"><i />Connected · API v1</span>
      </div>

      <div className="st-studio-grid">
        <div className="st-studio-builder">
          <div className="st-pane-bar">
            <span className="st-pane-label"><IconSliders size={14} /> Request Builder</span>
            <span className="st-pane-tag">REST / STREAM</span>
          </div>

          <div className="st-builder-body">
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
                <select value={endpointId} onChange={(e) => { clearOutput(); setEndpointId(e.target.value as EndpointId); }}>
                  {serviceEndpoints.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
            </div>

            <div className="st-resolved-wrap">
              <div className="st-resolved-head">
                <span>Resolved Request URL</span>
                <div className="st-resolved-badges">
                  <span className={`ref-format-badge ref-format-${endpoint.format.toLowerCase()}`}>{endpoint.format}</span>
                  <span className="st-auth-pill">{endpoint.auth ? "BEARER AUTH" : "PUBLIC"}</span>
                </div>
              </div>
              <div className="playground-request-line">
                <span className="method-chip method-get">GET</span>
                <code>{builtUrl}</code>
                <button type="button" className="st-icon-btn" onClick={() => copyText("url", builtUrl)} title="Copy URL" aria-label="Copy URL">
                  {copied === "url" ? <IconCheck size={13} /> : <IconCopy size={13} />}
                </button>
              </div>
            </div>
            <p className="playground-hint">{endpoint.hint}</p>

        {supportsLanguage && (
          <label className="playground-field">
            <span>Language</span>
            <select value={effectiveLanguage} onChange={(e) => setLanguage(e.target.value)}>
              {supportedLanguages.map((code) => (
                <option key={code} value={code}>
                  {LANGUAGE_LABELS[code] ?? code}
                </option>
              ))}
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

        {endpoint.service === "Streaming" && endpoint.path.includes("{id}") && <label className="playground-field"><span>TMDB ID</span><input value={streamingId} onChange={(e) => setStreamingId(e.target.value)} /></label>}
        {endpoint.service === "Streaming" && endpoint.path.includes("{season}") && <label className="playground-field"><span>Season</span><input value={streamingSeason} onChange={(e) => setStreamingSeason(e.target.value)} /></label>}
        {endpointId === "streamingEpisodeStream" && <label className="playground-field"><span>Episode</span><input value={streamingEpisode} onChange={(e) => setStreamingEpisode(e.target.value)} /></label>}
        {endpointId === "streamingSearch" && <label className="playground-field"><span>Type</span><select value={streamingType} onChange={(e) => setStreamingType(e.target.value)}><option value="multi">Movies and TV</option><option value="movie">Movie</option><option value="tv">TV</option></select></label>}
        {endpointId === "streamingTrending" && (
          <div className="playground-field-grid">
            <label className="playground-field">
              <span>Region</span>
              <select value={streamingRegion} onChange={(e) => setStreamingRegion(e.target.value)}>
                <option value="">Global (All Regions)</option>
                <option value="ID">Indonesia (ID)</option>
                <option value="US">United States (US)</option>
                <option value="KR">South Korea (KR)</option>
                <option value="JP">Japan (JP)</option>
                <option value="GB">United Kingdom (GB)</option>
                <option value="IN">India (IN)</option>
                <option value="CN">China (CN)</option>
                <option value="TH">Thailand (TH)</option>
                <option value="MY">Malaysia (MY)</option>
                <option value="PH">Philippines (PH)</option>
                <option value="FR">France (FR)</option>
                <option value="DE">Germany (DE)</option>
                <option value="ES">Spain (ES)</option>
              </select>
            </label>
            <label className="playground-field">
              <span>Type</span>
              <select value={streamingTrendingType} onChange={(e) => setStreamingTrendingType(e.target.value)}>
                <option value="all">All (Movies &amp; TV)</option>
                <option value="movie">Movie</option>
                <option value="tv">TV</option>
              </select>
            </label>
            <label className="playground-field">
              <span>Window</span>
              <select value={streamingWindow} onChange={(e) => setStreamingWindow(e.target.value)}>
                <option value="day">Today</option>
                <option value="week">This Week</option>
              </select>
            </label>
          </div>
        )}
        {(endpointId === "komikuLatest" || endpointId === "komikuPopular" || endpointId === "komikindoPopular" || endpointId === "komikcastLatest" || endpointId === "komikcastPopular") && (
          <div className="playground-field-grid">
            <label className="playground-field">
              <span>Comic type</span>
              <select value={komikuType} onChange={(e) => setKomikuType(e.target.value)}>
                <option value="">All (Manga, Manhwa, Manhua)</option>
                <option value="manga">Manga</option>
                <option value="manhwa">Manhwa</option>
                <option value="manhua">Manhua</option>
              </select>
            </label>
            <label className="playground-field"><span>Page</span><input type="number" min="1" value={dramaboxPage} onChange={(e) => setDramaboxPage(e.target.value)} /></label>
          </div>
        )}
        {endpointId === "komikindoLatest" && (
          <label className="playground-field"><span>Page</span><input type="number" min="1" value={dramaboxPage} onChange={(e) => setDramaboxPage(e.target.value)} /></label>
        )}
        {(endpointId === "komikuGenre" || endpointId === "komikindoGenre") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Genre slug</span><input value={komikuGenre} onChange={(e) => setKomikuGenre(e.target.value)} placeholder="action" /></label>
            <label className="playground-field"><span>Page</span><input type="number" min="1" value={dramaboxPage} onChange={(e) => setDramaboxPage(e.target.value)} /></label>
          </div>
        )}
        {endpointId === "komikuManga" && (
          <label className="playground-field"><span>Manga slug</span><input value={komikuSlug} onChange={(e) => setKomikuSlug(e.target.value)} placeholder="komik-one-piece-indo" /></label>
        )}
        {endpointId === "komikuChapter" && (
          <label className="playground-field"><span>Chapter slug</span><input value={komikuChapterSlug} onChange={(e) => setKomikuChapterSlug(e.target.value)} placeholder="one-piece-chapter-1" /></label>
        )}
        {endpointId === "komikindoManga" && (
          <label className="playground-field"><span>Manga slug</span><input value={komikindoSlug} onChange={(e) => setKomikindoSlug(e.target.value)} placeholder="846048-eleceed" /></label>
        )}
        {endpointId === "komikindoChapter" && (
          <label className="playground-field"><span>Chapter slug</span><input value={komikindoChapterSlug} onChange={(e) => setKomikindoChapterSlug(e.target.value)} placeholder="eleceed-chapter-1" /></label>
        )}
        {(endpointId === "komikcastManga" || endpointId === "komikcastChapter") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Manga slug</span><input value={komikcastSlug} onChange={(e) => setKomikcastSlug(e.target.value)} placeholder="eleceed" /></label>
            {endpointId === "komikcastChapter" && <label className="playground-field"><span>Chapter</span><input value={komikcastChapter} onChange={(e) => setKomikcastChapter(e.target.value)} placeholder="430.00" /></label>}
          </div>
        )}
        {endpointId === "mangakuLatest" && (
          <label className="playground-field"><span>Page</span><input type="number" min="1" value={dramaboxPage} onChange={(e) => setDramaboxPage(e.target.value)} /></label>
        )}
        {endpointId === "mangakuIndex" && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Letter (a-z or 0)</span><input value={mangakuLetter} onChange={(e) => setMangakuLetter(e.target.value)} maxLength={1} placeholder="a" /></label>
            <label className="playground-field"><span>Page</span><input type="number" min="1" value={dramaboxPage} onChange={(e) => setDramaboxPage(e.target.value)} /></label>
          </div>
        )}
        {endpointId === "mangakuGenre" && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Genre slug</span><input value={mangakuGenre} onChange={(e) => setMangakuGenre(e.target.value)} placeholder="aksi" /></label>
            <label className="playground-field"><span>Page</span><input type="number" min="1" value={dramaboxPage} onChange={(e) => setDramaboxPage(e.target.value)} /></label>
          </div>
        )}
        {(endpointId === "mangakuManga" || endpointId === "mangakuChapter") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Manga slug</span><input value={mangakuSlug} onChange={(e) => setMangakuSlug(e.target.value)} placeholder="the-shamans-blade" /></label>
            {endpointId === "mangakuChapter" && <label className="playground-field"><span>Chapter</span><input value={mangakuChapter} onChange={(e) => setMangakuChapter(e.target.value)} placeholder="01" /></label>}
          </div>
        )}
        {(endpointId === "mangatoonHot" || endpointId === "mangatoonNew") && (
          <label className="playground-field"><span>Page</span><input type="number" min="1" value={dramaboxPage} onChange={(e) => setDramaboxPage(e.target.value)} /></label>
        )}
        {endpointId === "mangatoonGenre" && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Tag ID</span><input type="number" min="1" value={mangatoonTagId} onChange={(e) => setMangatoonTagId(e.target.value)} placeholder="8" /></label>
            <label className="playground-field"><span>Page</span><input type="number" min="1" value={dramaboxPage} onChange={(e) => setDramaboxPage(e.target.value)} /></label>
          </div>
        )}
        {(endpointId === "mangatoonComic" || endpointId === "mangatoonEpisode") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Content ID</span><input value={mangatoonContentId} onChange={(e) => setMangatoonContentId(e.target.value)} placeholder="599376" /></label>
            {endpointId === "mangatoonEpisode" && <label className="playground-field"><span>Episode ID</span><input value={mangatoonEpisodeId} onChange={(e) => setMangatoonEpisodeId(e.target.value)} placeholder="67515" /></label>}
          </div>
        )}

        {(endpointId === "search" || endpointId === "streamingSearch" || endpointId === "komikuSearch" || endpointId === "komikindoSearch" || endpointId === "komikcastSearch" || endpointId === "mangakuSearch" || endpointId === "mangatoonSearch" || endpointId === "novelSearch" || endpointId === "dramaboxSearch" || endpointId === "reelshortSearch" || endpointId === "shortmaxSearch" || endpointId === "goodshortSearch" || endpointId === "netshortSearch" || endpointId === "flickreelsSearch" || endpointId === "mydramaSearch" || endpointId === "pinedramaSearch" || endpointId === "catalog" || endpointId === "mydramaCatalog" || endpointId === "pinedramaCatalog") && (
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
            <label className="playground-field"><span>Novel slug or book_id</span><input value={bookId} onChange={(e) => setBookId(e.target.value)} /></label>
            <label className="playground-field"><span>Content p_id (optional)</span><input value={directoryPid} onChange={(e) => setDirectoryPid(e.target.value)} placeholder="460765910682624000" /></label>
          </div>
        )}
        {(endpointId === "bookChapters" || endpointId === "bookChapter") && (
          <div className="playground-field-grid">
            <label className="playground-field"><span>Novel slug or book_id</span><input value={moonpageContentId} onChange={(e) => setMoonpageContentId(e.target.value)} /></label>
            <label className="playground-field"><span>Content p_id (optional)</span><input value={moonpagePid} onChange={(e) => setMoonpagePid(e.target.value)} /></label>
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
            <span>Bearer Token <small className="st-saved-note"><IconCheck size={11} /> Saved for session</small></span>
            <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => updateToken(e.target.value)} placeholder="Paste your API credential" />
          </label>
        )}
          </div>

          <div className="st-builder-foot">
            <div className="playground-actions">
              <button type="button" className="button button-primary" onClick={sendRequest} disabled={!ready || loading}>
                <IconPlay size={12} /> {loading ? "Sending…" : "Send Request"}
              </button>
              {loading && (
                <button type="button" className="button button-quiet" onClick={cancelRequest}>
                  <IconXCircle size={14} /> Cancel
                </button>
              )}
              <button type="button" className="button button-quiet" onClick={() => copyText("curl", curlCommand)}>
                {copied === "curl" ? <><IconCheck size={13} /> Copied cURL</> : <><IconCopy size={13} /> Copy cURL</>}
              </button>
              <button type="button" className="st-clear-btn" onClick={clearOutput}>Clear</button>
            </div>
            {!ready && <span className="playground-validation">Enter valid parameters to continue.</span>}
          </div>
        </div>

        <div className="st-studio-response" aria-live="polite">
          <div className="playground-response-head">
            <div className="ref-response-meta">
              {status !== null ? (
                <span className={status >= 200 && status < 300 ? "st-status-ok" : "st-status-err"}>{status} {status >= 200 && status < 300 ? "OK" : "ERR"}</span>
              ) : (
                <span className="st-status-idle">READY</span>
              )}
              {duration !== null && <span>{duration} ms</span>}
              {duration !== null && responseBytes !== null && <span aria-hidden="true" style={{ opacity: 0.45 }}>·</span>}
              {responseBytes !== null && <span>{(responseBytes / 1024).toFixed(1)} KB</span>}
            </div>
            <div className="st-resp-controls">
              <div className="ref-tabs">
                <button type="button" className={responseTab === "preview" ? "active" : undefined} onClick={() => setResponseTab("preview")}>Preview</button>
                <button type="button" className={responseTab === "json" ? "active" : undefined} onClick={() => setResponseTab("json")}>JSON</button>
                <button type="button" className={responseTab === "curl" ? "active" : undefined} onClick={() => setResponseTab("curl")}>cURL</button>
              </div>
              {responseTab === "curl" ? (
                <button type="button" className="ref-mini-btn" onClick={() => copyText("curl", curlCommand)}>
                  {copied === "curl" ? <><IconCheck size={12} /> <span className="ref-copy-label">Copied</span></> : <><IconCopy size={12} /> <span className="ref-copy-label">Copy cURL</span></>}
                </button>
              ) : result ? (
                <button type="button" className="ref-mini-btn" onClick={() => copyText("json", result)}>
                  {copied === "json" ? <><IconCheck size={12} /> <span className="ref-copy-label">Copied</span></> : <><IconCopy size={12} /> <span className="ref-copy-label">Copy JSON</span></>}
                </button>
              ) : null}
            </div>
          </div>

          <div className="st-response-body">
            {responseTab === "curl" ? (
              <CodeHighlight code={curlCommand} language="curl" />
            ) : (
              <>
                {requestUrl && <code className="playground-response-url">{requestUrl}</code>}
                {loading && <div className="ref-loading-bar">Fetching live response from API…</div>}
                {error && <div className="playground-error">{error}</div>}

                {responseTab === "preview" && playerError && (
                  <div className="playground-error" role="alert">{playerError}</div>
                )}

                {responseTab === "preview" && sourcesCollecting && <p className="streaming-player-message">Mencari source tambahan di latar belakang…</p>}
                {responseTab === "preview" && streamingSources.length > 0 && <StreamingPlayer sources={streamingSources} onSourceChange={(url) => { activeStreamingUrl.current = url; }} />}

                {responseTab === "preview" && videoUrl && (
                  <div className="ref-video-wrap">
                    <video
                      controls
                      autoPlay
                      playsInline
                      src={videoUrl}
                      onError={() => setPlayerError("Video failed to load. The upstream media URL may have expired or blocked direct playback.")}
                      style={{ maxHeight: "360px", maxWidth: "100%", borderRadius: "8px" }}
                    />
                  </div>
                )}

                {responseTab === "preview" && hlsUrl && (
                  <div className="ref-video-wrap">
                    {Object.keys(hlsQualities).length > 1 && (
                      <div className="ref-quality-bar">
                        <span>Quality:</span>
                        {Object.entries(hlsQualities).map(([label, url]) => (
                          <button
                            key={label}
                            type="button"
                            className={activeQuality === label ? "active" : undefined}
                            onClick={() => { setPlayerError(""); setActiveQuality(label); setHlsUrl(url); }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                    <video
                      ref={hlsVideoRef}
                      controls
                      autoPlay
                      playsInline
                      onError={() => setPlayerError("HLS video element reported a playback or codec error.")}
                      style={{ maxHeight: "360px", maxWidth: "100%", borderRadius: "8px" }}
                    >
                      {subtitleUrl && <track kind="subtitles" src={subtitleUrl} srcLang={language} label={language.toUpperCase()} default />}
                    </video>
                  </div>
                )}

                {responseTab === "preview" && iframeUrl && (
                  <div className="ref-video-wrap">
                    <div className="ref-iframe-notice">
                      <span>⚠</span> VixSrc blocks iframe embedding. Click below to watch on VixSrc.
                    </div>
                    <iframe
                      src={iframeUrl}
                      allowFullScreen
                      style={{ width: "100%", height: "360px", border: "none", borderRadius: "8px" }}
                    />
                    <a
                      href={iframeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="st-iframe-newtab"
                    >
                      <IconExternalLink size={14} /> Open in new tab (watch on VixSrc)
                    </a>
                  </div>
                )}

                {responseTab === "preview" && downloadLinks.length > 0 && (
                  <div className="st-dl-preview">
                    <div className="st-preview-subhead">Direct Download Links ({downloadLinks.length})</div>
                    <div className="st-dl-buttons">
                      {downloadLinks.slice(0, 6).map((dl, i) => (
                        <a key={`${dl.url}-${i}`} className="st-dl-btn" href={dl.url} target="_blank" rel="noreferrer">
                          <IconDownload size={13} /> {dl.label}
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {responseTab === "preview" && comicImages.length > 0 && (
                  <div className="st-comic-preview">
                    <div className="st-preview-subhead">Chapter Gallery Preview (showing {Math.min(8, comicImages.length)} of {comicImages.length} pages)</div>
                    <div className="st-comic-strip">
                      {comicImages.slice(0, 8).map((img) => (
                        <a key={img.page} href={img.url} target="_blank" rel="noreferrer" className="st-comic-thumb">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={img.url} alt={`Page ${img.page}`} loading="lazy" />
                          <span>P.{img.page}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {responseTab === "preview" && catalogItems.length > 0 && comicImages.length === 0 && !videoUrl && !hlsUrl && (
                  <div className="st-catalog-preview">
                    <div className="st-preview-head-row">
                      <span className="st-preview-subhead">
                        {catalogItems.length === 1 ? "Item Preview" : `Visual Catalog Preview (${catalogItems.length} items)`}
                      </span>
                      <button type="button" className="ref-mini-btn" onClick={() => setResponseTab("json")}>
                        View Raw JSON
                      </button>
                    </div>
                    {catalogItems.length === 1 ? (
                      <div className="st-detail-card">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={catalogItems[0].cover} alt={catalogItems[0].title} />
                        <div className="st-detail-info">
                          <div className="st-detail-title">{catalogItems[0].title}</div>
                          <div className="st-detail-badges">
                            {catalogItems[0].badge && <span className="st-poster-badge">{catalogItems[0].badge}</span>}
                            {catalogItems[0].meta && <span className="st-poster-meta">{catalogItems[0].meta}</span>}
                          </div>
                          {catalogItems[0].description && (
                            <p className="st-detail-desc">{catalogItems[0].description}</p>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="st-catalog-grid">
                        {catalogItems.map((item) => (
                          <div key={`${item.id}-${item.title}`} className="st-poster-card">
                            <div className="st-poster-img-wrap">
                              {item.cover ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img src={item.cover} alt={item.title} loading="lazy" />
                              ) : (
                                <div className="st-poster-fallback" aria-hidden="true">
                                  <span>{item.title.slice(0, 2).toUpperCase()}</span>
                                </div>
                              )}
                              {item.badge && <span className="st-poster-corner">{item.badge}</span>}
                            </div>
                            <div className="st-poster-body">
                              <div className="st-poster-title" title={item.title}>{item.title}</div>
                              {item.meta && <div className="st-poster-sub">{item.meta}</div>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {result ? (
                  (responseTab === "json" || (!videoUrl && !hlsUrl && streamingSources.length === 0 && comicImages.length === 0 && downloadLinks.length === 0 && catalogItems.length === 0)) && (
                    <CodeHighlight code={result} language="json" maxHeight={responseTab === "json" ? "520px" : "420px"} />
                  )
                ) : !loading && !error && (
                  <div className="ref-empty-response">
                    <div className="st-empty-icon" aria-hidden="true">
                      <IconPlay size={18} />
                    </div>
                    <div className="st-empty-title">Ready to send</div>
                    <p className="st-empty-sub">
                      Execute the request or pick a preset below to inspect live JSON, video streams, or comic galleries.
                    </p>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={sendRequest}
                      disabled={!ready || loading}
                    >
                      <IconPlay size={12} /> Run Request
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="st-preset-bar">
            <span className="st-preset-label">Presets:</span>
            <button type="button" className={endpointId === "dramaboxStream" ? "active" : undefined} onClick={() => applyPreset("dramabox")}>DramaBox MP4</button>
            <button type="button" className={endpointId === "komikuChapter" ? "active" : undefined} onClick={() => applyPreset("komiku")}>Komiku Gallery</button>
            <button type="button" className={endpointId === "downloaderSpotify" ? "active" : undefined} onClick={() => applyPreset("spotify")}>Spotify MP3</button>
            <button type="button" className={endpointId === "book" ? "active" : undefined} onClick={() => applyPreset("novel")}>Melolo Novel</button>
          </div>
        </div>
      </div>
    </section>
  );
}
