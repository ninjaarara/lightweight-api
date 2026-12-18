# Private subtitle scraper for Vercel

Deploy this directory as a separate Vercel project. Set `TMDB_API_KEY` and a randomly generated `SUBTITLE_SERVICE_TOKEN` of at least 32 characters as sensitive environment variables. Call `GET /api/subtitles?type=movie&id=550` or add `season` and `episode` for `type=tv`, with `Authorization: Bearer <token>`. This internal response contains upstream subtitle details and must not be exposed to browser clients.

To use it from the movies engine, set `SUBTITLE_SERVICE_URL` to the HTTPS endpoint and set the same `SUBTITLE_SERVICE_TOKEN`. Leave `SUBTITLE_SERVICE_URL` unset to keep local SubSource scraping. The Rust API continues issuing opaque subtitle proxy URLs and performing archive extraction and VTT conversion.

SubSource may reject cloud-provider IPs. Verify real search and title pages from the deployed region before enabling the integration. A ready deployment does not establish upstream availability. In-memory caches are per Vercel function instance and are not durable.
