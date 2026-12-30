# ClubViYo Player 360 (Android)

Native offline-first coach app. Package `com.clubviyo.player360`, minSdk 26.

## Modules

- `:app` — login, forced password change, permission-based navigation, coach dashboard, player registry and attendance
- `:core:data` — Retrofit API, encrypted session/cookie storage, SQLCipher Room, outbox, WorkManager sync
- `:core:forms` — module reserved for the metadata form engine
- `:core:designsystem` — navy/lime Material 3 theme and the original ClubViYo logo files

## SDK setup

1. Install JDK 17 and set `JAVA_HOME`.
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

`GET /v1/me/context`, `GET /v1/coaching/dashboard`, `GET /v1/players/:id/photo`, `GET /v1/sync/config`, `GET /v1/sync/squads/:id` and `POST /v1/sync/transactions` are on the current API. Login, refresh, logout and forced password change use the existing `/v1/auth` endpoints. Attendance writes go to Room first, then the outbox. Incremental pulls store the previous `serverTime` as `since`. `attendance.upsert` sends `expectedUpdatedAt` from the last pulled row.

## Add a screen

1. Create a Compose destination under `app/src/main/java/com/clubviyo/player360/` (feature workers own attendance, dashboard, registry, assessments, match day and profile).
2. Add a route constant and permission key in `navigation/Destinations.kt`.
3. Register the route in `Player360Root.kt` `NavHost`.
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

Room databases are SQLCipher-encrypted with a Keystore-wrapped key and named `player360_{userId}_{clubId}.db`. Signing out with unsent work warns the user, clears the session, and leaves that encrypted file for the same user's next login.
