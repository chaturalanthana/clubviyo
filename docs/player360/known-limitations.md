# Player 360 known limitations

Checked against route code, Zod schemas, the Android app, the ERP, and a seeded local API on current `main`. Application code was not changed.

Hardening results below come from the hardening report for PR 14. Nothing in that pass, or in this docs pass, ran on a phone or emulator.

## What has not been tested

- Nothing in this docs pass has run on a phone or emulator. App kill and reboot, SQLCipher on a device, and real performance are unproven.
- Device tests are being run separately on an emulator. This document does not treat those runs as passed.
- Scenario D on a device (offline match event after app kill and reboot) has no result here. The JVM check that an offline match event survives database close and reopen passed. The instrumented test compiled.
- Scenario H on a device has no result here. The API replay check and the JVM duplicate-count check passed. The instrumented test compiled.
- Scenarios A, B, C, E, G and I are not defined yet.
- SQLCipher and Keystore wrapping are in the database provider and key manager. A live encrypted-file inspection on a phone was not run.
- `FLAG_SECURE` is set on `MainActivity`, so screenshots are blocked in the app. A device screenshot attempt was not run.
- Performance numbers in the hardening report were measured on a cloud VM with Robolectric and an in-memory Room database. They are not phone numbers.
- A dedicated mid-session permission revoke on the phone was not run.
- A real full disk was not filled. The storage-full path was a unit test of the save error.
- Release signing was not done. The unsigned release APK was built. No signing key was created.

## Confirmed bugs and contract gaps

### REST match events can omit the parameter

`POST /v1/fixtures/:id/performance-events` requires only `playerId` (`packages/shared/src/performance.ts` lines 203–213). The service stores the event even when both `parameterVersionId` and `eventCode` are missing (`apps/api/src/services/performance.ts` lines 552–598). Sync `match.event` requires one of those fields (`apps/api/src/services/sync.ts` lines 516–519).

Live check: a club-admin POST with only `playerId` returned `201`, with `eventCode` and `parameterVersionId` null and score `1.0000`.

### Player detail still returns photo bytes and documents

`GET /v1/players` omits `photoData` and `documents` and adds `hasPhoto` (`apps/api/src/services/club.ts` lines 873–877). `GET /v1/players/:id` still returns the full player row, including `photoData` and `documents` (`apps/api/src/services/club.ts` lines 890–918).

Live check: player detail included both `photoData` and `documents`.

### Option item PATCH does not validate UUIDs

`PATCH /v1/option-sets/:id/items/:itemId` does not UUID-validate path params (`apps/api/src/routes/performance.ts` lines 200–211).

Live check: `PATCH /v1/option-sets/not-a-uuid/items/also-bad` returned `500` with code `INTERNAL`.

### Config pull omits scoring fields

Parameter pull rows include version, value type, unit, option set and min/max, and omit `scoringMethod` and `scoringConfig` (`apps/api/src/services/sync.ts` lines 143–159). Offline scoring cannot be reconstructed from the config pull alone.

### Squad sport cannot be set from the ERP squad form

The API accepts `sportId` on squad create and update (`packages/shared/src/domain.ts` lines 48–54; `apps/api/src/services/club.ts` lines 1120–1138). The ERP squad form sends name, age group, season and status only (`apps/web/src/pages/rugby.tsx` lines 364–411). The seeded Senior XV squad has `sportId` null. Match Day uses the squad sport when it is set, and otherwise the first active match template (`MatchDayRepository.kt` lines 363–367).

### Club time zone cannot be updated

`GET /v1/settings/club` returns `timeZone`. `updateClubSettingsSchema` does not accept `timeZone` (`packages/shared/src/master-data.ts` lines 132–148).

Live check: `PATCH /v1/settings/club` with `{"timeZone":"UTC"}` returned `400` `VALIDATION_FAILED`.

### Dashboard counts use fixed status codes

Attendance rates count only status `present` (`apps/api/src/services/performance.ts` line 181; `apps/api/src/services/club.ts` lines 1830 and 2077). The coaching dashboard counts a player available only when the latest availability code is `available`, and counts an injury only when status is `open` (`apps/api/src/services/performance.ts` lines 196 and 223). A club can add other status codes. Those codes do not change these counts.

### Other contract notes

- `hasMore` is always `false` on config and squad pulls (`apps/api/src/services/sync.ts` lines 189 and 359).
- Player search matches `searchText`, which is the player name.
- Coaching dashboard `squadId` is required in the service, not as a Zod query schema (`apps/api/src/services/performance.ts` lines 153–154).
- `GET /v1/players` still returns medical and guardian fields, redacted without `medical.view`.
- Online attendance, availability and injury writes require an active option code. Sync also accepts a deactivated code that is still in the set.
- The earlier undo gap and the earlier `since`-pull miss were fixed. A create-only recorder can undo their own event. A row committed during a pull is returned on the next pull.

### Dashboard upcoming fixtures omit the opponent

`GET /v1/coaching/dashboard` returns each upcoming fixture as `{ id, kickoffAt, homeAway, status }` (`apps/api/src/services/performance.ts` lines 236–244). The phone fills the opponent by calling `GET /v1/fixtures` and `GET /v1/opposition-teams` (`CoachingRepositories.kt` lines 100–117). `GET /v1/fixtures` requires `fixtures.view` (`apps/api/src/app.ts` line 436). A caller who can open the dashboard with `performance.view` and cannot list fixtures gets no opponent name from that lookup.

Live check: the dashboard payload for the seeded squad listed upcoming fixtures with no opponent fields. `GET /v1/fixtures` and `GET /v1/opposition-teams` both returned `200`.

## Setup limitations

- Seed does not create a training session, fixture, match squad or recorders. This docs pass created a fixture through the API while checking the live contract.
- `provisionTenant` seeds the default status option sets. The rugby performance examples are inserted only by `pnpm db:seed`.
- The default release API URL is `https://api.clubviyo.local/` until `PLAYER360_API_BASE_URL` is set to a real HTTPS host.
- No emulator was started in this docs pass, so on-device login was not run.
- The first `./gradlew :app:assembleDebug test lint` on this machine failed in lint with an internal lint crash. A later `./gradlew lint` succeeded with 0 errors.

## Still open

- Acceptance scenarios A, B, C, E, G and I still need definitions.
- Device tests, including app kill and reboot, are being run separately on an emulator. Until those results are in, they stay unproven.
- A release signing key and a real HTTPS API host are still needed before publishing.
