import type { NextFunction, Request, Response } from 'express';
import { and, eq, isNull } from 'drizzle-orm';
import { platformAdmins, platformSessions } from '../db/schema/platform.js';
import { getDb } from '../db/client.js';
import { Errors } from '../errors/app-error.js';
import { verifyAccessToken } from '../lib/tokens.js';
import { findActiveSession, findActiveUser } from '../repositories/sessions.js';

export type AuthUser = {
  userId: string;
  sessionId: string;
  email: string;
  displayName: string;
  platformAdminId?: string;
};

declare global {
  namespace Express {
    interface Request {
      auth?: AuthUser;
    }
  }
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.header('authorization');
    if (!header?.startsWith('Bearer ')) {
      next(Errors.unauthenticated());
      return;
    }
    const token = header.slice('Bearer '.length);

    try {
      const claims = await verifyAccessToken(token, 'tenant');
      const session = await findActiveSession(claims.sub, claims.sessionId);
      if (!session || session.expiresAt.getTime() <= Date.now()) {
        next(Errors.unauthenticated('Session is expired or revoked.'));
        return;
      }
      const user = await findActiveUser(claims.sub);
      if (!user || user.status !== 'active') {
        next(Errors.unauthenticated('User is not active.'));
        return;
      }
      if (!user.emailVerifiedAt) {
        next(Errors.emailNotVerified('Verify your email before signing in. Check your inbox, or resend the verification email.'));
        return;
      }
      req.auth = {
        userId: user.id,
        sessionId: session.id,
        email: user.email,
        displayName: user.displayName,
      };
      next();
      return;
    } catch {
      // Fall through to platform token.
    }

    try {
      const claims = await verifyAccessToken(token, 'platform');
      const db = getDb();
      const [session] = await db
        .select({
          id: platformSessions.id,
          expiresAt: platformSessions.expiresAt,
          adminId: platformAdmins.id,
          email: platformAdmins.email,
          displayName: platformAdmins.displayName,
          status: platformAdmins.status,
        })
        .from(platformSessions)
        .innerJoin(platformAdmins, eq(platformAdmins.id, platformSessions.adminId))
        .where(
          and(
            eq(platformSessions.id, claims.sessionId),
            eq(platformSessions.adminId, claims.sub),
            isNull(platformSessions.revokedAt),
          ),
        )
        .limit(1);
      if (!session || session.expiresAt.getTime() <= Date.now() || session.status !== 'active') {
        next(Errors.unauthenticated('Session is expired or revoked.'));
        return;
      }
      req.auth = {
        userId: session.adminId,
        sessionId: session.id,
        email: session.email,
        displayName: session.displayName,
        platformAdminId: session.adminId,
      };
      next();
    } catch {
      next(Errors.unauthenticated('Access token is invalid or expired.'));
    }
  } catch (error) {
    next(error);
  }
}
