# Melolo API

The Melolo integration provides catalog discovery, search, series and episode
metadata, book metadata, app player metadata, and a video streaming relay.

It wraps catalog-facing and app-facing upstream endpoints observed in
[usermahiro/melolowrapper](https://github.com/usermahiro/melolowrapper).
This is an unofficial integration. Upstream endpoints, availability and
response formats can change without notice.

## Base URL

Production:

```text
https://api.suraweb.tech
```

All service routes are under `/api/v1/melolo`.

## Authentication

Protected service routes require a Bearer credential:

```http
Authorization: Bearer YOUR_API_TOKEN
Accept: application/json
```

The current deployment uses one operator-configured shared credential for
protected service routes. Per-customer API keys, customer-level revocation,
quotas and self-service key management are not implemented. Do not distribute
the administrator bootstrap credential. Separate consumer API keys must be
implemented before enabling untrusted public customer access.

Never put credentials in query strings, source control, browser JavaScript or
mobile application bundles. A trusted server-side integration should hold
credentials until customer-specific keys are available.

## Public API routes

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/melolo/categories` | App categories |
| GET | `/api/v1/melolo/recommend?language=id&limit=10` | Trending and recommended dramas |
| GET | `/api/v1/melolo/search?q=...` | Search app catalog |
| GET | `/api/v1/melolo/catalog?q=...&limit=40&dubbed_only=false` | Discover drama slugs from the public sitemap |
| GET | `/api/v1/melolo/series/{slug}` | Series metadata & episode list |
| GET | `/api/v1/melolo/series/{slug}/episodes/{episode_id}/stream` | Video response; supports HTTP Range |
| GET | `/api/v1/melolo/books/{book_id}` | App book metadata |
| GET | `/api/v1/melolo/books/{book_id}/directory` | App book directory |
| GET | `/api/v1/melolo/app/series/{series_id}` | App player video detail |

## Search parameters

| Parameter | Default | Constraints |
|---|---|---|
| `q` | Required | 1–120 characters |
| `offset` | `0` | Minimum 0; capped at 10,000 |
| `limit` | `10` | Clamped to 1–30 |
| `language` | `en` | Passed to upstream app API |
| `region` | `ID` | Passed to upstream app API |

## Catalog parameters

| Parameter | Default | Constraints |
|---|---|---|
| `q` | None | Optional case-insensitive substring match against the slug |
| `limit` | `40` | Clamped to 1–100 |
| `dubbed_only` | `false` | Best-effort slug-name filter; not verified language classification |

The catalog route extracts slugs from the upstream sitemap. It does not fetch
full series metadata. Use the series endpoints after discovering a slug.

## Series and episodes

Series routes accept an optional `language` query parameter, defaulting to
`id`. Slugs may contain lowercase ASCII letters, digits and hyphens and are
limited to 180 characters.

Example:

```sh
curl -G "https://api.suraweb.tech/api/v1/melolo/series/your-series-slug" \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  --data-urlencode "language=id"
```

## Streaming

The `/stream` endpoint resolves a fresh upstream URL internally and relays the
video body without buffering the entire file. The upstream CDN URL and
upstream Referer are never returned as JSON to the client.

The endpoint forwards HTTP `Range` requests and relays relevant response
headers, including `Content-Range`, `Accept-Ranges`, `Content-Length`,
`ETag`, and `Last-Modified`. This allows compatible players to seek and
resume playback. A valid but unsatisfiable range is relayed as HTTP `416`.

Example playback request:

```sh
curl -i \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  "https://api.suraweb.tech/api/v1/melolo/series/your-series-slug/episodes/123/stream"
```

Example byte-range request:

```sh
curl -i \
  -H "Authorization: Bearer YOUR_API_TOKEN" \
  -H "Range: bytes=0-1048575" \
  "https://api.suraweb.tech/api/v1/melolo/series/your-series-slug/episodes/123/stream"
```

The Nginx site template has a dedicated stream location with proxy buffering
disabled and long read/send timeouts, so large video responses are relayed
progressively instead of being treated like short JSON API calls.

## Identifiers

Series slugs must contain lowercase ASCII letters, digits or hyphens and be
no longer than 180 characters. Book, episode and app series IDs must be
1–128 characters and contain only ASCII letters, digits, hyphens or
underscores.

## Responses and errors

Metadata endpoints relay upstream JSON payloads. Their exact field structure
can change when the upstream service changes. The catalog endpoint returns a
normalized object with `items`, `total` and `sitemap_entries`. The stream
endpoint returns video bytes, not JSON.

| HTTP status | Meaning |
|---|---|
| `200` | Successful JSON response or full stream |
| `206` | Partial video content |
| `400` | Invalid query parameter or identifier |
| `401` | Missing or invalid Bearer credential |
| `404` | Episode or requested content not found |
| `416` | Requested byte range is not satisfiable |
| `502` | Upstream service unavailable or returned an invalid response |

Metadata requests use a bounded upstream timeout and enforce a 4 MiB JSON
response-body cap while reading upstream streams. The sitemap catalog enforces
a separate 32 MiB response-body cap, including chunked responses. Only HTTPS
URLs on the configured Melolo/ByteDance host allowlist are accepted for
playback. Redirect targets are validated independently.

Signed upstream URLs are resolved again for each playback request; the
upstream does not provide a verified expiry timestamp. The streaming relay
intentionally does not impose a short whole-response timeout because long
video playback can exceed metadata request limits.

This integration does not bypass login, paywalls, DRM or other access
controls. Use only content you are authorized to access.
