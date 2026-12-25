import argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { passwordResetTokens } from '../db/schema/password-reset.js';
import { sessions } from '../db/schema/sessions.js';
import { users } from '../db/schema/users.js';
import { Errors } from '../errors/app-error.js';
import { newId, normalizeEmail, randomToken, sha256 } from '../lib/ids.js';
import { hashRefreshToken, issueRefreshToken, signAccessToken } from '../lib/tokens.js';
import { listMembershipsForUser } from '../repositories/rbac.js';
import { enqueueNotification } from './notifications.js';
import { loadConfig } from '../config.js';

export async function login(input: {
  email: string;
  password: string;
  userAgent?: string;
  ip?: string;
}) {
  const db = getDb();
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.emailNormalized, normalizeEmail(input.email)))
    .limit(1);
  if (!user || user.status !== 'active') {
    throw Errors.unauthenticated('Email or password is incorrect.');
  }
  const ok = await argon2.verify(user.passwordHash, input.password);
  if (!ok) throw Errors.unauthenticated('Email or password is incorrect.');

  const refresh = issueRefreshToken();
  const sessionId = newId();
  await db.insert(sessions).values({
    id: sessionId,
    userId: user.id,
    refreshTokenHash: refresh.hash,
    expiresAt: refresh.expiresAt,
    userAgent: input.userAgent,
    ip: input.ip,
  });
  const memberships = await listMembershipsForUser(user.id);
  return {
    accessToken: await signAccessToken({ sub: user.id, sessionId, aud: 'tenant' }),
    refreshToken: refresh.token,
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      mustChangePassword: Boolean(user.mustChangePassword),
    },
    memberships,
    tenantId: memberships[0]?.tenantId,
  };
}

export async function refreshSession(refreshToken: string | undefined) {
  if (!refreshToken) throw Errors.unauthenticated();
  const db = getDb();
  const [session] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.refreshTokenHash, hashRefreshToken(refreshToken)), isNull(sessions.revokedAt)))
    .limit(1);
  if (!session || session.expiresAt.getTime() <= Date.now()) {
    throw Errors.unauthenticated('Session is expired or revoked.');
  }
  return {
    accessToken: await signAccessToken({ sub: session.userId, sessionId: session.id, aud: 'tenant' }),
  };
}

export async function logout(refreshToken: string | undefined) {
  if (!refreshToken) return;
  const db = getDb();
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(eq(sessions.refreshTokenHash, hashRefreshToken(refreshToken)));
}

export async function requestPasswordReset(email: string) {
  const db = getDb();
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.emailNormalized, normalizeEmail(email)))
    .limit(1);
  const message = 'If an account exists, reset instructions have been sent.';
  if (!user) return { message };
  const token = randomToken();
  await db.insert(passwordResetTokens).values({
    id: newId(),
    userId: user.id,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  const url = `${loadConfig().EMAIL_APP_URL}/reset-password?token=${token}`;
  const memberships = await listMembershipsForUser(user.id);
  const tenantId = memberships[0]?.tenantId;
  if (tenantId) {
    await enqueueNotification({
      tenantId,
      channel: 'email',
      recipient: user.email,
      subject: 'Reset your ClubERP password',
      body: `Reset your password: ${url}`,
    });
  }
  return {
    message,
    resetUrl: loadConfig().isProd ? undefined : url,
  };
}

export async function resetPassword(token: string, password: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(passwordResetTokens)
    .where(and(eq(passwordResetTokens.tokenHash, sha256(token)), isNull(passwordResetTokens.usedAt)))
    .limit(1);
  if (!row || row.expiresAt.getTime() <= Date.now()) {
    throw Errors.validation('Reset link is invalid or expired.');
  }
  await db
    .update(users)
    .set({ passwordHash: await argon2.hash(password), mustChangePassword: false, updatedAt: new Date() })
    .where(eq(users.id, row.userId));
  await db.update(passwordResetTokens).set({ usedAt: new Date() }).where(eq(passwordResetTokens.id, row.id));
  await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, row.userId));
}

export async function changePassword(
  userId: string,
  currentPassword: string | undefined,
  newPassword: string,
) {
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || user.status !== 'active') throw Errors.unauthenticated();
  if (!user.mustChangePassword) {
    if (!currentPassword) {
      throw Errors.validation('Current password is required.');
    }
    const valid = await argon2.verify(user.passwordHash, currentPassword);
    if (!valid) throw Errors.validation('Current password is incorrect.');
  }
  const sameAsCurrent = await argon2.verify(user.passwordHash, newPassword);
  if (sameAsCurrent) {
    throw Errors.validation('New password must be different from your current password.');
  }
  await db
    .update(users)
    .set({ passwordHash: await argon2.hash(newPassword), mustChangePassword: false, updatedAt: new Date() })
    .where(eq(users.id, userId));
}
