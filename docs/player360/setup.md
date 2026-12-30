# Player 360 local setup

This guide records commands that succeeded on the docs machine against `main` at `b3fba80` (merged PRs 5–9 and 11–14).

Node 22+, pnpm 9.15 and JDK 17 or newer are required. The docs machine used JDK 21.

## 1. Install and environment

From the repository root:

```bash
pnpm install
cp .env.example .env
```

`.env` is gitignored. Keep the example secrets for local work only.

`pnpm db:up` needs the workspace packages built at least once:

```bash
pnpm --filter @cluberp/database-infra build
pnpm --filter @cluberp/shared build
```

## 2. Database, migrate, seed

Keep this process running:

```bash
pnpm db:up
```

Embedded Postgres listens on `127.0.0.1:54329`. Then:

```bash
pnpm db:migrate
pnpm db:seed
```

Seed is idempotent for the Colombo Rugby Club tenant. It creates:

| Item | Value |
| --- | --- |
| Club login | `clubadmin@cluberp.local` / `ClubERP!club1` |
| Platform login | `admin@cluberp.local` / `ClubERP!admin1` |
| Club | Colombo Rugby Club |
| Squad | Senior XV (`SQD-0001`), with no sport assigned |
| Player | Nimal Perera, jersey 10 (`PLY-0001`) |
| Sport | Rugby (`rugby`) |
| Units | `cm`, `kg`, `s`, `pts` |
| Option sets | `attendance_status` (`present` and `late` count as attended; `absent` and `excused` do not), `availability_status` (`available`, `unavailable`, `injured`), `injury_status` (`open`, `cleared`), `rating_5` |
| Parameters | `sprint_10m`, `coach_rating`, `try` |
| Templates | `rapid_assess` (assessment), `match_events` (match) |
| Opposition | Visitors |

`provisionTenant` seeds the default status option sets. The rugby performance examples are inserted by `pnpm db:seed`. Seed does not create a training session, fixture, match squad or recorders. Create those through the API or ERP when a recording flow needs them.

## 3. API

```bash
pnpm --filter @cluberp/api dev
```

The API listens on port 3001. These checks succeeded:

```bash
curl -sS http://127.0.0.1:3001/health
curl -sS http://127.0.0.1:3001/readyz
```

`/health` returned `{ "status": "ok" }`. `/readyz` returned `{ "status": "ready" }` while Postgres was up.

Club login:

```bash
curl -sS -c /tmp/club.jar -H 'content-type: application/json' \
  -d '{"email":"clubadmin@cluberp.local","password":"ClubERP!club1"}' \
  http://127.0.0.1:3001/v1/auth/login
```

Use the returned `accessToken` and membership `tenantId`:

```bash
curl -sS -H "Authorization: Bearer $TOKEN" -H "x-tenant-id: $TENANT" \
  http://127.0.0.1:3001/v1/me/context
curl -sS -H "Authorization: Bearer $TOKEN" -H "x-tenant-id: $TENANT" \
  http://127.0.0.1:3001/v1/sync/config
curl -sS -H "Authorization: Bearer $TOKEN" -H "x-tenant-id: $TENANT" \
  http://127.0.0.1:3001/v1/settings/club
curl -sS -H "Authorization: Bearer $TOKEN" -H "x-tenant-id: $TENANT" \
  "http://127.0.0.1:3001/v1/coaching/dashboard?squadId=$SQUAD"
curl -sS -H "Authorization: Bearer $TOKEN" -H "x-tenant-id: $TENANT" \
  http://127.0.0.1:3001/v1/fixtures
curl -sS -H "Authorization: Bearer $TOKEN" -H "x-tenant-id: $TENANT" \
  http://127.0.0.1:3001/v1/opposition-teams
```

Context returned offline hours 72 and 24, and the seeded squad with `sportId` null. Config included `attendance_status`, `availability_status`, `injury_status` and `rating_5`. The dashboard upcoming fixtures omitted the opponent. Opposition teams included Visitors.

Production compile:

