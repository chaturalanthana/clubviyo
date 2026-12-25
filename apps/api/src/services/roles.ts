import { and, asc, eq, inArray } from 'drizzle-orm';
import type { TenantContext } from '../context/tenant.js';
import { withTenantTransaction } from '../db/tenant-tx.js';
import { memberships, permissions, rolePermissions, roles } from '../db/schema/rbac.js';
import { Errors } from '../errors/app-error.js';
import { newId } from '../lib/ids.js';

function slugifyRoleKey(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return base || `role_${Date.now()}`;
}

export async function listRoles(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const roleRows = await tx
      .select()
      .from(roles)
      .where(eq(roles.tenantId, ctx.tenantId))
      .orderBy(asc(roles.name));

    const rpRows = await tx
      .select({ roleId: rolePermissions.roleId, key: permissions.key })
      .from(rolePermissions)
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(eq(rolePermissions.tenantId, ctx.tenantId));

    const memberRows = await tx
      .select({ roleId: memberships.roleId })
      .from(memberships)
      .where(eq(memberships.tenantId, ctx.tenantId));

    const permsByRole = new Map<string, string[]>();
    for (const row of rpRows) {
      const list = permsByRole.get(row.roleId) ?? [];
      list.push(row.key);
      permsByRole.set(row.roleId, list);
    }

    const usersByRole = new Map<string, number>();
    for (const row of memberRows) {
      usersByRole.set(row.roleId, (usersByRole.get(row.roleId) ?? 0) + 1);
    }

    return roleRows.map((role) => ({
      id: role.id,
      key: role.key,
      name: role.name,
      isSystem: role.isSystem,
      permissions: (permsByRole.get(role.id) ?? []).sort(),
      userCount: usersByRole.get(role.id) ?? 0,
    }));
  });
}

export async function saveRole(
  ctx: TenantContext,
  input: { name: string; permissions: string[] },
  id?: string,
) {
  const name = String(input.name ?? '').trim();
  if (!name) throw Errors.validation('Role name is required.');
  const permKeys = Array.isArray(input.permissions) ? [...new Set(input.permissions)] : [];

  return withTenantTransaction(ctx.tenantId, async (tx) => {
    let roleId = id;
    if (id) {
      const [existing] = await tx
        .select()
        .from(roles)
        .where(and(eq(roles.id, id), eq(roles.tenantId, ctx.tenantId)))
        .limit(1);
      if (!existing) throw Errors.notFound('Role not found.');
      await tx
        .update(roles)
        .set({ name, updatedAt: new Date() })
        .where(and(eq(roles.id, id), eq(roles.tenantId, ctx.tenantId)));
    } else {
      roleId = newId();
      let key = slugifyRoleKey(name);
      const [dup] = await tx
        .select({ id: roles.id })
        .from(roles)
        .where(and(eq(roles.tenantId, ctx.tenantId), eq(roles.key, key)))
        .limit(1);
      if (dup) key = `${key}_${roleId!.slice(0, 6)}`;
      await tx.insert(roles).values({
        id: roleId,
        tenantId: ctx.tenantId,
        key,
        name,
        isSystem: false,
      });
    }

    await tx
      .delete(rolePermissions)
      .where(and(eq(rolePermissions.tenantId, ctx.tenantId), eq(rolePermissions.roleId, roleId!)));

    if (permKeys.length > 0) {
      const permRows = await tx
        .select({ id: permissions.id, key: permissions.key })
        .from(permissions)
        .where(inArray(permissions.key, permKeys));
      for (const perm of permRows) {
        await tx.insert(rolePermissions).values({
          tenantId: ctx.tenantId,
          roleId: roleId!,
          permissionId: perm.id,
        });
      }
    }

    return { id: roleId! };
  });
}

export async function deleteRole(ctx: TenantContext, id: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(roles)
      .where(and(eq(roles.id, id), eq(roles.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) throw Errors.notFound('Role not found.');
    if (existing.isSystem) throw Errors.validation('System roles cannot be deleted.');

    const assigned = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.roleId, id)))
      .limit(1);
    if (assigned.length > 0) {
      throw Errors.validation('Reassign users from this role before deleting it.');
    }

    await tx
      .delete(rolePermissions)
      .where(and(eq(rolePermissions.tenantId, ctx.tenantId), eq(rolePermissions.roleId, id)));
    await tx.delete(roles).where(and(eq(roles.id, id), eq(roles.tenantId, ctx.tenantId)));
    return { deleted: true };
  });
}
