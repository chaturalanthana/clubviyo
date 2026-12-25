import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { TenantContext } from '../context/tenant.js';
import { withTenantTransaction } from '../db/tenant-tx.js';
import { tenantSettings } from '../db/schema/tenants.js';
import { Errors } from '../errors/app-error.js';

export const DOCUMENT_TEMPLATE_KINDS = ['receipt', 'voucher', 'letter'] as const;

const elementSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.string().min(1).max(40),
  x: z.number().min(-10).max(110),
  y: z.number().min(-10).max(110),
  w: z.number().min(0.5).max(120),
  h: z.number().min(0.2).max(120),
  fontSize: z.number().min(4).max(96).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  font: z.enum(['serif', 'sans']).optional(),
  color: z.string().max(16).optional(),
  text: z.string().max(4000).optional(),
  thickness: z.number().min(0.25).max(12).optional(),
  rows: z.array(z.string().max(40)).max(20).optional(),
  imageData: z.string().max(1_500_000).optional(),
  imageName: z.string().max(120).optional(),
});

const templateSchema = z.object({
  version: z.literal(1),
  elements: z.array(elementSchema).max(60),
});

export const saveDocumentTemplateSchema = z.object({
  kind: z.enum(DOCUMENT_TEMPLATE_KINDS),
  template: templateSchema.nullable(),
});

export const saveCustomDocumentSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  template: templateSchema,
});

export type CustomDocumentRecord = z.infer<typeof saveCustomDocumentSchema>;

function readCustomList(stored: Record<string, unknown>): CustomDocumentRecord[] {
  return Array.isArray(stored.custom) ? (stored.custom as CustomDocumentRecord[]) : [];
}

export async function getDocumentTemplates(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .select({ documentTemplates: tenantSettings.documentTemplates })
      .from(tenantSettings)
      .where(eq(tenantSettings.tenantId, ctx.tenantId))
      .limit(1);
    if (!row) throw Errors.notFound('Club settings not found.');
    const stored = (row.documentTemplates ?? {}) as Record<string, unknown>;
    return {
      receipt: stored.receipt ?? null,
      voucher: stored.voucher ?? null,
      letter: stored.letter ?? null,
      custom: readCustomList(stored),
    };
  });
}

export async function saveDocumentTemplate(ctx: TenantContext, input: z.infer<typeof saveDocumentTemplateSchema>) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .select({ documentTemplates: tenantSettings.documentTemplates })
      .from(tenantSettings)
      .where(eq(tenantSettings.tenantId, ctx.tenantId))
      .limit(1);
    if (!row) throw Errors.notFound('Club settings not found.');
    const next = { ...((row.documentTemplates ?? {}) as Record<string, unknown>) };
    if (input.template) next[input.kind] = input.template;
    else delete next[input.kind];
    await tx
      .update(tenantSettings)
      .set({ documentTemplates: next, updatedAt: new Date() })
      .where(eq(tenantSettings.tenantId, ctx.tenantId));
    return {
      receipt: next.receipt ?? null,
      voucher: next.voucher ?? null,
      letter: next.letter ?? null,
      custom: readCustomList(next),
    };
  });
}

export async function saveCustomDocument(ctx: TenantContext, input: CustomDocumentRecord) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .select({ documentTemplates: tenantSettings.documentTemplates })
      .from(tenantSettings)
      .where(eq(tenantSettings.tenantId, ctx.tenantId))
      .limit(1);
    if (!row) throw Errors.notFound('Club settings not found.');
    const stored = (row.documentTemplates ?? {}) as Record<string, unknown>;
    const existing = readCustomList(stored);
    const idx = existing.findIndex((item) => item.id === input.id);
    if (idx === -1 && existing.length >= 20) {
      throw Errors.validation('Maximum of 20 custom documents reached.');
    }
    const updated =
      idx === -1 ? [...existing, input] : existing.map((item, i) => (i === idx ? input : item));
    const next: Record<string, unknown> = { ...stored, custom: updated };
    await tx
      .update(tenantSettings)
      .set({ documentTemplates: next, updatedAt: new Date() })
      .where(eq(tenantSettings.tenantId, ctx.tenantId));
    return {
      receipt: next.receipt ?? null,
      voucher: next.voucher ?? null,
      letter: next.letter ?? null,
      custom: updated,
    };
  });
}

export async function deleteCustomDocument(ctx: TenantContext, id: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .select({ documentTemplates: tenantSettings.documentTemplates })
      .from(tenantSettings)
      .where(eq(tenantSettings.tenantId, ctx.tenantId))
      .limit(1);
    if (!row) throw Errors.notFound('Club settings not found.');
    const stored = (row.documentTemplates ?? {}) as Record<string, unknown>;
    const updated = readCustomList(stored).filter((item) => item.id !== id);
    const next: Record<string, unknown> = { ...stored, custom: updated };
    await tx
      .update(tenantSettings)
      .set({ documentTemplates: next, updatedAt: new Date() })
      .where(eq(tenantSettings.tenantId, ctx.tenantId));
    return {
      receipt: next.receipt ?? null,
      voucher: next.voucher ?? null,
      letter: next.letter ?? null,
      custom: updated,
    };
  });
}