```bash
pnpm --filter @cluberp/api build
```

## 4. ERP

```bash
pnpm --filter @cluberp/web dev
```

Open `http://localhost:5175`. On this machine Vite accepted `localhost` and refused `127.0.0.1`. The login page returned 200, and a proxied `POST /v1/auth/login` through the ERP origin succeeded.

```bash
pnpm --filter @cluberp/web build
```

The ERP can sign in and use the rugby screens, users, staff login link, squad scope, club offline hours, and the configuration screens for sports, units, option sets, parameters, templates and targets. Fixture match-squad and recorder setup is on the fixtures screen. The squad form sets the squad sport.

To set up a new sport, use those configuration screens in this order: sport, units, option sets, parameters linked to the sport, templates linked to the sport, then targets if needed. Then set the Sport on the squad form and sync the phone. A cricket sport, match template, squad, player, fixture and match squad were created this way using only the ERP. `GET /v1/me/context` returned the squad with the cricket `sportId`, and `GET /v1/sync/config` returned the cricket match template with the same `sportId`.

### Attendance statuses

Open Option sets, then `attendance_status`. Each status has a "Counts as attended" switch. It sets `countsTowardAttendance`, which the dashboards, the attendance report and the phone's session count all use.

| Status | Default |
| --- | --- |
| `present`, `late` | Counts |
| `absent`, `excused` and any other code | Does not count |

- A new club gets `present`, `absent`, `excused` and `late`. To stop using Late, deactivate it. To keep it without counting it, turn the switch off.
- Migration `0006_attendance_counts.sql` turns the setting on for existing `present` and `late` items.
- Migration `0007_late_attendance_status.sql` adds an active `late` that counts, last in the list, to every existing club without one. A club that already has the code `late`, active or inactive, is not changed. The check uses the code, so a club that recorded lateness under another code gets `late` as well and can deactivate the one it does not want.
- Rates are calculated when they are read, so a change also applies to marks already recorded. Phones use the new value after their next sync.
- A deactivated status keeps its setting, so old marks keep counting the same way.

## 5. Android

Install command-line tools, then:

```bash
sdkmanager "platform-tools" "platforms;android-37.2" "build-tools;36.0.0"
```

`platforms;android-37` was not available. `platforms;android-37.2` installed.

Write `apps/android/local.properties` (gitignored):

```
sdk.dir=/path/to/Android/Sdk
```

The debug API base URL is `http://10.0.2.2:3001/`. Seeded club login is the same as the ERP.

The documented debug build is:

```bash
cd apps/android
./gradlew :app:assembleDebug test lint
```

On this machine, `./gradlew :app:assembleDebug test` produced `app/build/outputs/apk/debug/app-debug.apk`. Unit tests reported 71 tests, 0 failures. The same command then failed because lint crashed internally. A later `./gradlew lint` succeeded with 0 errors and 38 warnings. No emulator was started, so on-device login was not run.

## 6. Unsigned release build

```bash
cd apps/android
./gradlew :app:assembleRelease
```

To point the release build at a real API:

```bash
./gradlew :app:assembleRelease -PPLAYER360_API_BASE_URL=https://api.example.com/
```

The release URL must use HTTPS. If the property is omitted, the build uses `https://api.clubviyo.local/`. The unsigned APK path is `app/build/outputs/apk/release/app-release-unsigned.apk`.

`./gradlew :app:assembleRelease` succeeded. The APK was 10,250,007 bytes, had no signing certificate entries, and contained `https://api.clubviyo.local/`.

Before publishing, the owner still needs:

- a release signing key and a signed APK or app bundle
- the real HTTPS API host, passed as `PLAYER360_API_BASE_URL`

Neither is in this repository. This docs pass did not create a signing key.

## What this setup does not cover

- On-device or emulator login, app kill, reboot, SQLCipher inspection and real performance. Device tests are being run separately.
- The device parts of the [acceptance scenarios](known-limitations.md#acceptance-scenarios).
- Release signing and a production API host.
