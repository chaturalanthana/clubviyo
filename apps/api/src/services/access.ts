import { and, eq } from 'drizzle-orm';
import type { TenantContext } from '../context/tenant.js';
import type { DbTx } from '../db/types.js';
import { memberships } from '../db/schema/rbac.js';
import { staff, staffSquads } from '../db/schema/rugby.js';
import { Errors } from '../errors/app-error.js';
import { hasPermission } from '../context/tenant.js';

export type SquadAccess = {
  scope: 'all' | 'assigned';
  squadIds: readonly string[] | null;
};

export function canViewMedical(ctx: TenantContext): boolean {
  return hasPermission(ctx, 'medical.view');
}

export function canEditMedical(ctx: TenantContext): boolean {
  return hasPermission(ctx, 'medical.edit');
}

export function canAccessSquad(ctx: TenantContext, squadId: string | null | undefined): boolean {
  if (ctx.squadScope !== 'assigned') return true;
  if (!squadId) return false;
  return (ctx.assignedSquadIds ?? []).includes(squadId);
}

export function assertSquadAccess(ctx: TenantContext, squadId: string | null | undefined, message = 'Resource not found.'): void {
  if (!canAccessSquad(ctx, squadId)) throw Errors.notFound(message);
}

/** `null` means no extra squad filter. An empty array means the caller has no assigned squads. */
export function squadIdsForQuery(ctx: TenantContext): readonly string[] | null {
  if (ctx.squadScope !== 'assigned') return null;
  return ctx.assignedSquadIds ?? [];
}

export async function loadSquadAccess(tx: DbTx, tenantId: string, userId: string): Promise<SquadAccess> {
  const [membership] = await tx
    .select({ squadScope: memberships.squadScope })
    .from(memberships)
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId), eq(memberships.status, 'active')))
    .limit(1);
  if (!membership || membership.squadScope !== 'assigned') {
    return { scope: 'all', squadIds: null };
  }
  const [staffRow] = await tx
    .select({ id: staff.id })
    .from(staff)
    .where(and(eq(staff.tenantId, tenantId), eq(staff.userId, userId)))
    .limit(1);
  if (!staffRow) return { scope: 'assigned', squadIds: [] };
  const links = await tx
    .select({ squadId: staffSquads.squadId })
    .from(staffSquads)
    .where(and(eq(staffSquads.tenantId, tenantId), eq(staffSquads.staffId, staffRow.id)));
  return { scope: 'assigned', squadIds: links.map((link) => link.squadId) };
}

type PlayerMedicalFields = {
  medicalNotes?: string | null;
  guardianName?: string | null;
  guardianPhone?: string | null;
  guardianEmail?: string | null;
  familyMembers?: unknown;
  injuries?: unknown;
};

export function redactPlayerMedical<T extends PlayerMedicalFields>(ctx: TenantContext, player: T): T {
  if (canViewMedical(ctx)) return player;
  return {
    ...player,
    medicalNotes: null,
    guardianName: null,
    guardianPhone: null,
    guardianEmail: null,
    familyMembers: [],
    ...(player.injuries !== undefined ? { injuries: [] } : {}),
  };
}
