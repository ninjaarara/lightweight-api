# Resources API

Resource management is an administrator capability, not part of the public product API. The Rust handlers are served only by the loopback-only private Admin listener at `127.0.0.1:8082`, under `/internal/admin/v1/resources`.

Browser clients must use the same-origin Next.js BFF:

| Method | Browser path | Backend upstream |
|---|---|---|
| GET | `/api/admin/resources` | `GET /internal/admin/v1/resources` |
| POST | `/api/admin/resources` | `POST /internal/admin/v1/resources` |
| PATCH | `/api/admin/resources/{uuid}` | `PATCH /internal/admin/v1/resources/{uuid}` |
| DELETE | `/api/admin/resources/{uuid}` | `DELETE /internal/admin/v1/resources/{uuid}` |

The private Rust boundary independently requires both `Authorization: Bearer <ADMIN_API_TOKEN>` and a valid `lapi_session` cookie. Mutating operations additionally require a valid `lapi_csrf` cookie matching the `X-CSRF-Token` header and the stored CSRF digest for the active session. The BFF adds the Bearer token server-side; never expose it to the browser.

## List resources

`GET /internal/admin/v1/resources` supports:

- `limit`: defaults to 50 and is clamped to 1–100.
- `offset`: defaults to 0; negative values are treated as 0.
- `q`: optional, case-insensitive name-prefix filter, up to 160 characters. The characters `%`, `_`, and backslash are rejected.
- `sort_by`: `created_at` (default) or `name`.
- `sort_order`: `desc` (default) or `asc`.

The response is a JSON array. Sorting adds `id` in the selected sort direction as a deterministic tie-breaker. Each item contains `id`, `name`, `data`, `created_at`, and `updated_at`. The current response is an array rather than a `data/meta/total` envelope.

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
- The BFF enforces same-origin and CSRF validation before forwarding.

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

API errors use a JSON object with a single `error` string. Common status codes:

- `400 Bad Request`: invalid resource input.
- `401 Unauthorized`: missing/invalid Bearer token or administrator session.
- `403 Forbidden`: CSRF validation failed.
- `404 Not Found`: resource does not exist.
- `413 Payload Too Large`: request body exceeds the 1 MiB limit.
- `500 Internal Server Error`: database or audit operation failed.

Resource create, update, and delete operations write administrator audit events in the same PostgreSQL transaction as the resource mutation. If the audit insert fails, the resource change is rolled back as well.

## Scope and production considerations

The resource is a generic starter entity, not a domain model. Add tenant scoping, ownership checks, domain-specific validation and RBAC before multi-tenant use. Offset pagination is appropriate for small collections; consider cursor pagination and indexed sort keys for large datasets.
