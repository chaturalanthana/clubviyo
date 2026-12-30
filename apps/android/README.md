# ClubViYo Player 360 (Android)

Native offline-first coach app. Package `com.clubviyo.player360`, minSdk 26.

## Modules

- `:app` — login, forced password change, permission-based navigation, dashboard, attendance, player registry, rapid assessment, match day and player profile
- `:core:data` — Retrofit API, encrypted session/cookie storage, SQLCipher Room, outbox, WorkManager sync
- `:core:forms` — metadata form engine used by rapid assessment and coach evaluations
- `:core:designsystem` — navy/lime Material 3 theme and the original ClubViYo logo files

## SDK setup

1. Install JDK 17 or newer and set `JAVA_HOME`. The docs machine used JDK 21.
2. Install Android SDK command-line tools, then:

```bash
sdkmanager "platform-tools" "platforms;android-37.2" "build-tools;36.0.0"
```

3. Point `apps/android/local.properties` at the SDK:

```
sdk.dir=/path/to/Android/Sdk
```

4. Build, test and lint:

```bash
cd apps/android
./gradlew :app:assembleDebug test lint
```

The debug APK is `app/build/outputs/apk/debug/app-debug.apk`. The debug API base URL is `http://10.0.2.2:3001/` (emulator loopback to the host). Seeded club login: `clubadmin@cluberp.local` / `ClubERP!club1`.

## Release build

```bash
cd apps/android
./gradlew :app:assembleRelease -PPLAYER360_API_BASE_URL=https://api.example.com/
```

The release URL must use HTTPS. If `PLAYER360_API_BASE_URL` is omitted, the build uses `https://api.clubviyo.local/`. The unsigned APK is `app/build/outputs/apk/release/app-release-unsigned.apk`. Publishing still needs a signing key and the real HTTPS API host. Neither is in this repository.

## API used by the app

`GET /v1/me/context`, `GET /v1/coaching/dashboard`, `GET /v1/fixtures`, `GET /v1/opposition-teams`, `GET /v1/players/:id/photo`, `GET /v1/players/:id/performance`, `GET /v1/fixtures/:id/squad`, `GET /v1/fixtures/:id/recorders`, `GET /v1/fixtures/:id/performance-events`, `GET /v1/sync/config`, `GET /v1/sync/squads/:id` and `POST /v1/sync/transactions` are on the current API. Login, refresh, logout and forced password change use the existing `/v1/auth` endpoints. The dashboard payload omits opponent names, so the phone joins fixtures and opposition teams after a dashboard refresh.

Recordings write to Room first, then the outbox. Incremental pulls store the previous `serverTime` as `since`. Match Day refreshes other recorders' events by syncing, then fetching that fixture's events, recorders and squad.

`MainActivity` sets `FLAG_SECURE`, so screenshots are blocked in the app.

## Add a screen

1. Create a Compose destination under `app/src/main/java/com/clubviyo/player360/`.
2. Add a route constant and permission key in `navigation/Destinations.kt`.
3. Register the route in `ui/Player360Root.kt` `NavHost`.
4. Read cached data from the open Room partition and write recordings through the outbox. Do not call Retrofit from UI.

## Add an outbox operation

Inject `OutboxRepository` and enqueue after writing the local row:

```kotlin
outboxRepository.enqueue(
    type = "attendance.upsert",
    payload = payloadJson,
    squadId = squadId,
    containsMedical = false,
)
```

`SyncEngine` batches pending rows to `POST /v1/sync/transactions` and records `applied`, `duplicate`, `rejected` or `conflict`. Unsent rows are never deleted when offline windows expire or when the user signs out.

## Storage

Room databases are SQLCipher-encrypted with a Keystore-wrapped key and named `player360_{userId}_{clubId}.db`. Signing out with unsent work warns the user, clears the session, and leaves that encrypted file for the same user's next login. SQLCipher on a phone has not been inspected in this project.
