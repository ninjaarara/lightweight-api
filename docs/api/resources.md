# Resources API

All resource routes require `Authorization: Bearer <ADMIN_API_TOKEN>` at the Rust API boundary. In the Admin web application, browser requests use the same-origin Next.js BFF under `/api/admin/resources`; the BFF validates the administrator session and CSRF token for writes, then attaches the server-only Bearer token upstream.

## Endpoints

| Method | Path | Success |
|---|---|---|
| GET | `/api/v1/resources?limit=50&offset=0` | `200 OK`, JSON array |
| POST | `/api/v1/resources` | `201 Created`, created resource |
| PATCH | `/api/v1/resources/{uuid}` | `200 OK`, updated resource |
| DELETE | `/api/v1/resources/{uuid}` | `204 No Content` |

## List resources

`GET /api/v1/resources` supports:

- `limit`: defaults to 50 and is clamped to 1–100.
- `offset`: defaults to 0; negative values are treated as 0.
- `q`: optional, case-insensitive name-prefix filter, up to 160 characters. The characters `%`, `_`, and backslash are rejected so callers cannot accidentally turn the prefix filter into a wildcard scan.
- `sort_by`: `created_at` (default) or `name`.
- `sort_order`: `desc` (default) or `asc`.

The response is a JSON array. Sorting always adds `id` in the selected sort direction as a deterministic tie-breaker. Each item contains `id`, `name`, `data`, `created_at`, and `updated_at`. This starter currently returns an array rather than a `data/meta/total` envelope.

Example:

```sh
curl -sS \
  -H "Authorization: Bearer $ADMIN_API_TOKEN" \
  "http://127.0.0.1:8080/api/v1/resources?limit=25&offset=0&q=prod&sort_by=name&sort_order=asc"
```

## Create a resource

Request body:

```json
{
  "name": "example",
  "data": {
    "environment": "development"
  }
}
```

- `name` is required, trimmed, and must contain 1–160 characters.
- `data` is an arbitrary JSON value; it defaults to an empty object when omitted.
- The server rejects request bodies larger than 1 MiB.

## Update a resource

`PATCH` accepts either or both fields:

```json
{
  "name": "renamed-example",
  "data": {
    "environment": "production"
  }
}
```

A missing field is left unchanged. At least one recognized field must be supplied; an empty patch returns `400 Bad Request`. The resource identifier must be a UUID. A missing resource returns `404 Not Found`.

## Delete a resource

A successful delete returns `204 No Content`. A resource that does not exist returns `404 Not Found`.

## Error responses

API errors use a JSON object with a single `error` string, for example:

```json
{
  "error": "resource not found"
}
```

Common status codes:

- `400 Bad Request`: invalid resource input.
- `401 Unauthorized`: missing or invalid Bearer token.
- `404 Not Found`: resource does not exist.
- `413 Payload Too Large`: request body exceeds the 1 MiB limit.
- `500 Internal Server Error`: database or audit operation failed.

Resource create, update, and delete operations write administrator audit events in the same PostgreSQL transaction as the resource mutation. If the audit insert fails, the resource change is rolled back as well.

## Scope and production considerations

The resource is a generic starter entity, not a domain model. Add tenant scoping, ownership checks, domain-specific validation and RBAC before multi-tenant use. Offset pagination is appropriate for small collections; consider cursor pagination and indexed sort keys for large datasets.
