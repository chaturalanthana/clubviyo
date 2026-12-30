import { eq } from 'drizzle-orm';
import { Resend } from 'resend';
import { z } from 'zod';
import { loadConfig } from '../config.js';
import type { TenantContext } from '../context/tenant.js';
import { withTenantTransaction } from '../db/tenant-tx.js';
import { tenantSettings, tenants } from '../db/schema/tenants.js';
import { Errors } from '../errors/app-error.js';

function formatSenderFrom(displayName: string | undefined, configuredFrom: string): string {
  const match = configuredFrom.match(/<([^>]+)>/);
  const address = (match?.[1] ?? configuredFrom).trim();
  const cleanName = (displayName ?? '').replace(/[\r\n"<>]/g, '').trim();
  return cleanName ? `${cleanName} <${address}>` : configuredFrom;
}

const pdfAttachmentSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  contentType: z.literal('application/pdf'),
  contentBase64: z.string().min(1),
});

const emailAddressSchema = z.string().trim().email('Enter a valid email.');

export const sendDocumentEmailSchema = z.object({
  to: z.union([emailAddressSchema, z.array(emailAddressSchema).min(1, 'Enter at least one recipient email.').max(20)]),
  cc: z.array(z.string().trim().email('Enter a valid Cc email.')).max(20).optional(),
  subject: z.string().trim().min(1, 'Subject is required.').max(200),
  body: z.string().trim().min(1, 'Message is required.').max(10000),
  attachment: pdfAttachmentSchema.optional(),
  attachments: z.array(pdfAttachmentSchema).max(10).optional(),
});

export type SendDocumentEmailInput = z.infer<typeof sendDocumentEmailSchema>;

export async function sendDocumentEmail(ctx: TenantContext, input: SendDocumentEmailInput) {
  const config = loadConfig();
  const apiKey = config.RESEND_API_KEY?.trim();
  const list = input.attachments ?? (input.attachment ? [input.attachment] : []);
  const toList = Array.isArray(input.to) ? input.to : [input.to];
  if (!apiKey) {
    console.log(
      JSON.stringify({
        event: 'document_email.logged',
        tenantId: ctx.tenantId,
        to: toList,
        cc: input.cc ?? [],
        subject: input.subject,
        filenames: list.map((item) => item.filename),
      }),
    );
    return { ok: true, to: toList.join(', '), mode: 'log' as const };
  }

  const club = await withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .select({
        name: tenants.name,
        legalName: tenantSettings.legalName,
        email: tenantSettings.email,
      })
      .from(tenants)
      .leftJoin(tenantSettings, eq(tenantSettings.tenantId, tenants.id))
      .where(eq(tenants.id, ctx.tenantId))
      .limit(1);
    return row;
  });
  const clubName = club?.legalName?.trim() || club?.name;
  const replyTo = club?.email?.trim() || undefined;
  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from: formatSenderFrom(clubName ?? '', config.RESEND_FROM),
    to: toList,
    cc: input.cc?.length ? input.cc : undefined,
    replyTo,
    subject: input.subject,
    text: input.body,
    attachments: list.map((item) => ({
      filename: item.filename,
      content: Buffer.from(item.contentBase64, 'base64'),
    })),
  });
  if (error) {
    throw Errors.validation('Could not send the email. Please check the addresses and try again.');
  }

  return { ok: true, to: toList.join(', '), mode: 'sent' as const };
}
