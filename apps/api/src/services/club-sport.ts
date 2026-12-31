import { and, eq, isNull, or, type AnyColumn } from 'drizzle-orm';
import { parameters, sports, templates } from '../db/schema/performance.js';
import { squads } from '../db/schema/rugby.js';
import { tenantSettings } from '../db/schema/tenants.js';
import type { DbTx } from '../db/types.js';
import { Errors } from '../errors/app-error.js';
import { newId } from '../lib/ids.js';

/** A club runs one sport, chosen in its settings. The `sports` row gives that sport an ID other records point to. */
export async function clubSport(tx: DbTx, tenantId: string) {
  const [settings] = await tx
    .select({ code: tenantSettings.sportMode })
    .from(tenantSettings)
    .where(eq(tenantSettings.tenantId, tenantId))
    .limit(1);
  if (!settings) throw Errors.notFound('Club settings not found.');
  const { code } = settings;
  const find = () =>
    tx
      .select()
      .from(sports)
      .where(and(eq(sports.tenantId, tenantId), eq(sports.code, code)))
      .limit(1);
  const [existing] = await find();
  if (existing) return existing;
  await tx
    .insert(sports)
    .values({ id: newId(), tenantId, code, name: code.charAt(0).toUpperCase() + code.slice(1), searchText: code })
    .onConflictDoNothing();
  const [created] = await find();
  return created!;
}

/** The sport ID to store. Callers may leave it out, but may not name a different sport. */
export async function resolveClubSportId(tx: DbTx, tenantId: string, requested: string | null | undefined) {
  const sport = await clubSport(tx, tenantId);
  if (requested && requested !== sport.id) {
    throw Errors.validation(`This club is set up for ${sport.name} only.`, {
      sportId: `Must be the club's sport, ${sport.name}.`,
    });
  }
  return sport.id;
}

/** Leaves out configuration kept from a sport the club used before. */
export function inClubSport(column: AnyColumn, sportId: string) {
  return or(isNull(column), eq(column, sportId));
}

/** Call after the club's sport setting changes. */
export async function applyClubSport(tx: DbTx, tenantId: string) {
  const sport = await clubSport(tx, tenantId);
  const updatedAt = new Date();
  await tx.update(squads).set({ sportId: sport.id, updatedAt }).where(eq(squads.tenantId, tenantId));
  // Phones dropped these while another sport was active, so they must count as changed to be sent again.
  await tx.update(sports).set({ status: 'active', updatedAt }).where(eq(sports.id, sport.id));
  await tx
    .update(parameters)
    .set({ updatedAt })
    .where(and(eq(parameters.tenantId, tenantId), eq(parameters.sportId, sport.id)));
  await tx
    .update(templates)
    .set({ updatedAt })
    .where(and(eq(templates.tenantId, tenantId), eq(templates.sportId, sport.id)));
}
