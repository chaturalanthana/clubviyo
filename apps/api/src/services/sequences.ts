import { and, eq, sql } from 'drizzle-orm';
import type { DbTx } from '../db/types.js';
import { membershipPlans, namedRegistryTables, seasons, documentSequences } from '../db/schema/master-data.js';
import { members } from '../db/schema/members.js';
import { players, squads, staff } from '../db/schema/rugby.js';
import { Errors } from '../errors/app-error.js';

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

async function codeTaken(tx: DbTx, tenantId: string, kind: string, code: string): Promise<boolean> {
  const tables = {
    members,
    players,
    squads,
    staff,
    seasons,
    plans: membershipPlans,
    ...namedRegistryTables,
  } as const;
  const table = tables[kind as keyof typeof tables];
  if (!table) return false;
  const [row] = await tx
    .select({ code: table.code })
    .from(table)
    .where(and(eq(table.tenantId, tenantId), eq(table.code, code)))
    .limit(1);
  return Boolean(row);
}

export async function nextCode(tx: DbTx, tenantId: string, kind: string, prefix: string) {
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const code = await nextDocumentNumber(tx, tenantId, `code:${kind}`, prefix);
    if (!(await codeTaken(tx, tenantId, kind, code))) return code;
  }
  throw Errors.conflict('Could not allocate a unique code.');
}

export function searchText(...parts: Array<string | null | undefined>) {
  return parts
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export { sql };
