# Melolo API integration

This module wraps the public/catalog-facing Melolo endpoints observed in
[usermahiro/melolowrapper](https://github.com/usermahiro/melolowrapper).
It is an unofficial integration and upstream endpoints can change without notice.

All routes require the same `Authorization: Bearer $ADMIN_API_TOKEN` header
as the starter API. Do not expose this token in browser JavaScript; place a
trusted backend/BFF in front of these endpoints.

## Routes

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/melolo/categories` | App categories |
| GET | `/api/v1/melolo/search?q=...` | Search app catalog |
| GET | `/api/v1/melolo/catalog?q=...&limit=40&dubbed_only=true` | Public sitemap catalog |
| GET | `/api/v1/melolo/series/{slug}?language=id` | Series metadata |
| GET | `/api/v1/melolo/series/{slug}/episodes?language=id` | Episode list |
| GET | `/api/v1/melolo/series/{slug}/episodes/{episode_id}/stream?language=id` | Fresh episode stream URL |
| GET | `/api/v1/melolo/books/{book_id}` | App book metadata |
| GET | `/api/v1/melolo/books/{book_id}/directory` | App book directory |
| GET | `/api/v1/melolo/app/series/{series_id}` | App player video detail |

Example:

```sh
curl -H "Authorization: Bearer $ADMIN_API_TOKEN" \
  "http://127.0.0.1:8080/api/v1/melolo/series/your-series-slug/episodes"

curl -H "Authorization: Bearer $ADMIN_API_TOKEN" \
  "http://127.0.0.1:8080/api/v1/melolo/series/your-series-slug/episodes/123/stream"
```

The stream endpoint returns a CDN URL and the required Melolo Referer. It does
not relay video bytes. URLs may be signed/short-lived; request them immediately
before playback. The upstream does not provide a verified expiry timestamp.

The sitemap catalog only discovers slugs. Its `dubbed_only` filter is a
best-effort slug-name filter, not a guaranteed language classification.
This integration does not bypass login, app signing, paywalls, DRM, or access
controls. Use only content you are authorized to access.
