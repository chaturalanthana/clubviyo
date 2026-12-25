import type { NextFunction, Request, Response } from 'express';
import { and, eq, isNull } from 'drizzle-orm';
import { platformAdmins, platformSessions } from '../db/schema/platform.js';
import { getDb } from '../db/client.js';
import { Errors } from '../errors/app-error.js';
import { verifyAccessToken } from '../lib/tokens.js';

export type PlatformAuthAdmin = {
  adminId: string;
  sessionId: string;
  email: string;
  displayName: string;
};

declare global {
  namespace Express {
    interface Request {
      platformAuth?: PlatformAuthAdmin;
    }
  }
}

export async function authenticatePlatform(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.header('authorization');
    if (!header?.startsWith('Bearer ')) {
      next(Errors.unauthenticated());
      return;
    }
    const token = header.slice('Bearer '.length);
    let claims;
    try {
      claims = await verifyAccessToken(token, 'platform');
    } catch {
      next(Errors.unauthenticated('Access token is invalid or expired.'));
      return;
    }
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
    req.platformAuth = {
      adminId: session.adminId,
      sessionId: session.id,
      email: session.email,
      displayName: session.displayName,
    };
    next();
  } catch (error) {
    next(error);
  }
}
