# movies

> [!CAUTION]
> **This server executes JavaScript downloaded from third-party streaming sites.** CineSrc, VidFast/VidCore/VidUp, VidLink and Hexa fetch their player's JS/wasm at runtime (VidLink also pulls Go's `wasm_exec.js` from jsDelivr) and run it with `node:vm`. `node:vm` is **not** a security boundary: any of those scripts, if malicious or hijacked, can escape the context and run with the server's full privileges — read `process.env` (your TMDB key), read and write files, open network connections, spawn processes via `Bun.spawn`. Run it only inside a container (`docker compose up -d`) that holds no other secrets, never as root on a host you care about, and never with credentials in its environment beyond the TMDB key.

lightweight self-hosted movie streaming API. scrapes actual m3u8/mp4 stream URLs from ~15 embed providers in parallel (VidSrc/AutoEmbed, CineSrc, VidSpark, VixSrc, VidZee, VidRock, 2Embed, VidNest, Hexa, VidPrime, XPass, VidFast/VidCore/VidUp, VidLink) plus the working [p-stream](https://github.com/movie-web-rip/pstream-providers) sources (LookMovie, HDRezka, FshareTV, Cuevana3; fixes live in `patches/`, dead ones are excluded in `src/pstream.js`), no browser/puppeteer. every stream is checked down to its first media segment before it's returned, and the web player (HLS.js) falls through to the next server automatically. also proxies TMDB for metadata.

outbound requests are pinned to IPv4 (`src/net.js`): several stream hosts bind their tokens to the client IP, and Bun otherwise alternates between IPv4 and IPv6 per connection.

uses bun, nothing else to set up.

## setup

```
cp .env.example .env
```

get a TMDB API key from https://www.themoviedb.org/settings/api and add it to `.env`.

### run directly

```
bun install
bun start
```

### docker

```
docker compose up -d
```

runs on port 3000 by default.

## API

### streaming

- `GET /api/stream/movie/:tmdbId` — scrape movie streams
- `GET /api/stream/tv/:tmdbId/:season/:episode` — scrape TV episode streams
- `GET /api/proxy?url=&headers=` — CORS proxy for playback (rewrites m3u8 segment/key URLs, forwards a stream's required `headers` JSON — a `null` value drops that default header — supports Range for mp4 seeking)
- `GET /api/sources` — list available scraping providers

### TMDB

- `GET /api/search/:type?query=` — search (movie, tv, multi)
- `GET /api/trending/:type/:window` — trending (all/movie/tv, day/week)
- `GET /api/movie/:id` — movie details
- `GET /api/tv/:id` — TV show details
- `GET /api/tv/:id/season/:season` — season episodes

## Lightweight API integration

Start the engine with `TMDB_API_KEY` set in the shell and run `docker compose up -d --build` in this directory. The engine binds to localhost on port 3000. Set `STREAMING_BASE_URL` in the Rust API environment if a different address is needed. The API returns the engine response under `data`; stream URLs may require provider-supplied headers. Keep the engine isolated from other credentials.

Vendored from https://github.com/x8rr/movies at commit 831246f986946146509a1c92c1a19ddb079a1747.

Resolution detection requires FFmpeg. Install it on the host or set `STREAMING_FFMPEG_PATH` to its executable. The service probes streams with a bounded timeout and leaves unknown resolutions empty when probing fails. Provider collection waits for each configured provider up to its timeout, which can make uncached requests slower.

## Linux without Docker

Install Bun and FFmpeg on the Linux host, run `bun install` in this directory, then set `TMDB_API_KEY`, `HOST=127.0.0.1`, and `PORT=3006` before `bun start`. Build the Rust backend on the Linux host with `cargo build --release` and configure `DATABASE_URL`, `ADMIN_API_TOKEN`, and `STREAMING_BASE_URL=http://127.0.0.1:3006`. Build the Next.js frontend on Linux with `npm ci` and `npm run build`; configure the public/internal API URLs and admin token before starting it. Do not copy platform-specific `node_modules` or Windows executables to Linux.

RAR subtitles are decoded in-process with the platform-independent `rar-reader` crate. Encrypted, multi-volume, oversized, or ambiguous archives may still be rejected. Linux runtime and playback must be tested on the actual target server.

Uncached stream responses can return `sources_status: collecting` with sources that have already passed validation. Request the same endpoint again until `sources_status` is `complete`; source numbers may change after deduplication. The playground polls automatically.
