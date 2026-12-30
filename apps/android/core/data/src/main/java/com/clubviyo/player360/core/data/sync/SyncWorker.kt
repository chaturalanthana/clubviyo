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
            SyncRunResult.Retry -> Result.retry()
            SyncRunResult.Failed -> Result.failure()
        }
    }
}
