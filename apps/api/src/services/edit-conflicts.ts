import { sql } from 'drizzle-orm';
import type { TenantContext } from '../context/tenant.js';
import type { DbTx } from '../db/types.js';

/** The synced tables' triggers take the same lock, so nothing can change between a check and its write. */
export async function lockTenantSync(tx: DbTx, tenantId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${tenantId}::text, 360360))`);
}

type EditedRow = {
  recordedBy: string | null;
  recordedAt: Date | null;
  /** `updatedAt` of the last version saved by anyone other than `recordedBy`. Null when there was none. */
  otherEditAt: Date | null;
  updatedAt: Date;
};

/** An edit queued on a phone. `seenAt` is the `updatedAt` the coach saw, or null when they saw no record. */
export type QueuedEdit = { userId: string; seenAt: Date | null; recordedAt: Date };

export function queuedEdit(userId: string, expectedUpdatedAt: string | null | undefined, recordedAt: string): QueuedEdit {
  return {
    userId,
    seenAt: expectedUpdatedAt ? new Date(expectedUpdatedAt) : null,
    // A phone clock that runs ahead must not outrank edits the coach makes later on another phone.
    recordedAt: new Date(Math.min(new Date(recordedAt).getTime(), Date.now())),
  };
}

function wasSeen(row: EditedRow, edit: QueuedEdit): boolean {
  return edit.seenAt !== null && row.updatedAt.getTime() <= edit.seenAt.getTime();
}

/** True when someone else saved the row after the version this coach saw. Their own edits never conflict. */
export function hasUnseenEdit(row: EditedRow, edit: QueuedEdit): boolean {
  if (wasSeen(row, edit)) return false;
  if (row.recordedBy !== edit.userId) return true;
  return row.otherEditAt !== null && (edit.seenAt === null || row.otherEditAt.getTime() > edit.seenAt.getTime());
}

/** True when the same coach already saved a later edit, for example from a second phone. */
export function isSuperseded(row: EditedRow, edit: QueuedEdit): boolean {
  return !wasSeen(row, edit) && row.recordedAt !== null && row.recordedAt.getTime() > edit.recordedAt.getTime();
}

/** For columns that reference `users`. A platform admin is not in `users`, so null means someone other than a club user. */
export function editorId(ctx: TenantContext): string | null {
  return ctx.isPlatformAdmin ? null : ctx.userId;
}

/** Columns to set when `userId` saves over `row`. */
export function editedBy(userId: string | null, row: EditedRow, recordedAt: Date) {
  return {
    recordedBy: userId,
    recordedAt,
    otherEditAt: row.recordedBy === userId ? row.otherEditAt : row.updatedAt,
  };
}
