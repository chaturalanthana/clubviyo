import { ATTENDANCE_STATUS_SET, defaultCountsTowardAttendance } from '@cluberp/shared';
import { and, eq } from 'drizzle-orm';
import type { DbTx } from '../db/types.js';
import { optionItems, optionSets } from '../db/schema/performance.js';
import { Errors } from '../errors/app-error.js';

export type StatusOptionSet = 'attendance_status' | 'availability_status' | 'injury_status';

const LABELS: Record<StatusOptionSet, string> = {
  attendance_status: 'attendance status',
  availability_status: 'availability status',
  injury_status: 'injury status',
};

export async function assertStatusOption(
  tx: DbTx,
  tenantId: string,
  setCode: StatusOptionSet,
  status: string,
  allowInactive: boolean,
) {
  const [set] = await tx
    .select({ id: optionSets.id })
    .from(optionSets)
    .where(and(eq(optionSets.tenantId, tenantId), eq(optionSets.code, setCode)))
    .limit(1);
  const [item] = set
    ? await tx
        .select({ status: optionItems.status })
        .from(optionItems)
        .where(and(eq(optionItems.tenantId, tenantId), eq(optionItems.optionSetId, set.id), eq(optionItems.code, status)))
        .limit(1)
    : [];
  const accepted = item && (item.status === 'active' || allowInactive);
  if (accepted) return;
  const label = LABELS[setCode];
  throw Errors.validation(`Unknown ${label}.`, {
    status: allowInactive ? `Unknown ${label}.` : `Not an active ${label}.`,
  });
}

/**
 * Includes deactivated statuses, so past marks keep their meaning. A mark whose code is no longer
 * in the set, for example after a rename, uses the default for that code.
 */
export async function loadAttendanceCounter(tx: DbTx, tenantId: string): Promise<(status: string) => boolean> {
  const rows = await tx
    .select({ code: optionItems.code, counts: optionItems.countsTowardAttendance })
    .from(optionItems)
    .innerJoin(optionSets, eq(optionSets.id, optionItems.optionSetId))
    .where(
      and(
        eq(optionItems.tenantId, tenantId),
        eq(optionSets.tenantId, tenantId),
        eq(optionSets.code, ATTENDANCE_STATUS_SET),
      ),
    );
  const countsByCode = new Map(rows.map((row) => [row.code, row.counts]));
  return (status) => countsByCode.get(status) ?? defaultCountsTowardAttendance(status);
}

export function attendanceRatePercent(rows: Array<{ status: string }>, counts: (status: string) => boolean): number {
  if (!rows.length) return 0;
  return Math.round((rows.filter((row) => counts(row.status)).length / rows.length) * 100);
}
