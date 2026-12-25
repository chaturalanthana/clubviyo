import { and, eq, isNull } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { sessions } from '../db/schema/sessions.js';
import { users } from '../db/schema/users.js';

export async function findActiveSession(userId: string, sessionId: string) {
  const db = getDb();
  const [session] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .limit(1);
  return session;
}

export async function findActiveUser(userId: string) {
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return user;
}
