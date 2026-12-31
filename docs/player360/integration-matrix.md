# Player 360 integration matrix

Each row is one app feature. Endpoints, permissions and sync operations come from the route handlers, Zod schemas, `apps/api/src/services/sync.ts`, and the Android repositories.

Android calls auth, `GET /v1/me/context`, `/v1/sync/*`, the coaching dashboard, fixtures, opposition teams, match squad, recorders, match events and player performance (`ClubViYoApi.kt`). Photos load from `GET /v1/players/:id/photo`.

`SyncEngine` merges incremental config pulls, caches squad collections, and evaluates offline access with the club hours from context.

| Feature | Endpoints | Permission | Offline behaviour | Sync operation | Status |
| --- | --- | --- | --- | --- | --- |
| Sign in | `POST /v1/auth/login`, `POST /v1/auth/refresh`, `POST /v1/auth/logout`, `GET /v1/auth/me` | none for login/refresh/logout; Bearer for `/me` | Refresh cookie is persisted. A later login needs the network. | none | Android and ERP login work against the live API. |
| Forced password change | `POST /v1/auth/change-password` | Bearer | Requires the network. | none | Android screen exists. |
| Club context | `GET /v1/me/context` | any authenticated club member | Cached in Room. Offline windows use `offlinePolicy.normalAccessHours` and `medicalAccessHours` from context, with defaults 72 and 24. After the normal window, cached screens hide data and keep unsent recordings. A clock moved backwards is treated as recordings-only. | none | Used by Android session restore and login. |
| Config cache | `GET /v1/sync/config?since=` | any authenticated club member | Incremental pull. Phone stores `serverTime` as the next `since` and merges upserts into the cached config. | none | Includes sports, units, option sets, parameters, templates, positions, age groups and venues. |
| Squad cache | `GET /v1/sync/squads/:id?since=` | squad in the caller's allowed set | Incremental pull. Players, training, attendance, fixtures, match squad, availability and injuries are cached. Injuries are dropped without medical access. | none | Match events and recorders are not in this pull. |
| Outbox upload | `POST /v1/sync/transactions` | per item | Recordings stay in the outbox until applied, duplicate, rejected or conflict. Unsent rows are kept when offline windows expire. Timeouts and no-network leave rows pending. A failed pull does not stop the upload. See [When a sync request fails](#when-a-sync-request-fails). | batch of 1–100 items | Android feature screens enqueue through the outbox. |
| Coach dashboard | `GET /v1/coaching/dashboard?squadId=`, then `GET /v1/fixtures` and `GET /v1/opposition-teams` | dashboard: `performance.view`; fixtures: `fixtures.view`; opposition teams: `config.view` or `players.view` or `squads.view` or `training.view` or `fixtures.view` or `performance.view` | KPIs are calculated on the server. Upcoming fixtures in the dashboard payload are `{ id, kickoffAt, homeAway, status }` and omit the opponent. After a successful dashboard refresh, the phone loads fixtures and opposition teams and fills `opponentId` and `opponentName` for that squad. If either lookup fails, or the fixture has no opponent, the name stays empty. Cached dashboard data follows the offline window. | none | Android dashboard exists. Available count uses the latest availability code `available`. Injured count uses injury status `open`. Attendance rate counts statuses whose `countsTowardAttendance` is true. |
| Player registry | `GET /v1/players`, `GET /v1/players/:id`, `GET /v1/players/:id/photo`, squad pull players | `players.view` | Squad pull returns player rows without photo bytes. Photos load from the photo endpoint when online and cached access is allowed. | none | Android registry exists. |
| Player 360 profile | `GET /v1/players/:id/performance`, `GET /v1/assessments/:id` | `performance.view` | Profile reads cached player data and performance when the window allows. Injuries in this payload are empty without `medical.view`. | `evaluation.submit` for a coach evaluation | Android profile exists, including evaluation submit. |
| Attendance | `GET /v1/training`, `GET /v1/training/:id/attendance`, `PUT /v1/training/:id/attendance` | `training.view` to read, `training.edit` to save | Android writes Room first, then the outbox. Status choices come from active `attendance_status` items. If that set is empty, the app falls back to `present`, `absent` and `excused`. The session count uses `countsTowardAttendance` from the synced set, and includes unsent marks as unconfirmed. After an upload the phone pulls the affected squads again. | `attendance.upsert` (`training.edit`; active status online, and a deactivated code still in the set on sync) | Android attendance exists. |
| Rapid assessment | `POST /v1/assessments`, config pull templates/parameters | `performance.create` | Uses the cached assessment template and parameter versions. | `assessment.submit` | Android assessment exists. |
| Coach evaluation | `POST /v1/assessments` | `performance.create` | Uses a cached evaluation template. | `evaluation.submit` | Submitted from the Android profile. |
| Match day events | `GET /v1/fixtures`, `GET /v1/fixtures/:id/squad`, `GET /v1/fixtures/:id/performance-events`, `POST /v1/fixtures/:id/performance-events` | `fixtures.view` to read fixtures/squad; `performance.view` to list events; `performance.create` to record | Local events are stored immediately. Opening or refreshing a fixture runs `syncOnce()`, then fetches that fixture's events, recorders and squad and caches them. That fetch is how one recorder sees events recorded by another recorder. The squad pull does not include match events or recorders. If recorders are assigned, only those users may record. Tiles come from the active match template for the squad sport, or else an active match template with no sport. If neither exists, a message is shown and recording is blocked. The server gives every squad the club's sport. | `match.event` | Android match day exists. |
| Match day undo | `POST /v1/performance-events/:id/reverse` | `performance.create` or `performance.edit` | Undo writes a local reversal and enqueues it. A caller with `performance.edit` may reverse any event. A caller with only `performance.create` may reverse an event they recorded. A reversal cannot be reversed. | `match.event.reversal` (same permission split, then the service own-event rule) | Android undo exists. |
| Availability | `PUT /v1/players/:id/availability` | `performance.edit` | Status must be an active `availability_status` code online. Sync also accepts a deactivated code still in the set. | `availability.upsert` | Recorded from the Android profile. |
| Injuries and updates | `GET /v1/injuries`, `POST /v1/injuries`, `POST /v1/injuries/:id/updates` | list: `injuries.view` plus `medical.view`; create and edit: `injuries.create` / `injuries.edit` plus `medical.edit`; updates: `medical.edit` | Squad pull returns empty injury lists without `medical.view`. Status must be an active `injury_status` code online. Sync also accepts a deactivated code still in the set. | `injury.upsert` (`medical.edit`) | Recorded from the Android profile. ERP injury edit loads statuses from `injury_status`. |
| Squads | `GET/POST /v1/squads`, `PATCH /v1/squads/:id` | `squads.view` / `squads.create` / `squads.edit` | Context returns each allowed squad with its `sportId`. | none | A squad always has the club's sport. `sportId` can be left out of a save, and any other sport is rejected with 400. |
| Club sport | `GET /v1/sports`; set with `sportMode` on `PATCH /v1/settings/club` | read: `config.view`, `performance.view`, `performance.administer` or `squads.view`; set: `config.administer` | `GET /v1/sports` and the config pull return one sport, the one in club settings. Sports cannot be added, edited or deleted. | none | ERP Club settings, under Sport mode. |
| Units | `GET/POST /v1/measurement-units`, `PATCH/DELETE /v1/measurement-units/:id` | read: `config.view` or `performance.view` or `performance.administer`; write/edit/delete: matching `config.*` or `performance.administer` | Config pull includes units. | none | ERP screen at `/config/measurement-units`, under Config. Every club has nine default units with `isDefault` true. Changing or deleting one returns 403. A unit the club added is deleted, or made inactive if a parameter version uses it. |
| Option sets | `GET/POST /v1/option-sets`, `GET/PATCH/DELETE /v1/option-sets/:id`, `POST /v1/option-sets/:id/items`, `PATCH /v1/option-sets/:id/items/:itemId` | list also allows `injuries.view`, `injuries.edit` and `medical.view`. Other reads use the config read split. Item writes use `config.edit` or `performance.administer`. | Config pull includes sets and items. | none | No ERP screen. The options of a parameter are entered on the parameter form, which stores them as an option set for that parameter version. Default sets are `attendance_status`, `availability_status` and `injury_status`. `attendance_status` items have `countsTowardAttendance`, set through the API. Changing it resends the set on the next config pull. |
| Parameters and templates | `GET/POST /v1/parameters`, `GET/PATCH/DELETE /v1/parameters/:id`, same for `/v1/templates` | same config read/write split. A PATCH with `definition` creates a new immutable version. | Config pull includes current version, min/max and template `definition`. Scoring method and config are omitted from the pull. | none | ERP screens at `/config/parameters` and `/config/templates`. |
| Performance targets | `GET/POST /v1/performance-targets`, `PATCH/DELETE /v1/performance-targets/:id` | same config read/write split | Not included in the config pull. | none | ERP screen at `/config/performance-targets`. |
| Match squad and recorders | `GET/PUT /v1/fixtures/:id/squad`, `GET/PUT /v1/fixtures/:id/recorders` | GET: `fixtures.view`; PUT: `fixtures.edit` or `performance.administer` | Squad pull includes match squad rows. Recorders are loaded by Match Day from the recorders endpoint. | none | ERP fixture match-squad and recorder setup exists. Recorder rows include `displayName` and `hasAccess`, which is false for a user removed from the club. |
| Named registries for coaches | `GET /v1/player-positions`, `/age-groups`, `/venues`, `/competitions`, `/opposition-teams`, `/staff-roles`, `/injury-types` | `config.view` or `players.view` or `squads.view` or `training.view` or `fixtures.view` or `performance.view` | Config pull includes positions, age groups and venues. | none | Existing ERP registry screens cover named lists. |
| Staff login and squad scope | `POST/PATCH /v1/staff` accepts `userId`. `POST/PATCH /v1/users` accepts `squadScope` `all` or `assigned`. `DELETE /v1/users/:id` removes access and keeps the account when records use it. | staff write: `staff.create` / `staff.edit`; user write: `users.administer` | Context returns `squadScope` and filtered squads. | none | ERP staff form has a login link. ERP user form has squad scope. |
| Club offline policy | `GET /v1/settings/club`, `PATCH /v1/settings/club`, `GET /v1/me/context` | GET settings: `config.view`; PATCH: `config.administer`; context: any member | Defaults 72 and 24. Hours are integers from 1 to 720. Medical hours cannot exceed normal hours. | none | ERP club settings has both hour fields. `timeZone` is returned and cannot be patched. |

## Set up the club's sport

A club has one sport. Do this in the ERP, then sync the phone.

1. In Club settings, choose the sport under Sport mode and save. All squads get this sport.
2. Under Config, Measurement units, add any units the sport needs beyond the defaults.
3. The attendance, availability and injury statuses are ready to use. They can be changed only through the API. Keep `available` if the dashboard available count should still work, and `open` if the injured count should still work.
4. Create parameters. They get the club's sport automatically. The form shows only the fields that fit the value type: unit, minimum and maximum for numbers, and the options for option lists and ratings.
5. Create assessment, evaluation and match templates and add the parameters. They get the club's sport automatically.
6. Create targets if the club uses them. Targets are not synced to the phone.
7. Create a squad, a fixture and, if needed, a match squad and recorders.
8. Sync the phone. Match Day tiles come from the synced match template.

Changing the sport later hides the previous sport's parameters, templates and targets in the ERP lists and removes them from the phone at the next sync. They are kept, and return if the club switches back. Recorded results are not changed.

## When a sync request fails

A sync only counts as successful when the context, config and squad pulls, the upload, and the squad pull after an attendance, availability or injury upload all succeed. Unsent recordings stay in the outbox in every case below.

| Case | What the phone does | What the coach sees |
| --- | --- | --- |
| No connection, or a dropped one | Retries when there is a network. | Nothing. |
| Temporary server error: `408`, `429` or `5xx` | Runs the other pulls and the upload, then retries after 30 seconds with growing delays. After four retries, the 15-minute sync carries on. | Nothing at first. If runs still fail a minute after the first failure: "The club server keeps failing. The app will keep trying." |
| `401`, and the refresh is refused too | Stops the sync. | "Your sign-in has expired. Sign in again to sync." with a "Sign in again" button. The coach is not signed out automatically, so recording can continue. |
| `401`, and the refresh gets no answer or a temporary error | Treated as no connection or a temporary server error. | As above for that case. |
| `403` or `404` from the API on a squad pull, or a squad missing from the context | Removes the squad and its cached players, profiles, sessions, attendance, fixtures, availability, injuries and dashboard. Conflicts and unsent recordings are kept. The server decides on unsent recordings, and refused ones are kept as `rejected`. | The squad is no longer listed. No failure is shown. |
| Any other refusal, such as `403` on the config pull, or an unreadable reply | Runs the other pulls and the upload. The next sync tries again. | "Sync failed." |

Every message also says "Unsent recordings are kept on this phone." It clears after a sync succeeds or the coach signs out. Failures are logged under `Player360Sync` with only the HTTP status or error type.

## Sync transaction permissions

| type | permission | notes |
| --- | --- | --- |
| `attendance.upsert` | `training.edit` | See [Edit conflicts](#edit-conflicts). Status must be in `attendance_status`. |
| `assessment.submit` | `performance.create` | Template kind must be `assessment`. |
| `evaluation.submit` | `performance.create` | Template kind must be `evaluation`. |
| `match.event` | `performance.create` plus recorder check | `parameterVersionId` or `eventCode` required. |
| `match.event.reversal` | `performance.create` or `performance.edit`, plus recorder check | Service then allows `performance.edit`, or `performance.create` on the caller's own event. `reversesClientTransactionId` or `reversesServerId` required. |
| `availability.upsert` | `performance.edit` | See [Edit conflicts](#edit-conflicts). Status must be in `availability_status`. |
| `injury.upsert` | `medical.edit` | See [Edit conflicts](#edit-conflicts). Status must be in `injury_status`. |

Unknown types are rejected per item. HTTP stays 200.

The same transaction uploaded twice at the same moment is stored once, and both uploads get the original result. Two different transactions for the same record are answered as if one came after the other. If an item still collides after a second try, the whole upload returns `500` and nothing is stored for that item. The phone keeps the batch in the outbox and retries it as a temporary server error.

## Edit conflicts

These rules apply to `attendance.upsert`, `availability.upsert`, and `injury.upsert` with an `id`. An injury without an `id` is always a new record.

`expectedUpdatedAt` is the `updatedAt` of the record the coach saw. Leaving it out, or sending `null`, means the coach saw no record. App versions from before these rules already send it this way, so their queued recordings follow the same rules.

| Case | Result |
| --- | --- |
| Nobody else saved the record after the version the coach saw | `applied`. A coach's own edits never conflict with each other. |
| Someone else saved it after that version, even if the coach has since edited it on another phone | `conflict`, with the server's record in `serverRecord`. Every edit the coach queued on the older version conflicts. Injury notes are left out of `serverRecord`. |
| The coach saw no record, and someone else has saved one | `conflict`. For availability, any entry for the player counts. |
| The same coach already saved a later edit, by `occurredAt`, from a second phone | `applied`, and the later edit stays. An `occurredAt` in the future counts as now. |
| The record already has the same values | `applied`, and the record is not changed. |

Edits for one club are checked and saved one at a time, so two first edits that arrive together cannot both be applied. The server keeps the last editor in `recorded_by` and the last version saved by anyone else in `other_edit_at` (`apps/api/src/services/edit-conflicts.ts`).

A correction to an unsent recording keeps the `expectedUpdatedAt` of that recording, because the unsent value hides anything downloaded after it. The attendance session screen marks a player whose mark was not saved because of a conflict, and links to the conflict screen.

## Undo permissions

Recording a match event requires `performance.create`. REST reverse requires `performance.create` or `performance.edit` (`apps/api/src/routes/performance.ts` lines 428–435). The service then allows `performance.edit`, or `performance.create` when the caller recorded the original event (`apps/api/src/services/performance.ts` lines 628–633). Sync `match.event.reversal` uses the same route-level split and then the same service rule (`apps/api/src/services/sync.ts` lines 539–571).

Live check: a user with `players.view`, `fixtures.view`, `performance.view` and `performance.create` recorded a match event (`201`) and reversed that own event (`201`). The same user received `403` when reversing an event recorded by the club admin.

## Sync pull safety

Config and squad pulls take `pg_advisory_xact_lock` for the tenant (`apps/api/src/services/sync.ts` lines 91 and 230). Writes to the synced tables take the same lock and bump `updated_at` (`apps/api/drizzle/0005_sync_pull_safety.sql`). `changedSince` still keeps a row only when `updatedAt` is strictly after `since`. A row committed during a pull is returned on the next pull. `hasMore` is always `false`.
