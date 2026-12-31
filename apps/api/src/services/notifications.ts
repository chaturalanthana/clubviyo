import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { withTenantTransaction } from '../db/tenant-tx.js';
import { members } from '../db/schema/members.js';
import { notificationLog, notificationOutbox, notificationTemplates } from '../db/schema/notifications.js';
import { players } from '../db/schema/rugby.js';
import { Errors } from '../errors/app-error.js';
import { newId } from '../lib/ids.js';
import type { TenantContext } from '../context/tenant.js';
import { writeAudit } from './audit.js';

export async function enqueueNotification(input: {
  tenantId: string;
  channel: 'email' | 'sms';
  recipient: string;
  subject?: string | null;
  body: string;
  templateId?: string | null;
  payload?: unknown;
}) {
  const db = getDb();
  const id = newId();
  await db.insert(notificationOutbox).values({
    id,
    tenantId: input.tenantId,
    channel: input.channel,
    recipient: input.recipient,
    subject: input.subject ?? null,
    body: input.body,
    templateId: input.templateId ?? null,
    payload: input.payload ?? null,
  });
  return id;
}

export async function listTemplates(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) =>
    tx.select().from(notificationTemplates).where(eq(notificationTemplates.tenantId, ctx.tenantId)),
  );
}

export async function saveTemplate(
  ctx: TenantContext,
  input: {
    name: string;
    channel: 'email' | 'sms';
    subject?: string | null;
    body: string;
    triggerKey?: string | null;
    status?: string;
  },
  id?: string,
) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    if (id) {
      const [row] = await tx
        .update(notificationTemplates)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(notificationTemplates.id, id), eq(notificationTemplates.tenantId, ctx.tenantId)))
        .returning();
      if (!row) throw Errors.notFound('Template not found.');
      return row;
    }
    const [row] = await tx
      .insert(notificationTemplates)
      .values({ id: newId(), tenantId: ctx.tenantId, ...input })
      .returning();
    await writeAudit(tx, ctx, { action: 'create', entityType: 'notification_template', entityId: row!.id });
    return row;
  });
}

export async function broadcast(
  ctx: TenantContext,
  input: {
    channel: 'email' | 'sms';
    audience: 'members' | 'squad' | 'parents';
    squadId?: string | null;
    subject?: string | null;
    body: string;
  },
) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const recipients: string[] = [];
    if (input.audience === 'members') {
      const rows = await tx.select().from(members).where(and(eq(members.tenantId, ctx.tenantId), eq(members.status, 'active')));
      for (const row of rows) {
        if (input.channel === 'email' && row.emailOptIn && row.email) recipients.push(row.email);
        if (input.channel === 'sms' && row.smsOptIn && row.phone) recipients.push(row.phone);
      }
    } else {
      const rows = await tx.select().from(players).where(eq(players.tenantId, ctx.tenantId));
      for (const row of rows) {
        if (input.squadId && row.squadId !== input.squadId) continue;
        if (input.audience === 'parents') {
          if (input.channel === 'email' && row.guardianEmail) recipients.push(row.guardianEmail);
          if (input.channel === 'sms' && row.guardianPhone) recipients.push(row.guardianPhone);
        } else {
          if (input.channel === 'email' && row.email) recipients.push(row.email);
          if (input.channel === 'sms' && row.phone) recipients.push(row.phone);
        }
      }
    }
    for (const recipient of recipients) {
      await tx.insert(notificationOutbox).values({
        id: newId(),
        tenantId: ctx.tenantId,
        channel: input.channel,
        recipient,
        subject: input.subject ?? null,
        body: input.body,
      });
    }
    await writeAudit(tx, ctx, {
      action: 'broadcast',
      entityType: 'notification',
      entityId: ctx.tenantId,
      entityLabel: `${recipients.length} recipients`,
    });
    return { queued: recipients.length };
  });
}

export async function listOutbox(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) =>
    tx
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.tenantId, ctx.tenantId))
      .orderBy(desc(notificationOutbox.createdAt))
      .limit(200),
  );
}

export async function listLog(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) =>
    tx
      .select()
      .from(notificationLog)
      .where(eq(notificationLog.tenantId, ctx.tenantId))
      .orderBy(desc(notificationLog.createdAt))
      .limit(200),
  );
}

export async function retryOutbox(ctx: TenantContext, id: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .update(notificationOutbox)
      .set({ status: 'queued', lastError: null, availableAt: new Date(), updatedAt: new Date() })
      .where(and(eq(notificationOutbox.id, id), eq(notificationOutbox.tenantId, ctx.tenantId)))
      .returning();
    if (!row) throw Errors.notFound('Notification not found.');
    return row;
  });
}
