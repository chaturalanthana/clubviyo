import argon2 from 'argon2';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { withTransaction } from '../db/tenant-tx.js';
import { platformAdmins, platformSessions } from '../db/schema/platform.js';
import { memberships } from '../db/schema/rbac.js';
import { tenants } from '../db/schema/tenants.js';
import { users } from '../db/schema/users.js';
import { Errors } from '../errors/app-error.js';
import { newId, normalizeEmail, slugify } from '../lib/ids.js';
import { hashRefreshToken, issueRefreshToken, signAccessToken } from '../lib/tokens.js';
import { issueEmailVerification } from './auth.js';
import { provisionTenant } from './provision.js';

export async function platformLogin(input: { email: string; password: string; userAgent?: string; ip?: string }) {
  const db = getDb();
  const [admin] = await db
    .select()
    .from(platformAdmins)
    .where(eq(platformAdmins.emailNormalized, normalizeEmail(input.email)))
    .limit(1);
  if (!admin || admin.status !== 'active') throw Errors.unauthenticated('Email or password is incorrect.');
  const ok = await argon2.verify(admin.passwordHash, input.password);
  if (!ok) throw Errors.unauthenticated('Email or password is incorrect.');
  const refresh = issueRefreshToken();
  const sessionId = newId();
  await db.insert(platformSessions).values({
    id: sessionId,
    adminId: admin.id,
    refreshTokenHash: refresh.hash,
    expiresAt: refresh.expiresAt,
    userAgent: input.userAgent,
    ip: input.ip,
  });
  return {
    accessToken: await signAccessToken({ sub: admin.id, sessionId, aud: 'platform' }),
    refreshToken: refresh.token,
    admin: { id: admin.id, email: admin.email, displayName: admin.displayName },
  };
}

export async function platformRefresh(refreshToken: string | undefined) {
  if (!refreshToken) throw Errors.unauthenticated();
  const db = getDb();
  const [session] = await db
    .select()
    .from(platformSessions)
    .where(and(eq(platformSessions.refreshTokenHash, hashRefreshToken(refreshToken)), isNull(platformSessions.revokedAt)))
    .limit(1);
  if (!session || session.expiresAt.getTime() <= Date.now()) throw Errors.unauthenticated();
  return { accessToken: await signAccessToken({ sub: session.adminId, sessionId: session.id, aud: 'platform' }) };
}

export async function platformLogout(refreshToken: string | undefined) {
  if (!refreshToken) return;
  await getDb()
    .update(platformSessions)
    .set({ revokedAt: new Date() })
    .where(eq(platformSessions.refreshTokenHash, hashRefreshToken(refreshToken)));
}

export async function listPlatformTenants() {
  const rows = await getDb().select().from(tenants).orderBy(desc(tenants.createdAt));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function createPlatformTenant(input: {
  tenantName: string;
  displayName: string;
  email: string;
  password: string;
}) {
  const created = await withTransaction(async (tx) => {
    const tenantId = newId();
    const slugBase = slugify(input.tenantName) || 'club';
    await tx.insert(tenants).values({ id: tenantId, name: input.tenantName, slug: `${slugBase}-${tenantId.slice(0, 8)}` });
    const roles = await provisionTenant(tx, tenantId, input.tenantName);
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
        emailVerifiedAt: null,
      });
    }
    await tx.insert(memberships).values({
      id: newId(),
      tenantId,
      userId,
      roleId: roles.admin,
    });
    return { id: tenantId, name: input.tenantName, userId, needsVerification: !existing };
  });
  if (created.needsVerification) {
    await issueEmailVerification(created.userId);
  }
  return { id: created.id, name: created.name };
}

export async function signupTenant(input: {
  tenantName: string;
  displayName: string;
  email: string;
  password: string;
}) {
  return withTransaction(async (tx) => {
    const emailNormalized = normalizeEmail(input.email);
    const [existing] = await tx.select().from(users).where(eq(users.emailNormalized, emailNormalized)).limit(1);
    if (existing) {
      throw Errors.conflict('An account with this email already exists. Sign in instead.');
    }
    const tenantId = newId();
    const slugBase = slugify(input.tenantName) || 'club';
    await tx.insert(tenants).values({ id: tenantId, name: input.tenantName, slug: `${slugBase}-${tenantId.slice(0, 8)}` });
    const roles = await provisionTenant(tx, tenantId, input.tenantName);
    const userId = newId();
    await tx.insert(users).values({
      id: userId,
      email: input.email,
      emailNormalized,
      passwordHash: await argon2.hash(input.password),
      displayName: input.displayName,
      emailVerifiedAt: null,
    });
    await tx.insert(memberships).values({
      id: newId(),
      tenantId,
      userId,
      roleId: roles.admin,
    });
    return { id: tenantId, name: input.tenantName, userId, email: input.email };
  }).catch((error: unknown) => {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
      throw Errors.conflict('An account with this email already exists. Sign in instead.');
    }
    throw error;
  });
}

export async function updatePlatformTenantStatus(id: string, status: 'active' | 'suspended') {
  const [row] = await getDb().update(tenants).set({ status, updatedAt: new Date() }).where(eq(tenants.id, id)).returning();
  if (!row) throw Errors.notFound('Club not found.');
  return row;
}
