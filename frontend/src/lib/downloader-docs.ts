export interface DownloaderPlatformDoc {
  slug: string;
  name: string;
  category: string;
  format: string;
  lead: string;
  endpoint: string;
  exampleUrl: string;
  capabilities: string[];
  sampleResponse: string;
}

const BASE = "https://api.suraweb.tech";

export const DOWNLOADER_PLATFORMS: DownloaderPlatformDoc[] = [
  {
    slug: "tiktok",
    name: "TikTok Downloader",
    category: "Short Video & Audio",
    format: "MP4 (No Watermark) + MP3",
    lead: "Extract watermark-free HD/SD MP4 videos, original MP3 audio tracks, and photo slide carousels from public TikTok links.",
    endpoint: "/api/v1/downloader/tiktok",
    exampleUrl: "https://www.tiktok.com/@username/video/7340000000000000000",
    capabilities: [
      "HD & SD MP4 video download without watermark",
      "Original background audio (MP3) extraction",
      "Photo slideshow / image carousel support",
      "Creator profile metadata, duration, and cover thumbnail",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "tiktok",
  "title": "Sample TikTok Video",
  "download_url": "${BASE}/media/tiktok/video-hd.mp4",
  "audio_url": "${BASE}/media/tiktok/audio.mp3"
}`,
  },
  {
    slug: "youtube",
    name: "YouTube Downloader",
    category: "Video & Audio",
    format: "MP4 + M4A / MP3",
    lead: "Retrieve YouTube video metadata, thumbnail previews, and downloadable video or audio stream formats with resolution and file size details.",
    endpoint: "/api/v1/downloader/youtube",
    exampleUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    capabilities: [
      "Multiple video resolutions (360p, 720p, 1080p)",
      "Audio-only stream extraction",
      "Video title, channel name, duration, and thumbnails",
      "Supports standard watch URLs, shorts, and youtu.be short links",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "youtube",
  "title": "Sample YouTube Video",
  "formats": [
    { "quality": "720p", "ext": "mp4", "url": "${BASE}/media/yt/720p.mp4" }
  ]
}`,
  },
  {
    slug: "spotify",
    name: "Spotify Downloader",
    category: "Music & Audio",
    format: "MP3 + Track Metadata",
    lead: "Resolve public Spotify track URLs into complete track metadata (title, artist, cover art, duration) and a direct MP3 audio download link.",
    endpoint: "/api/v1/downloader/spotify",
    exampleUrl: "https://open.spotify.com/track/4e6TmHCC4PRUj75knNplNP",
    capabilities: [
      "Direct full-length MP3 audio download URL",
      "Track title, artist credits, and album cover image",
      "Duration in milliseconds and formatted mm:ss",
      "Supports localized open.spotify.com/intl-*/track/... links",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "spotify",
  "title": "Mangu",
  "artist": "Fourtwnty, Charita Utami",
  "duration": "4:22",
  "download_url": "${BASE}/media/spotify/track.mp3"
}`,
  },
  {
    slug: "twitter",
    name: "Twitter / X Downloader",
    category: "Social Video & Image",
    format: "MP4 Variants + Images",
    lead: "Extract MP4 video variants sorted from highest to lowest bitrate and high-resolution images from public X / Twitter posts.",
    endpoint: "/api/v1/downloader/twitter",
    exampleUrl: "https://x.com/username/status/1800000000000000000",
    capabilities: [
      "Multiple MP4 bitrate variants (HD to SD)",
      "Multi-image tweet gallery support",
      "Supports both x.com and twitter.com links",
      "Includes post caption, author handle, and media dimensions",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "twitter",
  "media": [
    { "type": "video", "quality": "1080p", "url": "${BASE}/media/x/video.mp4" }
  ]
}`,
  },
  {
    slug: "instagram",
    name: "Instagram Downloader",
    category: "Reels, Posts & Stories",
    format: "MP4 + JPG",
    lead: "Download public Instagram Reels, feed videos, single photos, and multi-slide carousel posts with direct media URLs.",
    endpoint: "/api/v1/downloader/instagram",
    exampleUrl: "https://www.instagram.com/reel/C8exampleId/",
    capabilities: [
      "Public Instagram Reels (MP4) with audio",
      "Carousel posts containing mixed photos and videos",
      "High-resolution cover thumbnails and captions",
      "Supports /reel/, /p/, and /tv/ URL formats",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "instagram",
  "items": [
    { "type": "video", "url": "${BASE}/media/ig/reel.mp4" }
  ]
}`,
  },
  {
    slug: "facebook",
    name: "Facebook Downloader",
    category: "Social Video & Reels",
    format: "HD / SD MP4",
    lead: "Extract direct HD and SD MP4 video download links from public Facebook Watch videos, Reels, and share links.",
    endpoint: "/api/v1/downloader/facebook",
    exampleUrl: "https://www.facebook.com/watch/?v=123456789012345",
    capabilities: [
      "HD and SD MP4 video stream selection",
      "Supports fb.watch, /reel/, and /watch/ URLs",
      "Video title and thumbnail preview metadata",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "facebook",
  "hd": "${BASE}/media/fb/video-hd.mp4",
  "sd": "${BASE}/media/fb/video-sd.mp4"
}`,
  },
  {
    slug: "pinterest",
    name: "Pinterest Downloader",
    category: "Images & Video Pins",
    format: "MP4 + Original Image",
    lead: "Resolve Pinterest video pins, idea pins, and high-resolution original images from pin.it or pinterest.com links.",
    endpoint: "/api/v1/downloader/pinterest",
    exampleUrl: "https://www.pinterest.com/pin/123456789012345678/",
    capabilities: [
      "Direct MP4 video pin download",
      "Original full-resolution JPG/PNG pin images",
      "Automatic resolution of short pin.it links",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "pinterest",
  "type": "video",
  "download_url": "${BASE}/media/pin/video.mp4"
}`,
  },
  {
    slug: "threads",
    name: "Threads Downloader",
    category: "Social Media",
    format: "MP4 + High-Res Images",
    lead: "Extract videos and high-resolution photos from public Meta Threads posts (threads.net / threads.com).",
    endpoint: "/api/v1/downloader/threads",
    exampleUrl: "https://www.threads.net/@username/post/C8examplePost",
    capabilities: [
      "Single and multi-item photo/video posts",
      "Direct MP4 video links with audio",
      "Supports threads.net and threads.com domains",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "threads",
  "media": [
    { "type": "video", "url": "${BASE}/media/threads/post.mp4" }
  ]
}`,
  },
  {
    slug: "bluesky",
    name: "Bluesky Downloader",
    category: "Social Media",
    format: "MP4 / HLS + Images",
    lead: "Fetch public Bluesky post videos and attached images directly from bsky.app post URLs.",
    endpoint: "/api/v1/downloader/bluesky",
    exampleUrl: "https://bsky.app/profile/handle.bsky.social/post/3kexample",
    capabilities: [
      "Public Bluesky video & image extraction",
      "Author handle and post text metadata",
      "Clean JSON array of media attachments",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "bluesky",
  "media": [
    { "type": "image", "url": "${BASE}/media/bsky/photo.jpg" }
  ]
}`,
  },
  {
    slug: "douyin",
    name: "Douyin Downloader",
    category: "Short Video",
    format: "MP4 + Audio",
    lead: "Resolve public Douyin short video links and share URLs into clean video metadata and direct download URLs.",
    endpoint: "/api/v1/downloader/douyin",
    exampleUrl: "https://www.douyin.com/video/7340000000000000000",
    capabilities: [
      "Direct MP4 video download links",
      "Supports standard douyin.com and short v.douyin.com share links",
      "Video title, cover image, and creator metadata",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "douyin",
  "title": "Sample Douyin Clip",
  "download_url": "${BASE}/media/douyin/video.mp4"
}`,
  },
  {
    slug: "kuaishou",
    name: "Kuaishou Downloader",
    category: "Short Video",
    format: "MP4",
    lead: "Extract public Kuaishou short video metadata and direct MP4 download streams from standard or short share URLs.",
    endpoint: "/api/v1/downloader/kuaishou",
    exampleUrl: "https://www.kuaishou.com/short-video/3xexampleid",
    capabilities: [
      "Direct MP4 stream extraction",
      "Cover thumbnail and video title metadata",
      "Supports short-video and v.kuaishou.com share links",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "kuaishou",
  "title": "Sample Kuaishou Video",
  "download_url": "${BASE}/media/kuaishou/video.mp4"
}`,
  },
  {
    slug: "capcut",
    name: "CapCut Downloader",
    category: "Templates & Video",
    format: "MP4 Template Video",
    lead: "Resolve public CapCut template links into template metadata and clean MP4 preview/video download URLs.",
    endpoint: "/api/v1/downloader/capcut",
    exampleUrl: "https://www.capcut.com/t/Zs8example/",
    capabilities: [
      "Template title, author, and usage metadata",
      "Clean MP4 video download link",
      "Supports capcut.com/t/ and template detail URLs",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "capcut",
  "title": "Sample CapCut Template",
  "download_url": "${BASE}/media/capcut/template.mp4"
}`,
  },
  {
    slug: "dailymotion",
    name: "Dailymotion Downloader",
    category: "Video Streaming",
    format: "MP4 / HLS",
    lead: "Retrieve Dailymotion video metadata and playable/downloadable video stream variants from public video links.",
    endpoint: "/api/v1/downloader/dailymotion",
    exampleUrl: "https://www.dailymotion.com/video/x8example",
    capabilities: [
      "Multi-resolution video stream URLs",
      "Supports dailymotion.com/video/ and dai.ly short URLs",
      "Video title, duration, and thumbnail preview",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "dailymotion",
  "title": "Sample Dailymotion Video",
  "download_url": "${BASE}/media/dm/video.mp4"
}`,
  },
  {
    slug: "linkedin",
    name: "LinkedIn Downloader",
    category: "Professional Social",
    format: "MP4 + Media",
    lead: "Extract public LinkedIn post videos and media attachments from LinkedIn feed and post share URLs.",
    endpoint: "/api/v1/downloader/linkedin",
    exampleUrl: "https://www.linkedin.com/posts/username_example-activity-1234567890",
    capabilities: [
      "Public LinkedIn post video extraction",
      "Direct MP4 stream URLs",
      "Post title and media preview metadata",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "linkedin",
  "download_url": "${BASE}/media/linkedin/post.mp4"
}`,
  },
  {
    slug: "reddit",
    name: "Reddit Downloader",
    category: "Community Video",
    format: "MP4 (Video + Audio)",
    lead: "Extract direct MP4 video links and post metadata from public Reddit video posts and v.redd.it links.",
    endpoint: "/api/v1/downloader/reddit",
    exampleUrl: "https://www.reddit.com/r/videos/comments/example/sample_post/",
    capabilities: [
      "Direct MP4 video download link",
      "Supports reddit.com/r/.../comments/ and redd.it short links",
      "Subreddit, title, and thumbnail metadata",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "reddit",
  "title": "Sample Reddit Video",
  "download_url": "${BASE}/media/reddit/video.mp4"
}`,
  },
  {
    slug: "snapchat",
    name: "Snapchat Downloader",
    category: "Spotlight & Stories",
    format: "MP4",
    lead: "Download public Snapchat Spotlight videos and public story clips with clean metadata and MP4 URLs.",
    endpoint: "/api/v1/downloader/snapchat",
    exampleUrl: "https://www.snapchat.com/spotlight/W7_EDlXWTBiXAEEniNoMPwAAY",
    capabilities: [
      "Public Snapchat Spotlight MP4 extraction",
      "Creator info and preview thumbnail",
      "Supports snapchat.com/spotlight and t.snapchat.com links",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "snapchat",
  "download_url": "${BASE}/media/snapchat/spotlight.mp4"
}`,
  },
  {
    slug: "soundcloud",
    name: "SoundCloud Downloader",
    category: "Music & Audio",
    format: "MP3 / Audio Stream",
    lead: "Resolve public SoundCloud track URLs into track metadata, artwork, and downloadable audio streams.",
    endpoint: "/api/v1/downloader/soundcloud",
    exampleUrl: "https://soundcloud.com/artist/track-name",
    capabilities: [
      "Direct audio stream / MP3 URL extraction",
      "Track title, artist name, duration, and artwork URL",
      "Supports full soundcloud.com and on.soundcloud.com short links",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "soundcloud",
  "title": "Sample Track",
  "download_url": "${BASE}/media/soundcloud/track.mp3"
}`,
  },
  {
    slug: "terabox",
    name: "Terabox Downloader",
    category: "Cloud File Share",
    format: "Direct File Link",
    lead: "Resolve public Terabox share links into file metadata (filename, size, thumbnail) and direct download URLs.",
    endpoint: "/api/v1/downloader/terabox",
    exampleUrl: "https://teraboxapp.com/s/1exampleShareId",
    capabilities: [
      "Public file name, file size, and preview metadata",
      "Direct file download link resolution",
      "Supports terabox.com, 1024terabox.com, and teraboxapp.com share URLs",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "terabox",
  "filename": "archive.mp4",
  "size": "42.5 MB",
  "download_url": "${BASE}/media/terabox/archive.mp4"
}`,
  },
  {
    slug: "tumblr",
    name: "Tumblr Downloader",
    category: "Blog & Media",
    format: "MP4 + Images",
    lead: "Extract public Tumblr post videos and high-resolution images from tumblr.com post URLs.",
    endpoint: "/api/v1/downloader/tumblr",
    exampleUrl: "https://www.tumblr.com/blogname/740000000000000000",
    capabilities: [
      "Public Tumblr video (MP4) extraction",
      "High-resolution image post URLs",
      "Post title and blog metadata",
    ],
    sampleResponse: `{
  "status": true,
  "platform": "tumblr",
  "download_url": "${BASE}/media/tumblr/media.mp4"
}`,
  },
];

export function getDownloaderPlatform(slug: string): DownloaderPlatformDoc | undefined {
  return DOWNLOADER_PLATFORMS.find((p) => p.slug === slug);
}
