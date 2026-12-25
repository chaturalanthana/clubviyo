import argon2 from 'argon2';
import { catalogKeysForRole, type AssignableRoleKey } from '@cluberp/shared';
import { and, count, desc, eq } from 'drizzle-orm';
import type { TenantContext } from '../context/tenant.js';
import { withTenantTransaction } from '../db/tenant-tx.js';
import { passwordResetTokens } from '../db/schema/password-reset.js';
import { membershipPermissions, memberships, permissions, roles } from '../db/schema/rbac.js';
import { sessions } from '../db/schema/sessions.js';
import { tenants } from '../db/schema/tenants.js';
import { users } from '../db/schema/users.js';
import { Errors } from '../errors/app-error.js';
import { newId, normalizeEmail } from '../lib/ids.js';
import { listResponse, pageSlice, parseListQuery } from '../lib/list-query.js';
import { writeAudit } from './audit.js';
import { enqueueNotification } from './notifications.js';
import { sendUserOnboardingEmail } from './onboarding-email.js';
import { loadConfig } from '../config.js';

export async function listUsers(ctx: TenantContext, raw: Record<string, unknown>) {
  const query = parseListQuery(raw, {
    allowedSortFields: ['createdAt'],
    allowedFilterKeys: ['status'],
    defaultSort: 'createdAt.desc',
    pagination: 'offset',
  });
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const rows = await tx
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        status: memberships.status,
        membershipId: memberships.id,
        roleId: memberships.roleId,
        roleKey: roles.key,
        roleName: roles.name,
        createdAt: users.createdAt,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(eq(memberships.tenantId, ctx.tenantId))
      .orderBy(desc(users.createdAt))
      .limit(query.limit + 1)
      .offset(query.offset);
    const sliced = pageSlice(rows, query.limit);
    return listResponse({
      items: sliced.items.map((row) => ({ ...row, createdAt: row.createdAt.toISOString(), permissions: [] as string[] })),
      limit: query.limit,
      offset: query.offset,
      sort: query.sort,
      filters: query.filters,
      hasMore: sliced.hasMore,
    });
  });
}

export async function createUser(
  ctx: TenantContext,
  input: {
    email: string;
    displayName: string;
    password: string;
    roleKey: AssignableRoleKey;
    permissions?: string[];
  },
) {
  const created = await withTenantTransaction(ctx.tenantId, async (tx) => {
    const emailNormalized = normalizeEmail(input.email);
    const [existing] = await tx.select().from(users).where(eq(users.emailNormalized, emailNormalized)).limit(1);
    const userId = existing?.id ?? newId();
    if (!existing) {
      await tx.insert(users).values({
        id: userId,
        email: input.email,
        emailNormalized,
        passwordHash: await argon2.hash(input.password),
        displayName: input.displayName,
        mustChangePassword: true,
      });
    }
    const [role] = await tx
      .select()
      .from(roles)
      .where(and(eq(roles.tenantId, ctx.tenantId), eq(roles.key, input.roleKey)))
      .limit(1);
    if (!role) throw Errors.notFound('Role not found.');
    const membershipId = newId();
    await tx.insert(memberships).values({
      id: membershipId,
      tenantId: ctx.tenantId,
      userId,
      roleId: role.id,
    });
    const keys = input.permissions?.length ? input.permissions : catalogKeysForRole(input.roleKey);
    const catalog = await tx.select().from(permissions);
    for (const key of keys) {
      const permission = catalog.find((row) => row.key === key);
      if (!permission) continue;
      await tx.insert(membershipPermissions).values({
        tenantId: ctx.tenantId,
        membershipId,
        permissionId: permission.id,
      });
    }
    const [tenantRow] = await tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
    await writeAudit(tx, ctx, { action: 'create', entityType: 'user', entityId: userId, entityLabel: input.email });
    return {
      id: userId,
      email: input.email,
      isNewAccount: !existing,
      roleName: role.name,
      clubName: tenantRow?.name ?? 'Your Club',
    };
  });
  await sendUserOnboardingEmail({
    to: input.email,
    displayName: input.displayName,
    clubName: created.clubName,
    roleName: created.roleName,
    temporaryPassword: created.isNewAccount ? input.password : undefined,
  });
  await enqueueNotification({
    tenantId: ctx.tenantId,
    channel: 'email',
    recipient: input.email,
    subject: `Welcome to ${created.clubName} on ClubViYo`,
    body: `Sign in at ${loadConfig().EMAIL_APP_URL}/login`,
  });
  return { id: created.id, email: created.email };
}

