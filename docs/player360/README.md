# Player 360 documentation

These files describe the ClubViYo Player 360 Android MVP against the API on `main` after the backend-safety, backend-engine, Android-foundation and backend-sync merges.

| File | Contents |
| --- | --- |
| [openapi.yaml](./openapi.yaml) | OpenAPI 3.0 for the endpoints the Android app calls today, the coaching and recording endpoints the planned screens will use, and the configuration endpoints. |
| [integration-matrix.md](./integration-matrix.md) | Each app feature mapped to endpoints, permission, offline behaviour and sync operation. |
| [setup.md](./setup.md) | Local API, ERP and Android setup with seeded data. Only steps that succeeded on the docs machine are listed as working. |
| [known-limitations.md](./known-limitations.md) | Confirmed bugs, report mismatches, and work that is still pending. |

ERP configuration screens and the Android feature screens (dashboard, attendance, registry, assessments, match day, profile) are still being built. Those rows are marked **pending** rather than described as finished UI.

Shapes, permissions and errors in the OpenAPI file were taken from the route handlers and Zod schemas in `apps/api` and `packages/shared`, then checked against a seeded local API.
