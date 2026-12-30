import argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { withTransaction } from '../db/tenant-tx.js';
import { emailVerificationTokens } from '../db/schema/email-verification.js';
import { passwordResetTokens } from '../db/schema/password-reset.js';
import { sessions } from '../db/schema/sessions.js';
import { users } from '../db/schema/users.js';
import { Errors } from '../errors/app-error.js';
import { newId, normalizeEmail, randomToken, sha256 } from '../lib/ids.js';
import { logger } from '../lib/logger.js';
import { hashRefreshToken, issueRefreshToken, signAccessToken } from '../lib/tokens.js';
import { listMembershipsForUser } from '../repositories/rbac.js';
import { sendPasswordResetEmail } from './password-reset-email.js';
import { sendVerificationEmail } from './verification-email.js';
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
  if (!user.emailVerifiedAt) {
    throw Errors.emailNotVerified('Verify your email before signing in. Check your inbox, or resend the verification email.');
  }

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
  const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  if (!user || user.status !== 'active') throw Errors.unauthenticated();
  if (!user.emailVerifiedAt) {
    throw Errors.emailNotVerified('Verify your email before signing in. Check your inbox, or resend the verification email.');
  }
  return {
    accessToken: await signAccessToken({ sub: session.userId, sessionId: session.id, aud: 'tenant' }),
  };
}

export async function issueEmailVerification(userId: string) {
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw Errors.notFound('Account not found.');
  if (user.emailVerifiedAt) {
    return { message: 'This email is already verified. Sign in to continue.' };
  }
  await db
    .update(emailVerificationTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(emailVerificationTokens.userId, user.id), isNull(emailVerificationTokens.usedAt)));
  const token = randomToken();
  await db.insert(emailVerificationTokens).values({
    id: newId(),
    userId: user.id,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });
  const verifyUrl = `${loadConfig().EMAIL_APP_URL.replace(/\/+$/, '')}/verify-email?token=${token}`;
  const memberships = await listMembershipsForUser(user.id);
  await sendVerificationEmail({
    to: user.email,
    displayName: user.displayName,
    clubName: memberships[0]?.tenantName ?? 'ClubViYo',
    verifyUrl,
  });
  return {
    message: 'A verification email has been sent. Verify your email before signing in.',
  };
}

export async function resendEmailVerification(email: string, password: string) {
  const db = getDb();
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.emailNormalized, normalizeEmail(email)))
    .limit(1);
  if (!user || user.status !== 'active') {
    throw Errors.unauthenticated('Email or password is incorrect.');
  }
  const ok = await argon2.verify(user.passwordHash, password);
  if (!ok) throw Errors.unauthenticated('Email or password is incorrect.');
  if (user.emailVerifiedAt) {
    throw Errors.invalidState('This email is already verified. Sign in to continue.');
  }
  return issueEmailVerification(user.id);
}

export async function verifyEmail(token: string) {
  const db = getDb();
  const tokenHash = sha256(token);
  const [row] = await db
    .select()
    .from(emailVerificationTokens)
    .where(eq(emailVerificationTokens.tokenHash, tokenHash))
    .limit(1);
  if (!row || row.expiresAt.getTime() <= Date.now()) {
    throw Errors.validation('Verification link is invalid or expired. Request a new email from the sign-in page.');
  }
  const [user] = await db.select().from(users).where(eq(users.id, row.userId)).limit(1);
  if (!user) {
    throw Errors.validation('Verification link is invalid or expired. Request a new email from the sign-in page.');
  }
  if (user.emailVerifiedAt) {
    if (!row.usedAt) {
      await db.update(emailVerificationTokens).set({ usedAt: new Date() }).where(eq(emailVerificationTokens.id, row.id));
    }
    return { message: 'Email verified. You can sign in now.' };
  }
  if (row.usedAt) {
    throw Errors.validation('Verification link is invalid or expired. Request a new email from the sign-in page.');
  }
  await db
    .update(users)
    .set({ emailVerifiedAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, row.userId));
  await db.update(emailVerificationTokens).set({ usedAt: new Date() }).where(eq(emailVerificationTokens.id, row.id));
  return { message: 'Email verified. You can sign in now.' };
}

export async function logout(refreshToken: string | undefined) {
  if (!refreshToken) return;
  const db = getDb();
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(eq(sessions.refreshTokenHash, hashRefreshToken(refreshToken)));
}

const pendingPasswordResets = new Set<Promise<void>>();

/**
 * The response must not reveal whether the email has an account. Work that only happens for real accounts
 * therefore runs after the response, where its duration and failures are not visible to the caller.
 */
export async function requestPasswordReset(email: string) {
  const [user] = await getDb()
    .select()
    .from(users)
    .where(eq(users.emailNormalized, normalizeEmail(email)))
    .limit(1);
  if (user?.status === 'active') {
    const pending = issuePasswordReset(user)
      .catch((error: unknown) => {
        logger.error({ err: error, event: 'password_reset.failed', userId: user.id });
      })
      .finally(() => pendingPasswordResets.delete(pending));
    pendingPasswordResets.add(pending);
  }
  return { message: 'If an account exists, reset instructions have been sent.' };
}

export async function passwordResetsSettled(): Promise<void> {
  await Promise.all(pendingPasswordResets);
}

async function issuePasswordReset(user: typeof users.$inferSelect): Promise<void> {
  const token = randomToken();
  await withTransaction(async (tx) => {
    // Serialises overlapping requests for one account, so only the newest link stays valid.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for('update');
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));
    await tx.insert(passwordResetTokens).values({
      id: newId(),
      userId: user.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
  });
  const url = `${loadConfig().EMAIL_APP_URL.replace(/\/+$/, '')}/reset-password?token=${token}`;
  const memberships = await listMembershipsForUser(user.id);
  await sendPasswordResetEmail({
    to: user.email,
    displayName: user.displayName,
    clubName: memberships[0]?.tenantName ?? 'ClubViYo',
    resetUrl: url,
  });
}

async function findValidPasswordReset(token: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(passwordResetTokens)
    .where(and(eq(passwordResetTokens.tokenHash, sha256(token)), isNull(passwordResetTokens.usedAt)))
    .limit(1);
  if (!row || row.expiresAt.getTime() <= Date.now()) {
    throw Errors.validation('This reset link is invalid or expired. Request a new email from the sign-in page.');
  }
  const [user] = await db.select().from(users).where(eq(users.id, row.userId)).limit(1);
  if (!user || user.status !== 'active') {
    throw Errors.validation('This reset link is invalid or expired. Request a new email from the sign-in page.');
  }
  return { row, user };
}

export async function verifyPasswordReset(token: string) {
  const { user } = await findValidPasswordReset(token);
  return {
    message: 'Email verified. Choose a new password to finish resetting your account.',
    email: user.email,
  };
}

export async function resetPassword(token: string, password: string) {
  const db = getDb();
  const { row, user } = await findValidPasswordReset(token);
  await db
    .update(users)
    .set({
      passwordHash: await argon2.hash(password),
      mustChangePassword: false,
      emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
      updatedAt: new Date(),
    })
    .where(eq(users.id, user.id));
  await db.update(passwordResetTokens).set({ usedAt: new Date() }).where(eq(passwordResetTokens.id, row.id));
  await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, user.id));
  return { message: 'Password updated. You can sign in now.' };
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
