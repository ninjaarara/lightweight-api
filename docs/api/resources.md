# Resources API

All resource endpoints require `Authorization: Bearer <ADMIN_API_TOKEN>`.

- `GET /api/v1/resources?limit=50&offset=0` — list, with limit clamped to 1–100.
- `POST /api/v1/resources` — JSON body: `{"name":"example","data":{}}`.
- `PATCH /api/v1/resources/{uuid}` — partial update of `name` and/or `data`.
- `DELETE /api/v1/resources/{uuid}` — delete; returns 204.

The resource is a generic starter entity, not a domain model. Add tenant scoping and ownership checks before multi-tenant use.
