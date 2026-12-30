import type { TenantContext } from '../context/tenant.js';
import type { DbTx } from '../db/types.js';
import { auditEvents } from '../db/schema/audit.js';
import { newId } from '../lib/ids.js';

export async function writeAudit(
  tx: DbTx,
  ctx: TenantContext,
  input: {
    action: string;
    entityType: string;
    entityId: string;
    entityLabel?: string;
    beforeValue?: unknown;
    afterValue?: unknown;
  },
) {
  await tx.insert(auditEvents).values({
    id: newId(),
    tenantId: ctx.tenantId,
    actorUserId: ctx.isPlatformAdmin ? null : ctx.userId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    correlationId: ctx.correlationId,
    entityLabel: input.entityLabel,
    beforeValue: input.beforeValue ?? null,
    afterValue: input.afterValue ?? null,
  });
}
