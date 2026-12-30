import { ALL_PERMISSIONS, catalogKeysForRole, type SystemRole } from '@cluberp/shared';
import { and, eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import type { DbTx } from '../db/types.js';
import { membershipPermissions, memberships, permissions, rolePermissions, roles } from '../db/schema/rbac.js';
import { tenants } from '../db/schema/tenants.js';
import { newId } from '../lib/ids.js';
import { withTenantTransaction } from '../db/tenant-tx.js';

export async function ensurePermissionCatalog(tx: DbTx): Promise<void> {
  const existing = await tx.select({ key: permissions.key }).from(permissions);
  const have = new Set(existing.map((row) => row.key));
  for (const key of ALL_PERMISSIONS) {
    if (have.has(key)) continue;
    const [module, action] = key.split('.');
    await tx.insert(permissions).values({
      id: newId(),
      key,
      module: module ?? 'admin',
      action: action ?? 'view',
    });
  }
}

export async function grantRolePermissions(tx: DbTx, tenantId: string, roleId: string, keys: string[]) {
  const catalog = await tx.select().from(permissions);
  const byKey = new Map(catalog.map((row) => [row.key, row.id]));
  await tx.delete(rolePermissions).where(and(eq(rolePermissions.tenantId, tenantId), eq(rolePermissions.roleId, roleId)));
  for (const key of keys) {
    const permissionId = byKey.get(key);
    if (!permissionId) continue;
    await tx.insert(rolePermissions).values({ tenantId, roleId, permissionId });
  }
}

export async function createSystemRoles(tx: DbTx, tenantId: string) {
  await ensurePermissionCatalog(tx);
  const created: Record<SystemRole, string> = { admin: '', editor: '', auditor: '' };
  for (const key of ['admin', 'editor', 'auditor'] as const) {
    const id = newId();
    await tx.insert(roles).values({
      id,
      tenantId,
      key,
      name: key[0]!.toUpperCase() + key.slice(1),
      isSystem: true,
    });
    await grantRolePermissions(tx, tenantId, id, catalogKeysForRole(key));
    created[key] = id;
  }
  return created;
}

export async function findMembershipWithPermissions(userId: string, tenantId: string) {
  const db = getDb();
  const [membership] = await db
    .select({
      membershipId: memberships.id,
      tenantId: memberships.tenantId,
      tenantName: tenants.name,
      roleId: memberships.roleId,
      status: memberships.status,
      squadScope: memberships.squadScope,
    })
    .from(memberships)
    .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
    .where(
      and(
        eq(memberships.userId, userId),
        eq(memberships.tenantId, tenantId),
        eq(memberships.status, 'active'),
        eq(tenants.status, 'active'),
      ),
    )
    .limit(1);
  if (!membership) return null;

  return withTenantTransaction(tenantId, async (tx) => {
    const [role] = await tx.select().from(roles).where(eq(roles.id, membership.roleId)).limit(1);
    const custom = await tx
      .select({ key: permissions.key })
      .from(membershipPermissions)
      .innerJoin(permissions, eq(permissions.id, membershipPermissions.permissionId))
      .where(
        and(
          eq(membershipPermissions.tenantId, tenantId),
          eq(membershipPermissions.membershipId, membership.membershipId),
        ),
      );
    const grants =
      custom.length > 0
        ? custom
        : await tx
            .select({ key: permissions.key })
            .from(rolePermissions)
            .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
            .where(and(eq(rolePermissions.tenantId, tenantId), eq(rolePermissions.roleId, membership.roleId)));
    return {
      ...membership,
      roleKey: role?.key ?? 'unknown',
      permissions: grants.map((row) => row.key),
    };
  });
}

export async function listMembershipsForUser(userId: string) {
  const db = getDb();
  const rows = await db
    .select({
      tenantId: memberships.tenantId,
      tenantName: tenants.name,
      roleId: memberships.roleId,
    })
    .from(memberships)
    .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
    .where(and(eq(memberships.userId, userId), eq(memberships.status, 'active'), eq(tenants.status, 'active')));

  const result = [];
  for (const row of rows) {
    const membership = await findMembershipWithPermissions(userId, row.tenantId);
    if (!membership) continue;
    result.push({
      tenantId: membership.tenantId,
      tenantName: membership.tenantName,
      roleId: membership.roleId,
      roleKey: membership.roleKey,
      permissions: membership.permissions,
    });
  }
  return result;
}
