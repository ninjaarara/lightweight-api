# Melolo API integration

This module wraps the catalog-facing and app-facing Melolo endpoints observed
in [usermahiro/melolowrapper](https://github.com/usermahiro/melolowrapper).
It is an unofficial integration; upstream endpoints and response formats can
change without notice.

All routes require `Authorization: Bearer $ADMIN_API_TOKEN`. Never expose
this administrative token in browser JavaScript. Put a trusted backend/BFF
between public clients and this API.

## Public API routes

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/melolo/categories` | App categories |
| GET | `/api/v1/melolo/search?q=...` | Search app catalog |
| GET | `/api/v1/melolo/catalog?q=...&limit=40&dubbed_only=true` | Discover drama slugs from public sitemap |
| GET | `/api/v1/melolo/series/{slug}` | Series metadata |
| GET | `/api/v1/melolo/series/{slug}/episodes` | Episode list |
| GET | `/api/v1/melolo/series/{slug}/episodes/{episode_id}/stream` | Direct video response; supports HTTP Range |
| GET | `/api/v1/melolo/books/{book_id}` | App book metadata |
| GET | `/api/v1/melolo/books/{book_id}/directory` | App book directory |
| GET | `/api/v1/melolo/app/series/{series_id}` | App player video detail |

## Streaming

The `/stream` endpoint is the only public playback endpoint. It resolves a
fresh upstream URL internally and relays the video body without buffering the
entire file. The upstream CDN URL and upstream Referer are never returned as
JSON to the client.

The endpoint forwards HTTP `Range` requests and relays relevant response
headers, including `Content-Range`, `Accept-Ranges`, `Content-Length`,
`ETag`, and `Last-Modified`. This allows compatible players to seek and
resume playback. A valid but unsatisfiable range is relayed as HTTP `416`.

The Nginx site templates have a dedicated stream location with proxy buffering disabled and a long read/send timeout, so large video responses are relayed progressively instead of being treated like short JSON API calls.

Example metadata request:

```sh
curl -H "Authorization: Bearer $ADMIN_API_TOKEN" \
  "http://127.0.0.1:8080/api/v1/melolo/series/your-series-slug/episodes"
```

Example playback request:

```sh
curl -i -H "Authorization: Bearer $ADMIN_API_TOKEN" \
  "http://127.0.0.1:8080/api/v1/melolo/series/your-series-slug/episodes/123/stream"
```

Example byte-range request:

```sh
curl -i -H "Authorization: Bearer $ADMIN_API_TOKEN" \
  -H "Range: bytes=0-1048575" \
  "http://127.0.0.1:8080/api/v1/melolo/series/your-series-slug/episodes/123/stream"
```

Metadata requests use a bounded upstream timeout and enforce a 4 MiB JSON response-body cap while reading upstream streams. The sitemap catalog enforces a separate 8 MiB response-body cap, including chunked responses. Only HTTPS URLs on the configured Melolo/ByteDance host allowlist are accepted for playback.
Redirect targets are validated independently. Signed upstream URLs are resolved
again for each playback request; the upstream does not provide a verified
expiry timestamp. The streaming relay intentionally does not impose a short
whole-response timeout because long video playback can exceed metadata request limits.

The sitemap catalog discovers slugs only. Its `dubbed_only` filter is a
best-effort slug-name filter, not a guaranteed language classification.
This integration does not bypass login, paywalls, DRM, or other access controls.
Use only content you are authorized to access.
