# Player 360 known limitations

Checked against route code, Zod schemas, the Android foundation, the ERP, and a seeded local API. Application code was not changed.

ERP configuration screens and Android feature screens are still being built. Those gaps are listed as pending.

## Confirmed bugs

### Recorder with create and without edit cannot undo

`POST /v1/fixtures/:id/performance-events` requires `performance.create` (`apps/api/src/routes/performance.ts` lines 407–414). Undo requires `performance.edit` (`apps/api/src/routes/performance.ts` lines 420–427). Sync uses the same split: `match.event` at `apps/api/src/services/sync.ts` line 507, `match.event.reversal` at line 533.

The backfill grants `performance.create` from `players.edit` as well as from training/fixtures edit, and grants `performance.edit` only from training/fixtures edit (`apps/api/drizzle/0003_performance_engine.sql` lines 267–285 and 317–335). Custom membership grants replace role grants.

Live check: a user with `players.view`, `fixtures.view`, `performance.view` and `performance.create` recorded a match event (`201`) and then received `403 Missing permission performance.edit.` on REST reverse. The same user applied sync `match.event` and received `rejected` / `FORBIDDEN` on `match.event.reversal`. Club admin reverse returned `201`.

### Timestamp `since` pulls can miss a row committed during a pull

`changedSince` keeps a row only when `updatedAt` is strictly after `since` (`apps/api/src/services/sync.ts` lines 73–78). `pullConfig` and `pullSquad` read collections, then set `serverTime` / `nextCursor` to `new Date().toISOString()` (`apps/api/src/services/sync.ts` lines 180–182 and 348–350). The tenant transaction uses the default READ COMMITTED isolation (`apps/api/src/db/tenant-tx.ts` lines 9–16). Android stores that `nextCursor` as the next `since` (`apps/android/core/data/src/main/java/com/clubviyo/player360/core/data/sync/SyncEngine.kt` lines 113–145).

Live check: a sport rename that committed while `GET /v1/sync/config` was in flight was absent from that response. The next pull with the returned `nextCursor` also returned empty sport upserts. A full pull without `since` still showed the new name. The same pattern applies to squad pulls.

`hasMore` is always `false`.

## Report and contract mismatches

- `apps/android/README.md` line 36 still says `/v1/me/context` and `/v1/sync/*` are not on the current API. They are registered in `apps/api/src/app.ts` lines 334–335.
- The original sync contract example used an opaque `nextCursor`. The updated contract and the code use ISO-8601 `serverTime`. Clients must send that timestamp as `since`.
- The sync contract example option set is `attendance_status`. Seed creates `availability_status` and `rating_5` only (`apps/api/src/scripts/seed-performance.ts`).
- Parameter pull rows omit `scoringMethod` and `scoringConfig`. Offline scoring cannot be reconstructed from the config pull alone.
- `GET /v1/players` omits `photoData` and `documents` and adds `hasPhoto` (`apps/api/src/services/club.ts` lines 863–868). It still returns medical and guardian fields, redacted without `medical.view`. Search matches `searchText`, which is the player name (`apps/api/src/services/club.ts` line 853 and 944).
- `GET /v1/players/:id` still returns `photoData` and `documents` (`apps/api/src/services/club.ts` line 909).
- `PUT /v1/training/:id/attendance` accepts only `present`, `absent` or `excused` (`packages/shared/src/domain.ts` lines 107–116). Sync `attendance.upsert` accepts any status string up to 40 characters (`packages/shared/src/sync.ts` lines 18–24).
- REST `POST /v1/fixtures/:id/performance-events` does not require `parameterVersionId` or `eventCode` (`packages/shared/src/performance.ts` lines 203–213; `apps/api/src/services/performance.ts` lines 550–576). Sync `match.event` does (`apps/api/src/services/sync.ts` lines 509–512).
- `PATCH /v1/option-sets/:id/items/:itemId` does not UUID-validate path params (`apps/api/src/routes/performance.ts` lines 200–211).
- Coaching dashboard `squadId` is required in the service, not as a Zod query schema (`apps/api/src/services/performance.ts` lines 152–153).

## Android foundation gaps

These are current code facts. Feature screens are pending, so some of them will matter once those screens land.

- `SyncEngine.pullConfig` replaces the cached config blob with the latest response instead of merging upserts (`SyncEngine.kt` lines 113–121).
- `SyncEngine.pullSquad` writes only player upserts and purges only `players.ids` (`SyncEngine.kt` lines 124–144). Training, attendance, fixtures, match squad, availability and injuries from the squad pull are discarded.
- Match events and assessments are not part of the squad pull.
- `SessionViewModel.currentOfflineAccess` always evaluates with `last=null` (`apps/android/app/src/main/java/com/clubviyo/player360/ui/SessionViewModel.kt` lines 117–123), which yields `RECORDINGS_ONLY`.
- `SyncEngine` stores server offline hours, then `currentOfflineAccess` evaluates with the default `OfflinePolicy()` of 72/24 (`SyncEngine.kt` lines 48–49 and 106–111).
- Feature destinations in `Player360Root.kt` are placeholders.

## ERP gaps (pending screens plus current defects)

- `apps/web/src/app.tsx` has no routes for sports, units, option sets, parameters, templates, targets, match squads or recorders.
- Fixture Win/Lost still posts a 1-0 score (`apps/web/src/pages/rugby.tsx` lines 558–566).
- Staff form has no `userId` field (`apps/web/src/pages/staff-form.tsx`). The API accepts `userId` on `staffSchema`.
- No API updates `memberships.squad_scope`. Tests set it directly in the database.
- `updateClubSettingsSchema` cannot set `offlineNormalHours`, `offlineMedicalHours` or `timeZone` (`packages/shared/src/master-data.ts` lines 130–144). Context still reads those columns, with defaults.

## Setup limitations

- Android `./gradlew :app:assembleDebug test lint` succeeded on the docs machine after earlier Gradle TLS failures while fetching Maven artifacts. No emulator login was run. API and ERP builds succeeded.
- Seed does not create a training session, fixture, match squad or recorders.
- `provisionTenant` does not seed performance examples.

## Pending work

- ERP configuration screens listed in the plan.
- Android feature screens: dashboard, attendance, registry, assessments, match day, profile, evaluations, injury and availability.
- Hardening scenarios A–I, including offline match kill/reboot and duplicate prevention on an emulator.
