import { hasPermission as checkPermission, type PermissionKey } from '@cluberp/shared';

export type TenantContext = {
  tenantId: string;
  userId: string;
  sessionId: string;
  permissions: ReadonlySet<PermissionKey>;
  correlationId: string;
  actorIp?: string;
  actorUserAgent?: string;
};

export function hasPermission(ctx: TenantContext, permission: PermissionKey): boolean {
  return checkPermission(ctx.permissions, permission);
}
