package com.clubviyo.player360.core.data.sync

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject

@HiltWorker
class SyncWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val syncEngine: SyncEngine,
) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        return when (syncEngine.syncOnce()) {
            is SyncRunResult.Success, SyncRunResult.Skipped -> Result.success()
            // WorkManager's delay grows to hours, and new recordings would wait for it. The periodic sync carries on.
            SyncRunResult.Retry, SyncRunResult.ServerError ->
                if (runAttemptCount < MAX_RETRIES) Result.retry() else Result.failure()
            SyncRunResult.SignInExpired, SyncRunResult.Failed -> Result.failure()
        }
    }

    private companion object {
        const val MAX_RETRIES = 4
    }
}
