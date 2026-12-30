# Player 360 local setup

This guide records commands that succeeded on the docs machine against `main` at `ed1b0c4` (merged PRs 1–4). ERP configuration screens and Android feature screens are still pending, so this guide stops at API, ERP login, and the Android foundation build.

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
| Squad | Senior XV (`SQD-0001`) |
| Player | Nimal Perera, jersey 10 (`PLY-0001`) |
| Sport | Rugby (`rugby`) |
| Units | `cm`, `kg`, `s`, `pts` |
| Option sets | `availability_status` (`available`, `unavailable`, `injured`), `rating_5` |
| Parameters | `sprint_10m`, `coach_rating`, `try` |
| Templates | `rapid_assess` (assessment), `match_events` (match) |

`provisionTenant` does not insert those performance examples. Only `pnpm db:seed` does. There is no seeded `attendance_status` option set. There is no seeded training session or fixture; create those through the API or ERP if a recording flow needs them.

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
  http://127.0.0.1:3001/v1/sports
```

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

The ERP can sign in and use the existing rugby, users and named-registry screens. Screens for sports, units, option sets, parameters, templates, targets, match squads, recorders, staff login link and squad scope are **pending**. The Win/Lost buttons on fixtures still save a 1-0 score.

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

The documented build is:

```bash
cd apps/android
./gradlew :app:assembleDebug test lint
```

That command succeeded on the docs machine after earlier attempts failed with `Unsupported or unrecognized SSL message` while fetching Maven artifacts. The successful run used JDK 21, `platforms;android-37.2` and `build-tools;36.0.0`. It produced `app/build/outputs/apk/debug/app-debug.apk`. Unit tests reported 11 tests, 0 failures. Lint completed. No emulator was started, so on-device login was not run.

`apps/android/README.md` still says `/v1/me/context` and `/v1/sync/*` are not on the current API. Those routes are on `main`.

## What this setup does not cover

- ERP Player 360 configuration screens: **pending**
- Android dashboard, attendance, registry, assessments, match day and profile screens: **pending**
- Hardening scenarios A–I: **pending**
- Release signing and a physical device: not part of this docs pass
