import { and, eq, sql } from 'drizzle-orm';
import type { DbTx } from '../db/types.js';
import { documentSequences } from '../db/schema/master-data.js';

export async function nextDocumentNumber(tx: DbTx, tenantId: string, kind: string, prefix: string) {
  const [row] = await tx
    .select()
    .from(documentSequences)
    .where(and(eq(documentSequences.tenantId, tenantId), eq(documentSequences.kind, kind)))
    .limit(1);
  const nextValue = row?.nextValue ?? 1;
  if (row) {
    await tx
      .update(documentSequences)
      .set({ nextValue: nextValue + 1 })
      .where(and(eq(documentSequences.tenantId, tenantId), eq(documentSequences.kind, kind)));
  } else {
    await tx.insert(documentSequences).values({ tenantId, kind, nextValue: 2 });
  }
  return `${prefix}-${String(nextValue).padStart(4, '0')}`;
}

export async function nextCode(tx: DbTx, tenantId: string, kind: string, prefix: string) {
  return nextDocumentNumber(tx, tenantId, `code:${kind}`, prefix);
}

export function searchText(...parts: Array<string | null | undefined>) {
  return parts
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export { sql };
