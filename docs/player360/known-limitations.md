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

### Player detail still returns photo bytes and documents

`GET /v1/players` omits `photoData` and `documents` and adds `hasPhoto` (`apps/api/src/services/club.ts` lines 907–911). `GET /v1/players/:id` still returns the full player row, including `photoData` and `documents` (`apps/api/src/services/club.ts` lines 924–952).

Live check: player detail included both `photoData` and `documents`.

### A sport, unit or option set update needs a name or code

`PATCH` on a sport, measurement unit or option set with neither `name` nor `code` returns `400`, for example a body with only `status`. The ERP always sends the name.

### Invalid requests outside Player 360 can still return 500

Player 360 configuration, coaching, recording and sync requests return `4xx` for malformed IDs, dates and numbers, repeated entries, and references that are unknown or belong to another club. In sync, an invalid item is `rejected` and the rest of the batch is applied.

These still return `500` with code `INTERNAL`:

- creating or updating staff with a malformed, unknown or repeated reference
- `GET`, `POST` and `PATCH` on income and expenses with a malformed or unknown `categoryId`, and `PATCH` with an empty body
- creating a member with an invalid date
- creating a membership plan with a fee too large to store

Deleting an in-use registry record, such as a player position assigned to a player, also returns `500`. `deleteNamed` in `apps/api/src/services/club.ts` tries to mark the record inactive instead, but the failed delete has already aborted the transaction.

### Config pull omits scoring fields

Parameter pull rows include version, value type, unit, option set and min/max, and omit `scoringMethod` and `scoringConfig` (`apps/api/src/services/sync.ts` lines 145–161). Offline scoring cannot be reconstructed from the config pull alone.

### Match Day needs a template that fits the squad's sport

The squad form sets the sport. For a squad with a sport, Match Day uses an active match template for that sport, or one with no sport. If neither exists it shows "No active match template for (sport)" and recording is blocked until one is added and synced. A squad with no sport, including the seeded Senior XV, still uses the first active match template, which can belong to any sport.

### Older blank match events are kept

Match events now need `parameterVersionId` or `eventCode`. Events stored without either before this rule stay in the database.

### Club time zone cannot be updated

`GET /v1/settings/club` returns `timeZone`. `updateClubSettingsSchema` does not accept `timeZone` (`packages/shared/src/master-data.ts` lines 133–149).

Live check: `PATCH /v1/settings/club` with `{"timeZone":"UTC"}` returned `400` `VALIDATION_FAILED`.

### Dashboard counts use fixed status codes

Attendance rates count only status `present` (`apps/api/src/services/performance.ts` line 183; `apps/api/src/services/club.ts` lines 1886 and 2133). The coaching dashboard counts a player available only when the latest availability code is `available`, and counts an injury only when status is `open` (`apps/api/src/services/performance.ts` lines 198 and 225). A club can add other status codes. Those codes do not change these counts.

### Other contract notes

- `hasMore` is always `false` on config and squad pulls (`apps/api/src/services/sync.ts` lines 191 and 361).
- Player search matches `searchText`, which is the player name.
- Coaching dashboard `squadId` is checked in the service, not as a Zod query schema. A missing or malformed value returns `400`.
- `GET /v1/players` still returns medical and guardian fields, redacted without `medical.view`.
- Online attendance, availability and injury writes require an active option code. Sync also accepts a deactivated code that is still in the set.
- The earlier undo gap and the earlier `since`-pull miss were fixed. A create-only recorder can undo their own event. A row committed during a pull is returned on the next pull.

### Dashboard upcoming fixtures omit the opponent

`GET /v1/coaching/dashboard` returns each upcoming fixture as `{ id, kickoffAt, homeAway, status }` (`apps/api/src/services/performance.ts` lines 238–246). The phone fills the opponent by calling `GET /v1/fixtures` and `GET /v1/opposition-teams` (`CoachingRepositories.kt` lines 100–117). `GET /v1/fixtures` requires `fixtures.view` (`apps/api/src/app.ts` line 441). A caller who can open the dashboard with `performance.view` and cannot list fixtures gets no opponent name from that lookup.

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
