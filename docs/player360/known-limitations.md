# Player 360 known limitations

Checked against route code, Zod schemas, the Android app, the ERP, and a seeded local API on current `main`. Application code was not changed.

Hardening results below come from the hardening report for PR 14. Nothing in that pass, or in this docs pass, ran on a phone or emulator.

## What has not been tested

- Nothing in this docs pass has run on a phone or emulator. App kill and reboot, SQLCipher on a device, and real performance are unproven.
- Device tests are being run separately on an emulator. This document does not treat those runs as passed.
- Scenario D on a device (offline match event after app kill and reboot) has no result here. The JVM check that an offline match event survives database close and reopen passed. The instrumented test compiled.
- Scenario H on a device has no result here. The API replay check and the JVM duplicate-count check passed. The instrumented test compiled.
- The device parts of the other scenarios have no result here. See [Acceptance scenarios](#acceptance-scenarios).
- SQLCipher and Keystore wrapping are in the database provider and key manager. A live encrypted-file inspection on a phone was not run.
- `FLAG_SECURE` is set on `MainActivity`, so screenshots are blocked in the app. A device screenshot attempt was not run.
- Performance numbers in the hardening report were measured on a cloud VM with Robolectric and an in-memory Room database. They are not phone numbers.
- A dedicated mid-session permission revoke on the phone was not run.
- A real full disk was not filled. The storage-full path was a unit test of the save error.
- Release signing was not done. The unsigned release APK was built. No signing key was created.

## Confirmed bugs and contract gaps

### Player detail still returns photo bytes and documents

`GET /v1/players` omits `photoData` and `documents` and adds `hasPhoto` (`apps/api/src/services/club.ts` lines 953–957). `GET /v1/players/:id` still returns the full player row, including `photoData` and `documents` (`apps/api/src/services/club.ts` lines 970–998).

Live check: player detail included both `photoData` and `documents`.

### A unit or option set update needs a name or code

`PATCH` on a measurement unit or option set with neither `name` nor `code` returns `400`, for example a body with only `status`. The ERP always sends the name.

### Deleting a user can keep the account

`DELETE /v1/users/:id` removes the user's membership and permissions, so they lose access to the club at once. The account is deleted only when nothing else uses it. If a record or another club still points to it, the account stays, the records keep their links, and the response has `accountKept: true`. The ERP tells the admin which of the two happened. Adding the same email again restores access to the same account.

A removed user can still be an assigned match recorder. If they were the only one, nobody else can record that match until an admin changes the recorders. The ERP lists them as "no longer has access" so they can be unticked.

### A record deleted while another request is saving a link to it can return 500

References are checked before saving. If the referenced record is deleted between the check and the save, the save returns `500` and nothing is stored. Sending the request again returns the normal `400` or `404`.

### Config pull omits scoring fields

Parameter pull rows include version, value type, unit, option set and min/max, and omit `scoringMethod` and `scoringConfig` (`apps/api/src/services/sync.ts` lines 144–160). Offline scoring cannot be reconstructed from the config pull alone.

### Match Day needs an active match template

Match Day uses an active match template for the club's sport. If there is none it shows "No active match template for (sport)" and recording is blocked until one is added and synced. This happens after changing the club's sport, until match templates are created for the new one.

### Codes of a previous sport stay reserved

Changing the club's sport hides the previous sport's parameters and templates but keeps them. A new parameter or template cannot reuse one of their codes, and the error does not say that a hidden record has it.

### Older blank match events are kept

Match events now need `parameterVersionId` or `eventCode`. Events stored without either before this rule stay in the database.

### Club time zone cannot be updated

`GET /v1/settings/club` returns `timeZone`. `updateClubSettingsSchema` does not accept `timeZone` (`packages/shared/src/master-data.ts` lines 133–149).

Live check: `PATCH /v1/settings/club` with `{"timeZone":"UTC"}` returned `400` `VALIDATION_FAILED`.

### Availability and injury counts use fixed status codes

Attendance uses the per-status `countsTowardAttendance` setting. Availability and injuries have no such setting. The coaching dashboard counts a player available only when the latest availability code is `available`, and counts an injury only when status is `open` (`apps/api/src/services/performance.ts`). A club can add other availability and injury codes. Those codes do not change these counts.

### Attendance setting applies to past marks

The setting has no history. Turning a status on or off changes the rate for every mark already recorded with it. A mark whose code is no longer in the set uses the default for its code: `present` and `late` count, others do not.

### Edit conflicts

The rules are in the [integration matrix](integration-matrix.md#edit-conflicts). These limits remain:

- When one coach edits on two phones, the later edit is chosen by the phones' clocks. A clock that runs behind can make a later edit count as the earlier one.
- Marking the same value again does not count as a new edit.
- For records saved before migration `0008_edit_conflicts.sql`, the server does not know who edited before. A coach's edit based on an older version of such a record is a conflict, even if only they edited it.
- App versions from before this change still have two gaps the server cannot close. A correction recorded after downloading another coach's edit, but before uploading the coach's own, replaces that edit. The profile also keeps showing the coach's own synced availability after another coach changes it, so the next edit replaces a value the coach never saw. Updating the app fixes both.
- `PUT /v1/training/:id/attendance` and `PUT /v1/players/:id/availability` still save without a conflict check when `expectedUpdatedAt` is left out.
- An injury has no edit button in the app. Tapping a severity twice records two injuries.

### Other contract notes

- `hasMore` is always `false` on config and squad pulls (`apps/api/src/services/sync.ts` lines 190 and 360).
- Player search matches `searchText`, which is the player name.
- Coaching dashboard `squadId` is checked in the service, not as a Zod query schema. A missing or malformed value returns `400`.
- `GET /v1/players` still returns medical and guardian fields, redacted without `medical.view`.
- Online attendance, availability and injury writes require an active option code. Sync also accepts a deactivated code that is still in the set.
- Deleting a named registry record that is in use, such as a player position assigned to a player, makes it inactive and returns `200` with the record. The records that use it are not changed. An unused record is deleted and returns `204`.
- When two requests create the same ID, or save the same next version of a parameter or template, at the same moment, one succeeds and the other returns `409`.
- The earlier undo gap and the earlier `since`-pull miss were fixed. A create-only recorder can undo their own event. A row committed during a pull is returned on the next pull.

### Dashboard upcoming fixtures omit the opponent

`GET /v1/coaching/dashboard` returns each upcoming fixture as `{ id, kickoffAt, homeAway, status }` (`apps/api/src/services/performance.ts` lines 238–246). The phone fills the opponent by calling `GET /v1/fixtures` and `GET /v1/opposition-teams` (`CoachingRepositories.kt` lines 100–117). `GET /v1/fixtures` requires `fixtures.view` (`apps/api/src/app.ts` line 440). A caller who can open the dashboard with `performance.view` and cannot list fixtures gets no opponent name from that lookup.

Live check: the dashboard payload for the seeded squad listed upcoming fixtures with no opponent fields. `GET /v1/fixtures` and `GET /v1/opposition-teams` both returned `200`.

## Acceptance scenarios

| | Scenario |
| --- | --- |
| A | Coach marks attendance offline (including Late), then reconnects and syncs. Server and dashboard counts match, and Late counts as attended. |
| B | Medical data is visible with `medical.view`, and hidden after the permission is revoked and after the medical offline window. An unsent outbox containing medical data is kept until sync rules apply. |
| C | Two devices (or two coaches) edit the same attendance or availability. The conflict UI preserves both sides' choices until resolved. Neither silently overwrites. |
| D | Offline match recording survives app kill and device reboot, and syncs once. |
| E | Cross-club: a user of club A cannot read or write club B attendance, medical, sync or config by ID. |
| F | Cricket sport, parameters and match template are created only through the ERP/API. Android Match Day shows cricket actions with no app code change. |
| G | Match Day recorder permissions: only assigned recorders (when set) can record, and others see a clear block. Undo rules for own events with create permission still hold. |
| H | Duplicate prevention: double-tap, replayed sync batch, kill mid-sync. The server has each event exactly once. |
| I | App update or process restart mid-match with an unsent outbox: the Room migration keeps the outbox. Recordings survive and sync once after the update. |

Automated tests cover these parts. None of them runs on a phone.

| | Covered by automated tests | Still device-only |
| --- | --- | --- |
| A | `attendance-counts.test.ts`: Late sent through sync counts in both dashboards and the report. `AttendanceSyncTest`: Late marked offline counts before and after sync, and is sent once. | Airplane mode on a phone, then reconnect. |
| B | `backend-safety.test.ts`, `backend-sync.test.ts`: medical data is redacted without `medical.view`. `FailureAndSecurityTest`: the cache is redacted after a revoke and the pending injury is kept. `OfflineAccessPolicyTest`, `OfflineWindowHardeningTest`: the medical window. | Revoke during a signed-in session, and the window expiring on a phone. |
| C | `edit-conflicts.test.ts`: own corrections, two coaches with and without an existing record, two first edits at the same moment, replays, and records and queued recordings from before the upgrade, for attendance, availability and injuries. `RealApiConflictTest`: the same with the app's sync engine and a running local API, plus one coach on two phones and recordings queued by the previous app version. It is skipped when no API runs on port 3001. `FeatureScreensTest`, `ProfileScreensTest`: the conflict is shown on the session and profile screens. | The fixed rules on two phones, and choosing a side in the conflict screens. |
| D | `ScenarioAcceptanceTest`: the event survives a database close and reopen. | App kill and reboot. |
| E | `attendance-counts.test.ts`: attendance, players, availability, injuries, sync, option sets, parameters and templates by ID. Also `backend-safety.test.ts`, `backend-engine.test.ts`, `backend-sync.test.ts` and `hardening.test.ts`. | None. The server enforces this. |
| F | `hardening.test.ts`: setup through the API. `ScenarioAcceptanceTest`: cricket tiles from synced config. | Tiles on a phone. |
| G | `backend-sync.test.ts`: recorder block. `backend-engine.test.ts`: undo of own events only. `MatchDayScreensTest`: a block reason hides the tiles, tested with a missing template. | The recorder block message, and two signed-in users on phones. |
| H | `backend-sync.test.ts`, `hardening.test.ts`: replayed and concurrent batches. `ScenarioAcceptanceTest`: duplicate local rows count once. | Double-tap and kill mid-sync. |
| I | `RoomMigrationTest`: the outbox survives the Room migration. | Installing an update mid-match. |

The API tests are in `apps/api/src/__tests__`. The others are JVM tests under `apps/android`.

## Setup limitations

- Seed does not create a training session, fixture, match squad or recorders. This docs pass created a fixture through the API while checking the live contract.
- `provisionTenant` seeds the default status option sets and the default units. The rugby performance examples are inserted only by `pnpm db:seed`.
- The default release API URL is `https://api.clubviyo.local/` until `PLAYER360_API_BASE_URL` is set to a real HTTPS host.
- No emulator was started in this docs pass, so on-device login was not run.
- The first `./gradlew :app:assembleDebug test lint` on this machine failed in lint with an internal lint crash. A later `./gradlew lint` succeeded with 0 errors.

## Still open

- Device tests, including app kill and reboot, are being run separately on an emulator. Until those results are in, they stay unproven.
- A release signing key and a real HTTPS API host are still needed before publishing.
