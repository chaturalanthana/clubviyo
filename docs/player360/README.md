# Player 360 documentation

These files describe the ClubViYo Player 360 Android app and the club configuration API on `main` after the planned feature, hardening and polish merges (PRs 5–9 and 11–14).

| File | Contents |
| --- | --- |
| [openapi.yaml](./openapi.yaml) | OpenAPI 3.0 for the endpoints the Android app calls, the coaching and recording endpoints, and the configuration endpoints. |
| [integration-matrix.md](./integration-matrix.md) | Each app feature mapped to endpoints, permission, offline behaviour and sync operation. |
| [setup.md](./setup.md) | Local API, ERP and Android setup with seeded data. Only steps that succeeded on the docs machine are listed as working. |
| [known-limitations.md](./known-limitations.md) | Confirmed bugs, contract gaps, and what has not been tested. |

ERP configuration screens and the Android screens (dashboard, attendance, registry, assessments, match day, profile) are on `main`. These docs describe the API contract and behaviour, not screen layout.

Shapes, permissions and errors in the OpenAPI file were taken from the route handlers and Zod schemas in `apps/api` and `packages/shared`, then checked against a seeded local API.
