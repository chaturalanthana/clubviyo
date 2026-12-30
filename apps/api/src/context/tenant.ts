import { hasPermission as checkPermission, type PermissionKey } from '@cluberp/shared';

export type SquadScope = 'all' | 'assigned';

export type TenantContext = {
  tenantId: string;
  /** A platform admin's ID when `isPlatformAdmin` is set. That ID is not in `users`. */
  userId: string;
  isPlatformAdmin?: boolean;
  sessionId: string;
  permissions: ReadonlySet<PermissionKey>;
  squadScope: SquadScope;
  /** Squad IDs the caller may access. `null` means every squad in the club. */
  assignedSquadIds: readonly string[] | null;
  correlationId: string;
  actorIp?: string;
  actorUserAgent?: string;
};

export function hasPermission(ctx: TenantContext, permission: PermissionKey): boolean {
  return checkPermission(ctx.permissions, permission);
}