export async function updateUser(
  ctx: TenantContext,
  userId: string,
  input: { displayName?: string; roleKey?: AssignableRoleKey; permissions?: string[]; password?: string },
) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    if (input.displayName || input.password) {
      await tx
        .update(users)
        .set({
          ...(input.displayName ? { displayName: input.displayName } : {}),
          ...(input.password ? { passwordHash: await argon2.hash(input.password) } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId));
    }
    const [membership] = await tx
      .select()
      .from(memberships)
      .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.userId, userId)))
      .limit(1);
    if (!membership) throw Errors.notFound('User not found.');
    if (input.roleKey) {
      const [role] = await tx
        .select()
        .from(roles)
        .where(and(eq(roles.tenantId, ctx.tenantId), eq(roles.key, input.roleKey)))
        .limit(1);
      if (!role) throw Errors.notFound('Role not found.');
      await tx.update(memberships).set({ roleId: role.id, updatedAt: new Date() }).where(eq(memberships.id, membership.id));
    }
    if (input.permissions) {
      await tx.delete(membershipPermissions).where(eq(membershipPermissions.membershipId, membership.id));
      const catalog = await tx.select().from(permissions);
      for (const key of input.permissions) {
        const permission = catalog.find((row) => row.key === key);
        if (!permission) continue;
        await tx.insert(membershipPermissions).values({
          tenantId: ctx.tenantId,
          membershipId: membership.id,
          permissionId: permission.id,
        });
      }
    }
    return { id: userId };
  });
}

export async function setUserStatus(ctx: TenantContext, userId: string, status: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await tx
      .update(memberships)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.userId, userId)));
    return { id: userId, status };
  });
}

export async function deleteUser(ctx: TenantContext, userId: string) {
  if (ctx.userId && userId === ctx.userId) {
    throw Errors.validation('You cannot delete your own account.');
  }
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [target] = await tx
      .select({
        membershipId: memberships.id,
        status: memberships.status,
        roleKey: roles.key,
        email: users.email,
      })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.userId, userId)))
      .limit(1);
    if (!target) throw Errors.notFound('User not found.');

    if (target.roleKey === 'admin' && target.status === 'active') {
      const [adminCount] = await tx
        .select({ total: count() })
        .from(memberships)
        .innerJoin(roles, eq(roles.id, memberships.roleId))
        .where(
          and(
            eq(memberships.tenantId, ctx.tenantId),
            eq(roles.key, 'admin'),
            eq(memberships.status, 'active'),
          ),
        );
      if (Number(adminCount?.total ?? 0) <= 1) {
        throw Errors.validation('At least one active admin user must remain in the system.');
      }
    }

    await tx.delete(membershipPermissions).where(eq(membershipPermissions.membershipId, target.membershipId));
    await tx.delete(memberships).where(eq(memberships.id, target.membershipId));
    await writeAudit(tx, ctx, { action: 'delete', entityType: 'user', entityId: userId, entityLabel: target.email });

    const [otherMemberships] = await tx
      .select({ total: count() })
      .from(memberships)
      .where(eq(memberships.userId, userId));
    if (Number(otherMemberships?.total ?? 0) === 0) {
      await tx.delete(sessions).where(eq(sessions.userId, userId));
      await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
      await tx.delete(users).where(eq(users.id, userId));
    }

    return { id: userId };
  });
}
