# Player 360 integration matrix

Each row is one app feature. Endpoints, permissions and sync operations come from the route handlers, Zod schemas and `apps/api/src/services/sync.ts`. Android and ERP screens that are still being built are marked **pending**. The API those screens will call is already on `main`.

Android today calls only auth, `GET /v1/me/context` and `/v1/sync/*` (`ClubViYoApi.kt`). Feature screens in `Player360Root.kt` are placeholders.

Offline behaviour below is the intended contract for those pending screens, plus what the foundation already does. `SyncEngine` currently caches the last config pull as one blob, caches only player upserts from a squad pull, and purges only `players.ids`.

| Feature | Endpoints | Permission | Offline behaviour | Sync operation | Status |
| --- | --- | --- | --- | --- | --- |
| Sign in | `POST /v1/auth/login`, `POST /v1/auth/refresh`, `POST /v1/auth/logout`, `GET /v1/auth/me` | none for login/refresh/logout; Bearer for `/me` | Refresh cookie is persisted. A later login needs the network. | none | Android login works against the live API contract. Screens exist. |
| Forced password change | `POST /v1/auth/change-password` | Bearer | Requires the network. | none | Android screen exists. |
| Club context | `GET /v1/me/context` | any authenticated club member | Cached in Room. `SyncEngine` writes offline policy hours, then evaluates access with the default 72/24 policy. `SessionViewModel.currentOfflineAccess` always passes `last=null`, so the UI treats access as recordings-only. | none | Foundation caches context. Feature UI pending. |
| Config cache | `GET /v1/sync/config?since=` | any authenticated club member | Incremental pull. Phone stores `nextCursor` as the next `since`. | none | Foundation pull exists. Incremental merge is incomplete: the cache is replaced with the latest response body. |
| Squad cache | `GET /v1/sync/squads/:id?since=` | squad in the caller's allowed set | Incremental pull. Only player rows are written to Room today. Training, attendance, fixtures, match squad, availability and injuries are returned by the API and not cached. | none | Foundation pull exists. Feature caches pending. |
| Outbox upload | `POST /v1/sync/transactions` | per item | Recordings stay in the outbox until applied, duplicate, rejected or conflict. Unsent rows are kept when offline windows expire. | batch of 1–100 items | Foundation upload exists. Feature screens do not enqueue yet. |
| Coach dashboard | `GET /v1/coaching/dashboard?squadId=` | `performance.view` | Pending. KPIs are calculated on the server. | none | **pending** Android screen |
| Player registry | `GET /v1/players`, `GET /v1/players/:id`, `GET /v1/players/:id/photo`, squad pull players | `players.view` | Pending. Squad pull already returns player rows without photo bytes. | none | **pending** Android screen |
| Player 360 profile | `GET /v1/players/:id/performance`, `GET /v1/assessments/:id` | `performance.view` | Pending. Injuries in this payload are empty without `medical.view`. | none | **pending** Android screen |
| Attendance | `GET /v1/training`, `GET /v1/training/:id/attendance`, `PUT /v1/training/:id/attendance` | `training.view` to read, `training.edit` to save | Pending. PUT upserts listed players and returns 409 if any `expectedUpdatedAt` mismatches. PUT status is `present`, `absent` or `excused`. | `attendance.upsert` (`training.edit`; status is any string up to 40 characters) | **pending** Android screen |
| Rapid assessment | `POST /v1/assessments`, config pull templates/parameters | `performance.create` | Pending. Template kind is taken from the stored version. | `assessment.submit` | **pending** Android screen |
| Coach evaluation | `POST /v1/assessments` | `performance.create` | Pending. Template kind must be `evaluation`. | `evaluation.submit` | **pending** Android screen |
| Match day events | `GET /v1/fixtures`, `GET /v1/fixtures/:id/squad`, `GET /v1/fixtures/:id/performance-events`, `POST /v1/fixtures/:id/performance-events` | `fixtures.view` to read fixtures/squad; `performance.view` to list events; `performance.create` to record | Pending. If recorders are assigned, only those users may record. | `match.event` | **pending** Android screen |
| Match day undo | `POST /v1/performance-events/:id/reverse` | `performance.edit` | Pending. Undo writes a reversal. A reversal cannot be reversed. | `match.event.reversal` (`performance.edit`) | **pending** Android screen |
| Availability | `PUT /v1/players/:id/availability` | `performance.edit` | Pending. | `availability.upsert` | **pending** Android screen |
| Injuries and updates | `GET /v1/injuries`, `POST /v1/injuries`, `POST /v1/injuries/:id/updates` | list: `injuries.view` plus `medical.view`; create: `injuries.create` plus `medical.edit`; updates: `medical.edit` | Pending. Squad pull returns empty injury lists without `medical.view`. | `injury.upsert` (`medical.edit`) | **pending** Android screen |
| Sports and units | `GET/POST /v1/sports`, `PATCH/DELETE /v1/sports/:id`, same pattern for `/v1/measurement-units` | read: `config.view` or `performance.view` or `performance.administer`; write/edit/delete: matching `config.*` or `performance.administer` | Config pull includes both collections. | none | API ready. **pending** ERP screens |
| Option sets | `GET/POST /v1/option-sets`, `GET/PATCH/DELETE /v1/option-sets/:id`, `POST /v1/option-sets/:id/items`, `PATCH /v1/option-sets/:id/items/:itemId` | same config read/write split. Item writes use `config.edit` or `performance.administer`. | Config pull includes sets and items. | none | API ready. **pending** ERP screens |
| Parameters and templates | `GET/POST /v1/parameters`, `GET/PATCH/DELETE /v1/parameters/:id`, same for `/v1/templates` | same config read/write split. A PATCH with `definition` creates a new immutable version. | Config pull includes current version, min/max and template `definition`. | none | API ready. **pending** ERP screens |
| Performance targets | `GET/POST /v1/performance-targets`, `PATCH/DELETE /v1/performance-targets/:id` | same config read/write split | Not included in the config pull. | none | API ready. **pending** ERP screens |
| Match squad and recorders | `GET/PUT /v1/fixtures/:id/squad`, `GET/PUT /v1/fixtures/:id/recorders` | GET: `fixtures.view`; PUT: `fixtures.edit` or `performance.administer` | Squad pull includes match squad rows. Recorders are not in the pull. | none | API ready. **pending** ERP screens |
| Named registries for coaches | `GET /v1/player-positions`, `/age-groups`, `/venues`, `/competitions`, `/opposition-teams`, `/staff-roles`, `/injury-types` | `config.view` or `players.view` or `squads.view` or `training.view` or `fixtures.view` or `performance.view` | Config pull includes positions, age groups and venues. | none | API ready. Existing ERP registry screens cover named lists. |
| Staff login and squad scope | `POST/PATCH /v1/staff` accepts `userId`. Membership `squadScope` is stored on `memberships`. | staff write: `staff.create` / `staff.edit` | Context returns `squadScope` and filtered squads. | none | **pending**. ERP staff form has no `userId` field. No API sets `squadScope`. |
| Club offline policy | `GET /v1/me/context` reads `offlineNormalHours` / `offlineMedicalHours` from tenant settings | any member for context | Defaults 72 and 24. | none | **pending**. `PATCH /v1/settings/club` cannot set those hours or `timeZone`. |

## Sync transaction permissions

| type | permission | notes |
| --- | --- | --- |
| `attendance.upsert` | `training.edit` | Conflict when `expectedUpdatedAt` or `occurredAt` loses to a newer server row with different status/remarks. |
| `assessment.submit` | `performance.create` | Template kind must be `assessment`. |
| `evaluation.submit` | `performance.create` | Template kind must be `evaluation`. |
| `match.event` | `performance.create` plus recorder check | `parameterVersionId` or `eventCode` required. |
| `match.event.reversal` | `performance.edit` plus recorder check | `reversesClientTransactionId` or `reversesServerId` required. |
| `availability.upsert` | `performance.edit` | |
| `injury.upsert` | `medical.edit` | |

Unknown types are rejected per item. HTTP stays 200.

## Permission split that affects undo

Recording a match event requires `performance.create`. Undo requires `performance.edit`. The `0003_performance_engine.sql` backfill grants create from `training.edit`, `fixtures.edit` or `players.edit`, and grants edit only from `training.edit` or `fixtures.edit`. A membership that can edit players, or a custom grant of `performance.create` without `performance.edit`, can record an event and then receive 403 on undo. Confirmed against a live seeded API.
