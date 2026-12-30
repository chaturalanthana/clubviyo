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
