import {
  NAMED_REGISTRIES,
  addBillingCycle,
  calendarDateSchema,
  resolveMemberStatus,
  type CreateExpense,
  type CreateIncome,
  type NamedRegistryKey,
  type SquadPlayers,
  type UpdateExpense,
  type UpdateIncome,
  type UpdateSquad,
} from '@cluberp/shared';
import { and, desc, eq, ilike, inArray, ne, sql, type SQL } from 'drizzle-orm';
import type { TenantContext } from '../context/tenant.js';
import { withTenantTransaction } from '../db/tenant-tx.js';
import type { DbTx } from '../db/types.js';
import {
  documentSequences,
  membershipPlans,
  namedRegistryTables,
  seasons,
} from '../db/schema/master-data.js';
import { members, subscriptionDues, subscriptionPayments, subscriptions } from '../db/schema/members.js';
import { memberContactPreferences } from '../db/schema/notifications.js';
import { expenses, income } from '../db/schema/finance.js';
import {
  fixtures,
  injuries,
  matchEvents,
  matchResults,
  matchSquad,
  players,
  squads,
  staff,
  staffSquads,
  trainingAttendance,
  trainingSessions,
} from '../db/schema/rugby.js';
import { tenantSettings, tenants } from '../db/schema/tenants.js';
import { Errors } from '../errors/app-error.js';
import { isForeignKeyViolation } from '../errors/client-error.js';
import { listResponse, pageSlice, parseListQuery } from '../lib/list-query.js';
import { newId } from '../lib/ids.js';
import { logger } from '../lib/logger.js';
import { writeAudit } from './audit.js';
import {
  assertSquadAccess,
  canEditMedical,
  canViewMedical,
  redactPlayerMedical,
  squadIdsForQuery,
} from './access.js';
import { memberships } from '../db/schema/rbac.js';
import { editedBy, editorId, hasUnseenEdit, isSuperseded, lockTenantSync, queuedEdit } from './edit-conflicts.js';
import { applyClubSport, resolveClubSportId } from './club-sport.js';
import { assertStatusOption, attendanceRatePercent, loadAttendanceCounter } from './status-options.js';
import { sendMemberWelcomeEmail } from './member-welcome-email.js';
import { sendSubscriptionPaymentEmail } from './subscription-payment-email.js';
import { enqueueNotification } from './notifications.js';
import { nextCode, nextDocumentNumber, searchText } from './sequences.js';
import { renderDocumentPdf, resolveTemplate, type SavedTemplates } from '../lib/document-templates.js';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function money(value: string | number | null | undefined) {
  return Number(value ?? 0).toFixed(2);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(value: string) {
  return UUID_RE.test(value);
}

async function requireClubSquad(tx: DbTx, ctx: TenantContext, squadId: string) {
  const [squad] = await tx
    .select({ id: squads.id })
    .from(squads)
    .where(and(eq(squads.id, squadId), eq(squads.tenantId, ctx.tenantId)))
    .limit(1);
  if (!squad) throw Errors.notFound('Squad not found.');
  assertSquadAccess(ctx, squad.id, 'Squad not found.');
  return squad;
}

const CLUB_REFERENCES = {
  ageGroupId: { table: namedRegistryTables['age-groups'], label: 'Age group' },
  positionId: { table: namedRegistryTables['player-positions'], label: 'Position' },
  seasonId: { table: seasons, label: 'Season' },
  competitionId: { table: namedRegistryTables.competitions, label: 'Competition' },
  opponentId: { table: namedRegistryTables['opposition-teams'], label: 'Opponent' },
  venueId: { table: namedRegistryTables.venues, label: 'Venue' },
  injuryTypeId: { table: namedRegistryTables['injury-types'], label: 'Injury type' },
  staffRoleId: { table: namedRegistryTables['staff-roles'], label: 'Role' },
  paymentMethodId: { table: namedRegistryTables['payment-methods'], label: 'Payment method' },
} as const;
type ClubReference = keyof typeof CLUB_REFERENCES;
type ReferenceTable = (typeof CLUB_REFERENCES)[ClubReference]['table'] | (typeof namedRegistryTables)[NamedRegistryKey];

async function requireClubReference(
  tx: DbTx,
  ctx: TenantContext,
  field: string,
  id: string | null | undefined,
  { table, label }: { table: ReferenceTable; label: string },
) {
  if (!id) return;
  const [row] = await tx
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.id, id), eq(table.tenantId, ctx.tenantId)))
    .limit(1);
  if (!row) throw Errors.validation(`${label} not found.`, { [field]: `Unknown ${label.toLowerCase()}.` });
}

async function requireClubReferences(
  tx: DbTx,
  ctx: TenantContext,
  input: Partial<Record<ClubReference, string | null | undefined>>,
) {
  for (const field of Object.keys(input) as ClubReference[]) {
    await requireClubReference(tx, ctx, field, input[field], CLUB_REFERENCES[field]);
  }
}

async function requireClubPlayer(tx: DbTx, ctx: TenantContext, playerId: string) {
  const [player] = await tx
    .select()
    .from(players)
    .where(and(eq(players.id, playerId), eq(players.tenantId, ctx.tenantId)))
    .limit(1);
  if (!player) throw Errors.notFound('Player not found.');
  assertSquadAccess(ctx, player.squadId, 'Player not found.');
  return player;
}

async function requireClubSession(tx: DbTx, ctx: TenantContext, sessionId: string) {
  const [session] = await tx
    .select()
    .from(trainingSessions)
    .where(and(eq(trainingSessions.id, sessionId), eq(trainingSessions.tenantId, ctx.tenantId)))
    .limit(1);
  if (!session) throw Errors.notFound('Training session not found.');
  assertSquadAccess(ctx, session.squadId, 'Training session not found.');
  return session;
}

async function requireClubFixture(tx: DbTx, ctx: TenantContext, fixtureId: string) {
  const [fixture] = await tx
    .select()
    .from(fixtures)
    .where(and(eq(fixtures.id, fixtureId), eq(fixtures.tenantId, ctx.tenantId)))
    .limit(1);
  if (!fixture) throw Errors.notFound('Fixture not found.');
  assertSquadAccess(ctx, fixture.squadId, 'Fixture not found.');
  return fixture;
}

function namedRecord(row: { id: string; code: string; name: string; status: string; createdAt: Date }) {
  return { id: row.id, code: row.code, name: row.name, status: row.status, createdAt: row.createdAt.toISOString() };
}

export async function listNamed(ctx: TenantContext, key: NamedRegistryKey, raw: Record<string, unknown>) {
  const registry = NAMED_REGISTRIES.find((item) => item.key === key);
  if (!registry) throw Errors.notFound('Registry not found.');
  const table = namedRegistryTables[key];
  const query = parseListQuery(raw, {
    allowedSortFields: ['createdAt', 'name', 'code'],
    allowedFilterKeys: ['status'],
    defaultSort: 'createdAt.desc',
    pagination: 'offset',
  });
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const filters = [eq(table.tenantId, ctx.tenantId)];
    if (query.filters.status) filters.push(eq(table.status, query.filters.status));
    if (query.search) filters.push(ilike(table.searchText, `%${query.search.toLowerCase()}%`));
    const rows = await tx
      .select()
      .from(table)
      .where(and(...filters))
      .orderBy(desc(table.createdAt), desc(table.id))
      .limit(query.limit + 1)
      .offset(query.offset);
    const sliced = pageSlice(rows, query.limit);
    return listResponse({
      items: sliced.items.map(namedRecord),
      limit: query.limit,
      offset: query.offset,
      total: await tx.$count(table, and(...filters)),
      sort: query.sort,
      filters: query.filters,
      hasMore: sliced.hasMore,
    });
  });
}

export async function nextNamedCode(ctx: TenantContext, key: NamedRegistryKey) {
  const registry = NAMED_REGISTRIES.find((item) => item.key === key);
  if (!registry) throw Errors.notFound();
  return withTenantTransaction(ctx.tenantId, async (tx) => ({
    code: await nextCode(tx, ctx.tenantId, key, registry.prefix),
  }));
}

export async function createNamed(ctx: TenantContext, key: NamedRegistryKey, name: string) {
  const registry = NAMED_REGISTRIES.find((item) => item.key === key);
  if (!registry) throw Errors.notFound();
  const table = namedRegistryTables[key];
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const code = await nextCode(tx, ctx.tenantId, key, registry.prefix);
    const [row] = await tx
      .insert(table)
      .values({ id: newId(), tenantId: ctx.tenantId, code, name, searchText: name.toLowerCase() })
      .returning();
    await writeAudit(tx, ctx, { action: 'create', entityType: key, entityId: row!.id, entityLabel: name });
    return row;
  });
}

export async function updateNamed(
  ctx: TenantContext,
  key: NamedRegistryKey,
  id: string,
  input: { name?: string; status?: string },
) {
  const table = namedRegistryTables[key];
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .update(table)
      .set({
        ...(input.name ? { name: input.name, searchText: input.name.toLowerCase() } : {}),
        ...(input.status ? { status: input.status } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(table.id, id), eq(table.tenantId, ctx.tenantId)))
      .returning();
    if (!row) throw Errors.notFound();
    return row;
  });
}

/** Returns the record, now inactive, when other records use it, and null when it was deleted. */
export async function deleteNamed(ctx: TenantContext, key: NamedRegistryKey, id: string) {
  const table = namedRegistryTables[key];
  const ownRecord = and(eq(table.id, id), eq(table.tenantId, ctx.tenantId));
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    try {
      // The nested transaction is a savepoint. Without it a refused delete aborts the whole transaction.
      const deleted = await tx.transaction((nested) => nested.delete(table).where(ownRecord).returning({ id: table.id }));
      if (deleted.length === 0) throw Errors.notFound();
      return null;
    } catch (error) {
      if (!isForeignKeyViolation(error)) throw error;
    }
    const [kept] = await tx.update(table).set({ status: 'inactive', updatedAt: new Date() }).where(ownRecord).returning();
    if (!kept) throw Errors.notFound();
    return namedRecord(kept);
  });
}

export async function getClubSettings(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, ctx.tenantId)).limit(1);
    if (!row) throw Errors.notFound('Club settings not found.');
    return row;
  });
}

export async function updateClubSettings(ctx: TenantContext, input: Record<string, unknown>) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [current] = await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, ctx.tenantId)).limit(1);
    if (!current) throw Errors.notFound('Club settings not found.');
    const nextNormal = typeof input.offlineNormalHours === 'number' ? input.offlineNormalHours : current.offlineNormalHours;
    const nextMedical = typeof input.offlineMedicalHours === 'number' ? input.offlineMedicalHours : current.offlineMedicalHours;
    if (nextMedical > nextNormal) {
      throw Errors.validation('Medical offline hours cannot be longer than normal offline hours.', {
        offlineMedicalHours: 'Must be less than or equal to normal offline hours.',
      });
    }
    const [row] = await tx
      .update(tenantSettings)
      .set({ ...input, updatedAt: new Date() } as typeof tenantSettings.$inferInsert)
      .where(eq(tenantSettings.tenantId, ctx.tenantId))
      .returning();
    if (row!.sportMode !== current.sportMode) await applyClubSport(tx, ctx.tenantId);
    return row;
  });
}

export async function listSeasons(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, (tx) =>
    tx.select().from(seasons).where(eq(seasons.tenantId, ctx.tenantId)).orderBy(desc(seasons.createdAt)),
  );
}

export async function saveSeason(
  ctx: TenantContext,
  input: { name: string; startDate: string; endDate: string; status?: string },
  id?: string,
) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    if (id) {
      const [row] = await tx
        .update(seasons)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(seasons.id, id), eq(seasons.tenantId, ctx.tenantId)))
        .returning();
      if (!row) throw Errors.notFound();
      return row;
    }
    const code = await nextCode(tx, ctx.tenantId, 'seasons', 'SEA');
    const [row] = await tx.insert(seasons).values({ id: newId(), tenantId: ctx.tenantId, code, ...input }).returning();
    return row;
  });
}

export async function listPlans(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, (tx) =>
    tx.select().from(membershipPlans).where(eq(membershipPlans.tenantId, ctx.tenantId)).orderBy(desc(membershipPlans.createdAt)),
  );
}

export async function savePlan(
  ctx: TenantContext,
  input: { name: string; fee: string; billingCycle: string; graceDays: number; status?: string },
  id?: string,
) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    if (id) {
      const [row] = await tx
        .update(membershipPlans)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(membershipPlans.id, id), eq(membershipPlans.tenantId, ctx.tenantId)))
        .returning();
      if (!row) throw Errors.notFound();
      return row;
    }
    const code = await nextCode(tx, ctx.tenantId, 'plans', 'PLN');
    const [row] = await tx
      .insert(membershipPlans)
      .values({ id: newId(), tenantId: ctx.tenantId, code, ...input })
      .returning();
    return row;
  });
}

async function memberStatus(tx: DbTx, tenantId: string, member: { id: string; status: string }) {
  const [sub] = await tx
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.tenantId, tenantId), eq(subscriptions.memberId, member.id)))
    .orderBy(desc(subscriptions.endDate))
    .limit(1);
  const inactive = member.status === 'inactive';
  if (!sub) return { status: inactive ? ('inactive' as const) : ('lapsed' as const), subscription: null, plan: null, due: null };
  const [plan] = await tx.select().from(membershipPlans).where(eq(membershipPlans.id, sub.planId)).limit(1);
  const [due] = await tx
    .select()
    .from(subscriptionDues)
    .where(and(eq(subscriptionDues.subscriptionId, sub.id), eq(subscriptionDues.status, 'unpaid')))
    .orderBy(desc(subscriptionDues.dueDate))
    .limit(1);
  const status = inactive ? ('inactive' as const) : resolveMemberStatus({
    today: todayIso(),
    endDate: sub.endDate,
    graceDays: plan?.graceDays ?? 0,
    hasUnpaidDue: Boolean(due),
    dueDate: due?.dueDate ?? null,
  });
  return { status, subscription: sub, plan, due };
}

export async function listMembers(ctx: TenantContext, raw: Record<string, unknown>) {
  const query = parseListQuery(raw, {
    allowedSortFields: ['createdAt', 'lastName'],
    // `status` is the subscription status. `recordStatus` is whether the member is active or inactive.
    allowedFilterKeys: ['status', 'recordStatus'],
    defaultSort: 'createdAt.desc',
    pagination: 'offset',
  });
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const filters = [eq(members.tenantId, ctx.tenantId)];
    if (query.filters.recordStatus) filters.push(eq(members.status, query.filters.recordStatus));
    if (query.search) filters.push(ilike(members.searchText, `%${query.search.toLowerCase()}%`));
    const rows = await tx
      .select()
      .from(members)
      .where(and(...filters))
      .orderBy(desc(members.createdAt), desc(members.id))
      .limit(query.limit + 1)
      .offset(query.offset);
    const sliced = pageSlice(rows, query.limit);
    const items = [];
    for (const row of sliced.items) {
      const computed = await memberStatus(tx, ctx.tenantId, row);
      if (query.filters.status && computed.status !== query.filters.status) continue;
      items.push({
        ...row,
        subscriptionStatus: computed.status,
        planName: computed.plan?.name ?? null,
        endDate: computed.subscription?.endDate ?? null,
        createdAt: row.createdAt.toISOString(),
      });
    }
    return listResponse({
      items,
      limit: query.limit,
      offset: query.offset,
      // The subscription status is worked out after paging, so there is no total for that filter.
      total: query.filters.status ? undefined : await tx.$count(members, and(...filters)),
      sort: query.sort,
      filters: query.filters,
      hasMore: sliced.hasMore,
    });
  });
}

export async function getMember(ctx: TenantContext, idOrCode: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .select()
      .from(members)
      .where(
        and(
          isUuid(idOrCode) ? eq(members.id, idOrCode) : eq(members.code, idOrCode.toUpperCase()),
          eq(members.tenantId, ctx.tenantId),
        ),
      )
      .limit(1);
    if (!row) throw Errors.notFound('Member not found.');
    const computed = await memberStatus(tx, ctx.tenantId, row);
    const dues = await tx
      .select()
      .from(subscriptionDues)
      .where(and(eq(subscriptionDues.tenantId, ctx.tenantId), eq(subscriptionDues.memberId, row.id)))
      .orderBy(desc(subscriptionDues.dueDate));
    const payments = await tx
      .select()
      .from(subscriptionPayments)
      .where(and(eq(subscriptionPayments.tenantId, ctx.tenantId), eq(subscriptionPayments.memberId, row.id)))
      .orderBy(desc(subscriptionPayments.createdAt));
    return { ...row, ...computed, dues, payments };
  });
}

async function sendNewMemberWelcome(ctx: TenantContext, row: typeof members.$inferSelect) {
  const email = row.email?.trim();
  if (!email || row.emailOptIn === false) return;
  try {
    const profile = await withTenantTransaction(ctx.tenantId, async (tx) => {
      const [club] = await tx
        .select({
          name: tenants.name,
          legalName: tenantSettings.legalName,
          email: tenantSettings.email,
          mobile: tenantSettings.mobile,
          addressLine1: tenantSettings.addressLine1,
          city: tenantSettings.city,
          country: tenantSettings.country,
          logoData: tenantSettings.logoData,
        })
        .from(tenants)
        .leftJoin(tenantSettings, eq(tenantSettings.tenantId, tenants.id))
        .where(eq(tenants.id, ctx.tenantId))
        .limit(1);
      return club;
    });
    await sendMemberWelcomeEmail({
      to: email,
      firstName: row.firstName,
      lastName: row.lastName,
      memberCode: row.code,
      joinedOn: row.joinedOn,
      clubName: profile?.legalName?.trim() || profile?.name || 'Your club',
      clubEmail: profile?.email,
      clubPhone: profile?.mobile,
      clubAddress: [profile?.addressLine1, profile?.city, profile?.country].map((part) => part?.trim()).filter(Boolean).join(', '),
      clubLogoData: profile?.logoData,
    });
  } catch (error) {
    logger.error({ err: error, event: 'member_welcome_email.failed', memberId: row.id });
  }
}

export async function saveMember(ctx: TenantContext, input: Record<string, unknown>, id?: string) {
  const row = await withTenantTransaction(ctx.tenantId, async (tx) => {
    const firstName = String(input.firstName ?? '');
    const lastName = String(input.lastName ?? '');
    const joinedOn = (input.joinedOn as string) || undefined;
    const payload = {
      firstName,
      lastName,
      email: (input.email as string) || null,
      phone: (input.phone as string) || null,
      address: (input.address as string) || null,
      designation: (input.designation as string) || null,
      company: (input.company as string) || null,
      batchYear: typeof input.batchYear === 'number' ? input.batchYear : null,
      photoData: (input.photoData as string) || null,
      ...(joinedOn ? { joinedOn } : {}),
      // When undefined, an update keeps the saved value and an insert uses the column default (opted in, active).
      emailOptIn: input.emailOptIn as boolean | undefined,
      smsOptIn: input.smsOptIn as boolean | undefined,
      status: input.status as string | undefined,
      searchText: searchText(firstName, lastName, input.email as string, input.phone as string),
      updatedAt: new Date(),
    };
    if (id) {
      const [updated] = await tx
        .update(members)
        .set(payload)
        .where(
          and(isUuid(id) ? eq(members.id, id) : eq(members.code, id.toUpperCase()), eq(members.tenantId, ctx.tenantId)),
        )
        .returning();
      if (!updated) throw Errors.notFound();
      return updated;
    }
    const code = await nextCode(tx, ctx.tenantId, 'members', 'MEM');
    const [created] = await tx
      .insert(members)
      .values({ id: newId(), tenantId: ctx.tenantId, code, ...payload, joinedOn: joinedOn ?? todayIso() })
      .returning();
    return created;
  });
  if (!id && row) await sendNewMemberWelcome(ctx, row);
  return row;
}

export async function setMembersStatus(ctx: TenantContext, input: { memberIds: string[]; status: 'active' | 'inactive' }) {
  const ids = [...new Set(input.memberIds)];
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const rows = await tx
      .update(members)
      .set({ status: input.status, updatedAt: new Date() })
      .where(and(eq(members.tenantId, ctx.tenantId), inArray(members.id, ids)))
      .returning();
    if (rows.length !== ids.length) throw Errors.notFound('One or more members were not found.');
    for (const row of rows) {
      await writeAudit(tx, ctx, {
        action: input.status === 'active' ? 'activate' : 'deactivate',
        entityType: 'member',
        entityId: row.id,
        entityLabel: `${row.firstName} ${row.lastName} (${row.code})`,
      });
    }
    return { updated: rows.length };
  });
}

/** Members with payments or income are made inactive instead, so the accounts still say who paid. */
export async function removeMembers(ctx: TenantContext, input: { memberIds: string[] }) {
  const ids = [...new Set(input.memberIds)];
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const rows = await tx
      .select()
      .from(members)
      .where(and(eq(members.tenantId, ctx.tenantId), inArray(members.id, ids)))
      .orderBy(members.id)
      // A payment being recorded at the same moment finishes first, and is then counted below.
      .for('update');
    if (rows.length !== ids.length) throw Errors.notFound('One or more members were not found.');
    const paid = await tx
      .select({ memberId: subscriptionPayments.memberId })
      .from(subscriptionPayments)
      .where(and(eq(subscriptionPayments.tenantId, ctx.tenantId), inArray(subscriptionPayments.memberId, ids)));
    const received = await tx
      .select({ memberId: income.memberId })
      .from(income)
      .where(and(eq(income.tenantId, ctx.tenantId), inArray(income.memberId, ids)));
    const withRecords = new Set([...paid, ...received].map((row) => row.memberId));
    const kept = ids.filter((id) => withRecords.has(id));
    const deleted = ids.filter((id) => !withRecords.has(id));
    if (kept.length) {
      await tx
        .update(members)
        .set({ status: 'inactive', updatedAt: new Date() })
        .where(and(eq(members.tenantId, ctx.tenantId), inArray(members.id, kept)));
    }
    if (deleted.length) {
      for (const table of [subscriptionDues, subscriptions, memberContactPreferences]) {
        await tx.delete(table).where(and(eq(table.tenantId, ctx.tenantId), inArray(table.memberId, deleted)));
      }
      await tx.delete(members).where(and(eq(members.tenantId, ctx.tenantId), inArray(members.id, deleted)));
    }
    for (const row of rows) {
      await writeAudit(tx, ctx, {
        action: withRecords.has(row.id) ? 'deactivate' : 'delete',
        entityType: 'member',
        entityId: row.id,
        entityLabel: `${row.firstName} ${row.lastName} (${row.code})`,
      });
    }
    return { deleted, madeInactive: kept };
  });
}

function requireActiveMember(member: { firstName: string; lastName: string; status: string }) {
  if (member.status !== 'inactive') return;
  throw Errors.invalidState(`${`${member.firstName} ${member.lastName}`.trim()} is inactive. Make them active first.`);
}

function subscriptionEndDate(field: string, startDate: string, cycle: string) {
  const endDate = addBillingCycle(startDate.slice(0, 10), cycle as 'monthly' | 'quarterly' | 'annual');
  if (!calendarDateSchema.safeParse(endDate).success) {
    throw Errors.validation('Enter an earlier date.', { [field]: 'The subscription would end too late.' });
  }
  return endDate;
}

export async function assignSubscription(ctx: TenantContext, memberId: string, planId: string, startDate: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [plan] = await tx
      .select()
      .from(membershipPlans)
      .where(and(eq(membershipPlans.id, planId), eq(membershipPlans.tenantId, ctx.tenantId)))
      .limit(1);
    if (!plan) throw Errors.notFound('Plan not found.');
    const [member] = await tx
      .select({ firstName: members.firstName, lastName: members.lastName, status: members.status })
      .from(members)
      .where(and(eq(members.id, memberId), eq(members.tenantId, ctx.tenantId)))
      .limit(1);
    if (!member) throw Errors.notFound('Member not found.');
    requireActiveMember(member);
    const endDate = subscriptionEndDate('startDate', startDate, plan.billingCycle);
    const subscriptionId = newId();
    await tx.insert(subscriptions).values({
      id: subscriptionId,
      tenantId: ctx.tenantId,
      memberId,
      planId,
      startDate,
      endDate,
    });
    await tx.insert(subscriptionDues).values({
      id: newId(),
      tenantId: ctx.tenantId,
      memberId,
      subscriptionId,
      amount: plan.fee,
      dueDate: startDate,
    });
    return { subscriptionId, endDate };
  });
}

export async function listSubscriptionOptions(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const plans = await tx
      .select({
        id: membershipPlans.id,
        name: membershipPlans.name,
        fee: membershipPlans.fee,
        billingCycle: membershipPlans.billingCycle,
        status: membershipPlans.status,
      })
      .from(membershipPlans)
      .where(and(eq(membershipPlans.tenantId, ctx.tenantId), eq(membershipPlans.status, 'active')))
      .orderBy(desc(membershipPlans.createdAt));
    const paymentMethods = await tx
      .select({
        id: namedRegistryTables['payment-methods'].id,
        name: namedRegistryTables['payment-methods'].name,
      })
      .from(namedRegistryTables['payment-methods'])
      .where(eq(namedRegistryTables['payment-methods'].tenantId, ctx.tenantId));
    const [settings] = await tx
      .select({ baseCurrency: tenantSettings.baseCurrency })
      .from(tenantSettings)
      .where(eq(tenantSettings.tenantId, ctx.tenantId))
      .limit(1);
    return {
      plans,
      paymentMethods,
      currency: settings?.baseCurrency ?? 'LKR',
    };
  });
}

export async function renewMemberSubscriptions(
  ctx: TenantContext,
  input: { memberIds: string[]; planId: string; paidOn: string; paymentMethodId?: string | null },
) {
  const uniqueIds = [...new Set(input.memberIds)];
  const result = await withTenantTransaction(ctx.tenantId, async (tx) => {
    const [plan] = await tx
      .select()
      .from(membershipPlans)
      .where(and(eq(membershipPlans.id, input.planId), eq(membershipPlans.tenantId, ctx.tenantId)))
      .limit(1);
    if (!plan) throw Errors.notFound('Plan not found.');
    if (plan.status !== 'active') throw Errors.invalidState('Select an active membership plan.');
    await requireClubReferences(tx, ctx, { paymentMethodId: input.paymentMethodId });
    const memberRows = await tx
      .select()
      .from(members)
      .where(and(eq(members.tenantId, ctx.tenantId), inArray(members.id, uniqueIds)));
    if (memberRows.length !== uniqueIds.length) throw Errors.notFound('One or more members were not found.');
    memberRows.forEach(requireActiveMember);
    const endDate = subscriptionEndDate('paidOn', input.paidOn, plan.billingCycle);
    const categoryId = await ensureIncomeCategory(tx, ctx.tenantId);
    const [settings] = await tx
      .select({
        legalName: tenantSettings.legalName,
        email: tenantSettings.email,
        mobile: tenantSettings.mobile,
        addressLine1: tenantSettings.addressLine1,
        city: tenantSettings.city,
        country: tenantSettings.country,
        logoData: tenantSettings.logoData,
        baseCurrency: tenantSettings.baseCurrency,
        documentTemplates: tenantSettings.documentTemplates,
      })
      .from(tenantSettings)
      .where(eq(tenantSettings.tenantId, ctx.tenantId))
      .limit(1);
    const [tenant] = await tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
    const clubName = settings?.legalName?.trim() || tenant?.name || 'Your club';
    let paymentMethodName = '';
    if (input.paymentMethodId) {
      const [method] = await tx
        .select({ name: namedRegistryTables['payment-methods'].name })
        .from(namedRegistryTables['payment-methods'])
        .where(
          and(
            eq(namedRegistryTables['payment-methods'].id, input.paymentMethodId),
            eq(namedRegistryTables['payment-methods'].tenantId, ctx.tenantId),
          ),
        )
        .limit(1);
      paymentMethodName = method?.name ?? '';
    }
    const items = [];
    for (const member of memberRows) {
      const subscriptionId = newId();
      await tx.insert(subscriptions).values({
        id: subscriptionId,
        tenantId: ctx.tenantId,
        memberId: member.id,
        planId: plan.id,
        startDate: input.paidOn,
        endDate,
      });
      const dueId = newId();
      await tx.insert(subscriptionDues).values({
        id: dueId,
        tenantId: ctx.tenantId,
        memberId: member.id,
        subscriptionId,
        amount: plan.fee,
        dueDate: input.paidOn,
        status: 'paid',
      });
      const receiptNumber = await nextDocumentNumber(tx, ctx.tenantId, 'income', 'RCP');
      const incomeId = newId();
      const source = `${member.firstName} ${member.lastName} (${member.code})`.trim();
      await tx.insert(income).values({
        id: incomeId,
        tenantId: ctx.tenantId,
        receiptNumber,
        categoryId,
        source: `${source} subscription`,
        memberId: member.id,
        amount: plan.fee,
        receivedOn: input.paidOn,
        paymentMethodId: input.paymentMethodId ?? null,
        notes: `${plan.name} membership`,
      });
      await tx.insert(subscriptionPayments).values({
        id: newId(),
        tenantId: ctx.tenantId,
        memberId: member.id,
        dueId,
        amount: plan.fee,
        paidOn: input.paidOn,
        paymentMethodId: input.paymentMethodId ?? null,
        incomeId,
        notes: `${plan.name} membership`,
      });
      items.push({
        member,
        receiptNumber,
        incomeId,
        subscriptionId,
        endDate,
      });
    }
    return {
      plan,
      paidOn: input.paidOn,
      endDate,
      clubName,
      clubEmail: settings?.email ?? null,
      clubPhone: settings?.mobile ?? null,
      clubAddress: [settings?.addressLine1, settings?.city, settings?.country].map((part) => part?.trim()).filter(Boolean).join(', '),
      logoData: settings?.logoData ?? null,
      currency: settings?.baseCurrency ?? 'LKR',
      templates: (settings?.documentTemplates ?? {}) as SavedTemplates,
      paymentMethodName,
      items,
    };
  });

  const receiptTemplate = resolveTemplate(result.templates, 'receipt');
  let emailed = 0;
  for (const item of result.items) {
    const email = item.member.email?.trim();
    if (!email || item.member.emailOptIn === false) continue;
    const partyName = `${item.member.firstName} ${item.member.lastName}`.trim();
    const receiptPdf = renderDocumentPdf(receiptTemplate, {
      clubName: result.clubName,
      clubAddress: result.clubAddress,
      clubPhone: result.clubPhone ?? '',
      clubEmail: result.clubEmail ?? '',
      logoData: result.logoData,
      currency: result.currency,
      number: item.receiptNumber,
      date: result.paidOn,
      partyLabel: 'Name',
      partyName,
      amount: result.plan.fee,
      method: result.paymentMethodName,
      purpose: `${result.plan.name} membership`,
      notes: `Valid until ${result.endDate}`,
    });
    const sent = await sendSubscriptionPaymentEmail({
      to: email,
      firstName: item.member.firstName,
      lastName: item.member.lastName,
      memberCode: item.member.code,
      clubName: result.clubName,
      clubEmail: result.clubEmail,
      clubPhone: result.clubPhone,
      planName: result.plan.name,
      amount: result.plan.fee,
      currency: result.currency,
      paidOn: result.paidOn,
      startDate: result.paidOn,
      endDate: result.endDate,
      receiptNumber: item.receiptNumber,
      receiptPdf,
    });
    if (sent.sent) emailed += 1;
  }

  return {
    processed: result.items.length,
    emailed,
    endDate: result.endDate,
    planName: result.plan.name,
    items: result.items.map((item) => ({
      memberId: item.member.id,
      memberCode: item.member.code,
      receiptNumber: item.receiptNumber,
      incomeId: item.incomeId,
      endDate: item.endDate,
    })),
  };
}

const SUBSCRIPTION_CATEGORY_CODE = 'INC-SUB';

async function ensureIncomeCategory(tx: DbTx, tenantId: string) {
  const categories = namedRegistryTables['income-categories'];
  const find = (match: SQL) =>
    tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.tenantId, tenantId), match))
      .limit(1);
  const [named] = await find(eq(categories.name, 'Subscriptions'));
  if (named) return named.id;
  await tx
    .insert(categories)
    .values({
      id: newId(),
      tenantId,
      code: SUBSCRIPTION_CATEGORY_CODE,
      name: 'Subscriptions',
      searchText: 'subscriptions',
    })
    .onConflictDoNothing({ target: [categories.tenantId, categories.code] });
  // The category created here earlier may have been renamed, or another request may have just created it.
  const [row] = await find(eq(categories.code, SUBSCRIPTION_CATEGORY_CODE));
  return row!.id;
}

export async function payDue(
  ctx: TenantContext,
  dueId: string,
  input: { amount: string; paidOn: string; paymentMethodId?: string | null; notes?: string | null },
) {
  const result = await withTenantTransaction(ctx.tenantId, async (tx) => {
    const [due] = await tx
      .select()
      .from(subscriptionDues)
      .where(and(eq(subscriptionDues.id, dueId), eq(subscriptionDues.tenantId, ctx.tenantId)))
      .limit(1)
      // A second payment waits here, then sees the due as paid.
      .for('update');
    if (!due) throw Errors.notFound('Due not found.');
    if (due.status === 'paid') throw Errors.invalidState('This due is already paid.');
    await requireClubReferences(tx, ctx, { paymentMethodId: input.paymentMethodId });
    const categoryId = await ensureIncomeCategory(tx, ctx.tenantId);
    const receiptNumber = await nextDocumentNumber(tx, ctx.tenantId, 'income', 'RCP');
    const incomeId = newId();
    await tx.insert(income).values({
      id: incomeId,
      tenantId: ctx.tenantId,
      receiptNumber,
      categoryId,
      source: 'Subscription payment',
      memberId: due.memberId,
      amount: input.amount,
      receivedOn: input.paidOn,
      paymentMethodId: input.paymentMethodId ?? null,
      notes: input.notes ?? null,
    });
    await tx.insert(subscriptionPayments).values({
      id: newId(),
      tenantId: ctx.tenantId,
      memberId: due.memberId,
      dueId,
      amount: input.amount,
      paidOn: input.paidOn,
      paymentMethodId: input.paymentMethodId ?? null,
      incomeId,
      notes: input.notes ?? null,
    });
    await tx.update(subscriptionDues).set({ status: 'paid', updatedAt: new Date() }).where(eq(subscriptionDues.id, dueId));
    const [member] = await tx.select().from(members).where(eq(members.id, due.memberId)).limit(1);
    return { incomeId, receiptNumber, member };
  });
  if (result.member?.email && result.member.emailOptIn) {
    await enqueueNotification({
      tenantId: ctx.tenantId,
      channel: 'email',
      recipient: result.member.email,
      subject: 'Payment receipt',
      body: `Thank you. Receipt ${result.receiptNumber} for ${input.amount} has been recorded.`,
    });
  }
  if (result.member?.phone && result.member.smsOptIn) {
    await enqueueNotification({
      tenantId: ctx.tenantId,
      channel: 'sms',
      recipient: result.member.phone,
      body: `ClubERP: payment of ${input.amount} received. Receipt ${result.receiptNumber}.`,
    });
  }
  return result;
}

export async function importMembers(ctx: TenantContext, csv: string) {
  const lines = csv.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const [, ...rows] = lines;
  let created = 0;
  for (const line of rows) {
    const [firstName, lastName, email, phone] = line.split(',').map((part) => part.trim());
    if (!firstName || !lastName) continue;
    await saveMember(ctx, { firstName, lastName, email, phone });
    created += 1;
  }
  return { created };
}

export async function exportMembersCsv(ctx: TenantContext) {
  const list = await listMembers(ctx, { limit: 100, offset: 0 });
  const header = 'code,firstName,lastName,email,phone,status';
  const body = list.items
    .map((row) => [row.code, row.firstName, row.lastName, row.email ?? '', row.phone ?? '', row.subscriptionStatus].join(','))
    .join('\n');
  return `${header}\n${body}`;
}

async function listEntity(
  ctx: TenantContext,
  table: { tenantId: unknown },
  raw: Record<string, unknown>,
  searchColumn?: unknown,
) {
  const query = parseListQuery(raw, {
    allowedSortFields: ['createdAt'],
    allowedFilterKeys: ['status'],
    defaultSort: 'createdAt.desc',
    pagination: 'offset',
  });
  return { query, table, searchColumn };
}

export async function listPlayers(ctx: TenantContext, raw: Record<string, unknown>) {
  const query = parseListQuery(raw, {
    allowedSortFields: ['createdAt'],
    allowedFilterKeys: ['status', 'squadId'],
    defaultSort: 'createdAt.desc',
    pagination: 'offset',
  });
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const filters = [eq(players.tenantId, ctx.tenantId)];
    if (query.filters.status) filters.push(eq(players.status, query.filters.status));
    if (query.filters.squadId) {
      if (!isUuid(query.filters.squadId)) {
        throw Errors.validation('Squad filter must be a valid ID.', { 'filter[squadId]': 'Invalid ID.' });
      }
      assertSquadAccess(ctx, query.filters.squadId, 'Squad not found.');
      filters.push(eq(players.squadId, query.filters.squadId));
    }
    const scopedSquadIds = squadIdsForQuery(ctx);
    if (scopedSquadIds) {
      if (scopedSquadIds.length === 0) {
        return listResponse({
          items: [],
          limit: query.limit,
          offset: query.offset,
          total: 0,
          sort: query.sort,
          filters: query.filters,
          hasMore: false,
        });
      }
      filters.push(inArray(players.squadId, [...scopedSquadIds]));
    }
    if (query.search) filters.push(ilike(players.searchText, `%${query.search.toLowerCase()}%`));
    const rows = await tx
      .select()
      .from(players)
      .where(and(...filters))
      .orderBy(desc(players.createdAt), desc(players.id))
      .limit(query.limit + 1)
      .offset(query.offset);
    const sliced = pageSlice(rows, query.limit);
    return listResponse({
      items: sliced.items.map((row) => {
        const { photoData, documents: _documents, ...rest } = row;
        return redactPlayerMedical(ctx, {
          ...rest,
          hasPhoto: Boolean(photoData),
          createdAt: row.createdAt.toISOString(),
        });
      }),
      limit: query.limit,
      offset: query.offset,
      total: await tx.$count(players, and(...filters)),
      sort: query.sort,
      filters: query.filters,
      hasMore: sliced.hasMore,
    });
  });
}

export async function getPlayer(ctx: TenantContext, idOrCode: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .select()
      .from(players)
      .where(
        and(
          isUuid(idOrCode) ? eq(players.id, idOrCode) : eq(players.code, idOrCode.toUpperCase()),
          eq(players.tenantId, ctx.tenantId),
        ),
      )
      .limit(1);
    if (!row) throw Errors.notFound('Player not found.');
    assertSquadAccess(ctx, row.squadId, 'Player not found.');
    const injuryRows = canViewMedical(ctx)
      ? await tx
          .select()
          .from(injuries)
          .where(and(eq(injuries.playerId, row.id), eq(injuries.tenantId, ctx.tenantId)))
          .orderBy(desc(injuries.occurredOn))
      : [];
    const attendance = await tx
      .select()
      .from(trainingAttendance)
      .where(and(eq(trainingAttendance.playerId, row.id), eq(trainingAttendance.tenantId, ctx.tenantId)));
    const matches = await tx
      .select()
      .from(matchSquad)
      .where(and(eq(matchSquad.playerId, row.id), eq(matchSquad.tenantId, ctx.tenantId)));
    return redactPlayerMedical(ctx, { ...row, injuries: injuryRows, attendance, matches });
  });
}

export async function savePlayer(ctx: TenantContext, input: Record<string, unknown>, id?: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const firstName = String(input.firstName ?? '');
    const lastName = String(input.lastName ?? '');
    const familyMembers = Array.isArray(input.familyMembers)
      ? (input.familyMembers as Array<{ id: string; name: string; relationship: string; phone: string; email: string }>)
      : [];
    const primaryFamily = familyMembers[0];
    const squadId = (input.squadId as string) || null;
    if (squadId) await requireClubSquad(tx, ctx, squadId);
    else if (ctx.squadScope === 'assigned') throw Errors.notFound('Squad not found.');
    await requireClubReferences(tx, ctx, { positionId: input.positionId as string | null });
    const medicalWritable = canEditMedical(ctx);
    const payload = {
      firstName,
      lastName,
      dateOfBirth: (input.dateOfBirth as string) || null,
      positionId: (input.positionId as string) || null,
      squadId,
      jerseyNumber: (input.jerseyNumber as string) || null,
      heightCm: input.heightCm ? Number(input.heightCm) : null,
      weightKg: input.weightKg ? String(input.weightKg) : null,
      medicalNotes: medicalWritable ? (input.medicalNotes as string) || null : null,
      guardianName: medicalWritable ? primaryFamily?.name || (input.guardianName as string) || null : null,
      guardianPhone: medicalWritable ? primaryFamily?.phone || (input.guardianPhone as string) || null : null,
      guardianEmail: medicalWritable ? primaryFamily?.email || (input.guardianEmail as string) || null : null,
      familyMembers: medicalWritable ? familyMembers : [],
      phone: (input.phone as string) || null,
      email: (input.email as string) || null,
      photoData: (input.photoData as string) || null,
      documents: Array.isArray(input.documents) ? input.documents : [],
      status: (input.status as string) || 'active',
      searchText: searchText(firstName, lastName),
      updatedAt: new Date(),
    };
    if (id) {
      const [existing] = await tx
        .select()
        .from(players)
        .where(
          and(
            isUuid(id) ? eq(players.id, id) : eq(players.code, id.toUpperCase()),
            eq(players.tenantId, ctx.tenantId),
          ),
        )
        .limit(1);
      if (!existing) throw Errors.notFound();
      assertSquadAccess(ctx, existing.squadId, 'Player not found.');
      if (!medicalWritable) {
        payload.medicalNotes = existing.medicalNotes;
        payload.guardianName = existing.guardianName;
        payload.guardianPhone = existing.guardianPhone;
        payload.guardianEmail = existing.guardianEmail;
        payload.familyMembers = existing.familyMembers;
      }
      if (input.jerseyNumber === undefined) payload.jerseyNumber = existing.jerseyNumber;
      if (input.photoData === undefined) payload.photoData = existing.photoData;
      if (!Array.isArray(input.documents)) payload.documents = existing.documents ?? [];
      const [row] = await tx
        .update(players)
        .set(payload)
        .where(and(eq(players.id, existing.id), eq(players.tenantId, ctx.tenantId)))
        .returning();
      if (!row) throw Errors.notFound();
      return redactPlayerMedical(ctx, row);
    }
    const code = await nextCode(tx, ctx.tenantId, 'players', 'PLY');
    const [row] = await tx.insert(players).values({ id: newId(), tenantId: ctx.tenantId, code, ...payload }).returning();
    return redactPlayerMedical(ctx, row!);
  });
}

export async function listSquads(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const scopedSquadIds = squadIdsForQuery(ctx);
    if (scopedSquadIds && scopedSquadIds.length === 0) return [];
    const filters = [eq(squads.tenantId, ctx.tenantId)];
    if (scopedSquadIds) filters.push(inArray(squads.id, [...scopedSquadIds]));
    return tx.select().from(squads).where(and(...filters)).orderBy(desc(squads.createdAt));
  });
}

export async function getSquad(ctx: TenantContext, idOrCode: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [squad] = await tx
      .select()
      .from(squads)
      .where(
        and(
          isUuid(idOrCode) ? eq(squads.id, idOrCode) : eq(squads.code, idOrCode.toUpperCase()),
          eq(squads.tenantId, ctx.tenantId),
        ),
      )
      .limit(1);
    if (!squad) throw Errors.notFound('Squad not found.');
    assertSquadAccess(ctx, squad.id, 'Squad not found.');
    const allPlayers = await tx
      .select({
        id: players.id,
        code: players.code,
        firstName: players.firstName,
        lastName: players.lastName,
        positionId: players.positionId,
        squadId: players.squadId,
        phone: players.phone,
        status: players.status,
      })
      .from(players)
      .where(eq(players.tenantId, ctx.tenantId))
      .orderBy(players.firstName, players.lastName);
    const scopedSquadIds = squadIdsForQuery(ctx);
    const visiblePlayers = scopedSquadIds
      ? allPlayers.filter((player) => player.squadId !== null && scopedSquadIds.includes(player.squadId))
      : allPlayers;
    const positionRows = await tx
      .select({ id: namedRegistryTables['player-positions'].id, name: namedRegistryTables['player-positions'].name })
      .from(namedRegistryTables['player-positions'])
      .where(eq(namedRegistryTables['player-positions'].tenantId, ctx.tenantId))
      .orderBy(namedRegistryTables['player-positions'].name);
    const positionNames = new Map(positionRows.map((row) => [row.id, row.name]));
    const squadRows = await tx
      .select({ id: squads.id, name: squads.name })
      .from(squads)
      .where(eq(squads.tenantId, ctx.tenantId));
    const squadNames = new Map(squadRows.map((row) => [row.id, row.name]));
    return {
      squad,
      positions: positionRows,
      players: visiblePlayers.map((p) => ({
        ...p,
        positionName: lookup(positionNames, p.positionId),
        squadName: p.squadId ? (squadNames.get(p.squadId) ?? '') : '',
      })),
    };
  });
}

export async function setSquadPlayers(
  ctx: TenantContext,
  idOrCode: string,
  { playerIds, positions = {} }: SquadPlayers,
) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [squad] = await tx
      .select()
      .from(squads)
      .where(
        and(
          isUuid(idOrCode) ? eq(squads.id, idOrCode) : eq(squads.code, idOrCode.toUpperCase()),
          eq(squads.tenantId, ctx.tenantId),
        ),
      )
      .limit(1);
    if (!squad) throw Errors.notFound('Squad not found.');
    assertSquadAccess(ctx, squad.id, 'Squad not found.');
    const selected = new Set(playerIds);
    const current = await tx
      .select({ id: players.id })
      .from(players)
      .where(and(eq(players.tenantId, ctx.tenantId), eq(players.squadId, squad.id)));
    for (const row of current) {
      if (!selected.has(row.id)) {
        await tx
          .update(players)
          .set({ squadId: null, updatedAt: new Date() })
          .where(and(eq(players.id, row.id), eq(players.tenantId, ctx.tenantId)));
      }
    }
    for (const playerId of selected) {
      const [player] = await tx
        .select()
        .from(players)
        .where(and(eq(players.id, playerId), eq(players.tenantId, ctx.tenantId)))
        .limit(1);
      if (!player) throw Errors.notFound('Player not found.');
      if (player.squadId) assertSquadAccess(ctx, player.squadId, 'Player not found.');
      else if (ctx.squadScope === 'assigned') throw Errors.notFound('Player not found.');
      await tx
        .update(players)
        .set({ squadId: squad.id, updatedAt: new Date() })
        .where(and(eq(players.id, playerId), eq(players.tenantId, ctx.tenantId)));
    }
    for (const [playerId, positionId] of Object.entries(positions)) {
      await requireClubPlayer(tx, ctx, playerId);
      await requireClubReferences(tx, ctx, { positionId });
      await tx
        .update(players)
        .set({ positionId, updatedAt: new Date() })
        .where(and(eq(players.id, playerId), eq(players.tenantId, ctx.tenantId)));
    }
    return { squadId: squad.id, count: selected.size };
  });
}

export async function saveSquad(ctx: TenantContext, input: UpdateSquad, id?: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    if (id) {
      assertSquadAccess(ctx, id, 'Squad not found.');
      const [existing] = await tx
        .select()
        .from(squads)
        .where(and(eq(squads.id, id), eq(squads.tenantId, ctx.tenantId)))
        .limit(1);
      if (!existing) throw Errors.notFound();
      const sportId = await resolveClubSportId(tx, ctx.tenantId, input.sportId);
      await requireClubReferences(tx, ctx, { ageGroupId: input.ageGroupId, seasonId: input.seasonId });
      const [row] = await tx
        .update(squads)
        .set({
          name: input.name ?? existing.name,
          ageGroupId: input.ageGroupId === undefined ? existing.ageGroupId : input.ageGroupId,
          seasonId: input.seasonId === undefined ? existing.seasonId : input.seasonId,
          sportId,
          status: input.status ?? existing.status,
          updatedAt: new Date(),
        })
        .where(and(eq(squads.id, id), eq(squads.tenantId, ctx.tenantId)))
        .returning();
      if (!row) throw Errors.notFound();
      return row;
    }
    if (ctx.squadScope === 'assigned') throw Errors.forbidden('Assigned squad scope cannot create squads.');
    const sportId = await resolveClubSportId(tx, ctx.tenantId, input.sportId);
    await requireClubReferences(tx, ctx, { ageGroupId: input.ageGroupId, seasonId: input.seasonId });
    const code = await nextCode(tx, ctx.tenantId, 'squads', 'SQD');
    const [row] = await tx
      .insert(squads)
      .values({
        id: newId(),
        tenantId: ctx.tenantId,
        code,
        name: input.name ?? '',
        ageGroupId: input.ageGroupId ?? null,
        seasonId: input.seasonId ?? null,
        sportId,
        status: input.status ?? 'active',
      })
      .returning();
    return row;
  });
}

export async function listStaff(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const rows = await tx.select().from(staff).where(eq(staff.tenantId, ctx.tenantId)).orderBy(desc(staff.createdAt));
    const links = await tx.select().from(staffSquads).where(eq(staffSquads.tenantId, ctx.tenantId));
    const scopedSquadIds = squadIdsForQuery(ctx);
    return rows
      .map((row) => ({ ...row, squadIds: links.filter((link) => link.staffId === row.id).map((link) => link.squadId) }))
      .filter((row) => !scopedSquadIds || row.squadIds.some((squadId) => scopedSquadIds.includes(squadId)));
  });
}

export async function getStaff(ctx: TenantContext, idOrCode: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const isUuid = UUID_RE.test(idOrCode);
    const [row] = await tx
      .select()
      .from(staff)
      .where(and(isUuid ? eq(staff.id, idOrCode) : eq(staff.code, idOrCode), eq(staff.tenantId, ctx.tenantId)))
      .limit(1);
    if (!row) throw Errors.notFound();
    const links = await tx
      .select()
      .from(staffSquads)
      .where(and(eq(staffSquads.staffId, row.id), eq(staffSquads.tenantId, ctx.tenantId)));
    const squadIds = links.map((link) => link.squadId);
    const scopedSquadIds = squadIdsForQuery(ctx);
    if (scopedSquadIds && !squadIds.some((squadId) => scopedSquadIds.includes(squadId))) {
      throw Errors.notFound();
    }
    return { ...row, squadIds };
  });
}

async function requireLinkableUser(tx: DbTx, ctx: TenantContext, userId: string, staffId: string) {
  const [member] = await tx
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.userId, userId), eq(memberships.status, 'active')))
    .limit(1);
  if (!member) throw Errors.notFound('User not found.');
  const [linked] = await tx
    .select({ id: staff.id })
    .from(staff)
    .where(and(eq(staff.tenantId, ctx.tenantId), eq(staff.userId, userId), ne(staff.id, staffId)))
    .limit(1);
  if (linked) throw Errors.conflict('This user is linked to another staff member.', { userId: 'Already linked.' });
}

export async function saveStaff(ctx: TenantContext, input: Record<string, unknown>, id?: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const firstName = String(input.firstName ?? '');
    const lastName = String(input.lastName ?? '');
    const userId = input.userId === undefined ? undefined : ((input.userId as string) || null);
    if (Array.isArray(input.squadIds)) {
      for (const squadId of input.squadIds as string[]) {
        await requireClubSquad(tx, ctx, squadId);
      }
    }
    await requireClubReferences(tx, ctx, { staffRoleId: input.staffRoleId as string | null });
    const payload: Record<string, unknown> = {
      firstName,
      lastName,
      staffRoleId: (input.staffRoleId as string) || null,
      phone: (input.phone as string) || null,
      email: (input.email as string) || null,
      status: (input.status as string) || 'active',
      searchText: searchText(firstName, lastName),
      updatedAt: new Date(),
    };
    if (userId !== undefined) payload.userId = userId;
    if (Array.isArray(input.documents)) {
      payload.documents = input.documents;
    }
    let staffId = id;
    if (id) {
      const isUuid = UUID_RE.test(id);
      const [existing] = await tx
        .select()
        .from(staff)
        .where(and(isUuid ? eq(staff.id, id) : eq(staff.code, id), eq(staff.tenantId, ctx.tenantId)))
        .limit(1);
      if (!existing) throw Errors.notFound();
      const existingLinks = await tx
        .select({ squadId: staffSquads.squadId })
        .from(staffSquads)
        .where(and(eq(staffSquads.staffId, existing.id), eq(staffSquads.tenantId, ctx.tenantId)));
      const scopedSquadIds = squadIdsForQuery(ctx);
      if (scopedSquadIds && !existingLinks.some((link) => scopedSquadIds.includes(link.squadId))) {
        throw Errors.notFound();
      }
      staffId = existing.id;
      // The linked user may have been removed from the club since. The rest of the record must stay editable.
      if (userId && userId !== existing.userId) await requireLinkableUser(tx, ctx, userId, existing.id);
      const [row] = await tx
        .update(staff)
        .set(payload)
        .where(and(eq(staff.id, existing.id), eq(staff.tenantId, ctx.tenantId)))
        .returning();
      if (!row) throw Errors.notFound();
    } else {
      staffId = newId();
      if (userId) await requireLinkableUser(tx, ctx, userId, staffId);
      const code = await nextCode(tx, ctx.tenantId, 'staff', 'STF');
      await tx.insert(staff).values({
        id: staffId,
        tenantId: ctx.tenantId,
        code,
        firstName,
        lastName,
        staffRoleId: (input.staffRoleId as string) || null,
        userId: userId ?? null,
        phone: (input.phone as string) || null,
        email: (input.email as string) || null,
        documents: Array.isArray(input.documents) ? (input.documents as Record<string, unknown>[]) : [],
        status: (input.status as string) || 'active',
        searchText: searchText(firstName, lastName),
        updatedAt: new Date(),
      });
    }
    if (Array.isArray(input.squadIds) && staffId) {
      await tx.delete(staffSquads).where(and(eq(staffSquads.staffId, staffId), eq(staffSquads.tenantId, ctx.tenantId)));
      for (const squadId of input.squadIds as string[]) {
        await tx.insert(staffSquads).values({ tenantId: ctx.tenantId, staffId, squadId });
      }
    }
    return { id: staffId };
  });
}

export async function listFixtures(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const scopedSquadIds = squadIdsForQuery(ctx);
    if (scopedSquadIds && scopedSquadIds.length === 0) return [];
    const fixtureFilters = [eq(fixtures.tenantId, ctx.tenantId)];
    if (scopedSquadIds) fixtureFilters.push(inArray(fixtures.squadId, [...scopedSquadIds]));
    const rows = await tx.select().from(fixtures).where(and(...fixtureFilters)).orderBy(desc(fixtures.kickoffAt));
    const results = await tx.select().from(matchResults).where(eq(matchResults.tenantId, ctx.tenantId));
    return rows.map((row) => ({
      ...row,
      kickoffAt: row.kickoffAt.toISOString(),
      result: results.find((item) => item.fixtureId === row.id) ?? null,
    }));
  });
}

export async function saveFixture(ctx: TenantContext, input: Record<string, unknown>, id?: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const squadId = (input.squadId as string) || null;
    if (squadId) await requireClubSquad(tx, ctx, squadId);
    else if (ctx.squadScope === 'assigned') throw Errors.notFound('Squad not found.');
    const payload = {
      seasonId: (input.seasonId as string) || null,
      competitionId: (input.competitionId as string) || null,
      squadId,
      opponentId: (input.opponentId as string) || null,
      venueId: (input.venueId as string) || null,
      homeAway: (input.homeAway as string) || 'home',
      kickoffAt: new Date(String(input.kickoffAt)),
      period: (input.period as string) || null,
      status: (input.status as string) || 'scheduled',
      updatedAt: new Date(),
    };
    const { seasonId, competitionId, opponentId, venueId } = payload;
    if (id) {
      const existing = await requireClubFixture(tx, ctx, id);
      await requireClubReferences(tx, ctx, { seasonId, competitionId, opponentId, venueId });
      if (input.period === undefined) payload.period = existing.period;
      const [row] = await tx
        .update(fixtures)
        .set(payload)
        .where(and(eq(fixtures.id, id), eq(fixtures.tenantId, ctx.tenantId)))
        .returning();
      if (!row) throw Errors.notFound();
      return row;
    }
    await requireClubReferences(tx, ctx, { seasonId, competitionId, opponentId, venueId });
    const [row] = await tx.insert(fixtures).values({ id: newId(), tenantId: ctx.tenantId, ...payload }).returning();
    return row;
  });
}

export async function saveMatchResult(ctx: TenantContext, fixtureId: string, input: Record<string, unknown>) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await requireClubFixture(tx, ctx, fixtureId);
    await tx
      .insert(matchResults)
      .values({
        fixtureId,
        tenantId: ctx.tenantId,
        homeScore: Number(input.homeScore ?? 0),
        awayScore: Number(input.awayScore ?? 0),
        notes: (input.notes as string) || null,
      })
      .onConflictDoUpdate({
        target: matchResults.fixtureId,
        set: {
          homeScore: Number(input.homeScore ?? 0),
          awayScore: Number(input.awayScore ?? 0),
          notes: (input.notes as string) || null,
          updatedAt: new Date(),
        },
      });
    await tx
      .update(fixtures)
      .set({ status: 'played', updatedAt: new Date() })
      .where(and(eq(fixtures.id, fixtureId), eq(fixtures.tenantId, ctx.tenantId)));
    if (Array.isArray(input.playerIds)) {
      await tx
        .delete(matchSquad)
        .where(and(eq(matchSquad.fixtureId, fixtureId), eq(matchSquad.tenantId, ctx.tenantId)));
      for (const playerId of input.playerIds as string[]) {
        await requireClubPlayer(tx, ctx, playerId);
        await tx.insert(matchSquad).values({ tenantId: ctx.tenantId, fixtureId, playerId });
      }
    }
    if (Array.isArray(input.scorers)) {
      await tx
        .delete(matchEvents)
        .where(and(eq(matchEvents.fixtureId, fixtureId), eq(matchEvents.tenantId, ctx.tenantId)));
      for (const scorer of input.scorers as Array<Record<string, unknown>>) {
        await requireClubPlayer(tx, ctx, String(scorer.playerId));
        await tx.insert(matchEvents).values({
          id: newId(),
          tenantId: ctx.tenantId,
          fixtureId,
          playerId: String(scorer.playerId),
          tries: Number(scorer.tries ?? 0),
          conversions: Number(scorer.conversions ?? 0),
          penalties: Number(scorer.penalties ?? 0),
          dropGoals: Number(scorer.dropGoals ?? 0),
          yellowCards: Number(scorer.yellowCards ?? 0),
          redCards: Number(scorer.redCards ?? 0),
        });
      }
    }
    return { ok: true };
  });
}

export async function listTraining(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const scopedSquadIds = squadIdsForQuery(ctx);
    if (scopedSquadIds && scopedSquadIds.length === 0) return [];
    const filters = [eq(trainingSessions.tenantId, ctx.tenantId)];
    if (scopedSquadIds) filters.push(inArray(trainingSessions.squadId, [...scopedSquadIds]));
    const rows = await tx
      .select()
      .from(trainingSessions)
      .where(and(...filters))
      .orderBy(desc(trainingSessions.startsAt));
    return rows.map((row) => ({ ...row, startsAt: row.startsAt.toISOString() }));
  });
}

export async function saveTraining(ctx: TenantContext, input: Record<string, unknown>, id?: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const squadId = String(input.squadId);
    await requireClubSquad(tx, ctx, squadId);
    await requireClubReferences(tx, ctx, { venueId: input.venueId as string | null });
    const payload = {
      squadId,
      venueId: (input.venueId as string) || null,
      startsAt: new Date(String(input.startsAt)),
      notes: (input.notes as string) || null,
      updatedAt: new Date(),
    };
    if (id) {
      await requireClubSession(tx, ctx, id);
      const [row] = await tx
        .update(trainingSessions)
        .set(payload)
        .where(and(eq(trainingSessions.id, id), eq(trainingSessions.tenantId, ctx.tenantId)))
        .returning();
      if (!row) throw Errors.notFound();
      return row;
    }
    const [row] = await tx
      .insert(trainingSessions)
      .values({ id: newId(), tenantId: ctx.tenantId, ...payload })
      .returning();
    return row;
  });
}

export type AttendanceUpsertInput = {
  playerId: string;
  status: string;
  remarks?: string | null;
  expectedUpdatedAt?: string | null;
  /** Set for an edit queued on a phone. Without `expectedUpdatedAt`, the coach saw no mark. */
  recordedAt?: string;
  allowInactiveStatus?: boolean;
};

export type AttendanceRecord = typeof trainingAttendance.$inferSelect;

function attendanceSnapshot(row: AttendanceRecord) {
  return {
    id: row.id,
    sessionId: row.sessionId,
    playerId: row.playerId,
    status: row.status,
    remarks: row.remarks,
    recordedBy: row.recordedBy,
    recordedAt: row.recordedAt ? row.recordedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function upsertAttendanceRecord(
  tx: DbTx,
  ctx: TenantContext,
  sessionId: string,
  input: AttendanceUpsertInput,
): Promise<{ outcome: 'applied' | 'conflict'; record: AttendanceRecord; reason?: string }> {
  const session = await requireClubSession(tx, ctx, sessionId);
  const player = await requireClubPlayer(tx, ctx, input.playerId);
  if (player.squadId && player.squadId !== session.squadId) {
    throw Errors.validation('Player is not in this squad.', { playerId: 'Not in this squad.' });
  }
  await assertStatusOption(tx, ctx.tenantId, 'attendance_status', input.status, Boolean(input.allowInactiveStatus));
  await lockTenantSync(tx, ctx.tenantId);
  const [existing] = await tx
    .select()
    .from(trainingAttendance)
    .where(
      and(
        eq(trainingAttendance.sessionId, sessionId),
        eq(trainingAttendance.playerId, player.id),
        eq(trainingAttendance.tenantId, ctx.tenantId),
      ),
    )
    .limit(1);
  const remarks = input.remarks === undefined ? (existing?.remarks ?? null) : input.remarks;
  if (existing) {
    const sameValue = existing.status === input.status && (existing.remarks ?? null) === (remarks ?? null);
    if (sameValue) return { outcome: 'applied', record: existing };
    const edit = input.recordedAt ? queuedEdit(ctx.userId, input.expectedUpdatedAt, input.recordedAt) : null;
    const conflict = edit
      ? hasUnseenEdit(existing, edit)
      : Boolean(input.expectedUpdatedAt) &&
        existing.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt!).toISOString();
    if (conflict) {
      return { outcome: 'conflict', record: existing, reason: 'Attendance was updated by another coach.' };
    }
    if (edit && isSuperseded(existing, edit)) return { outcome: 'applied', record: existing };
    const now = new Date();
    const [updated] = await tx
      .update(trainingAttendance)
      .set({
        status: input.status,
        remarks: remarks ?? null,
        ...editedBy(ctx.userId, existing, edit?.recordedAt ?? now),
        updatedAt: now,
      })
      .where(
        and(
          eq(trainingAttendance.sessionId, sessionId),
          eq(trainingAttendance.playerId, player.id),
          eq(trainingAttendance.tenantId, ctx.tenantId),
        ),
      )
      .returning();
    return { outcome: 'applied', record: updated! };
  }
  const now = new Date();
  const [created] = await tx
    .insert(trainingAttendance)
    .values({
      id: newId(),
      tenantId: ctx.tenantId,
      sessionId,
      playerId: player.id,
      status: input.status,
      remarks: remarks ?? null,
      recordedBy: ctx.userId,
      recordedAt: input.recordedAt ? queuedEdit(ctx.userId, null, input.recordedAt).recordedAt : now,
      updatedAt: now,
    })
    .returning();
  return { outcome: 'applied', record: created! };
}

export async function saveAttendance(
  ctx: TenantContext,
  sessionId: string,
  records: Array<{ playerId: string; status: string; remarks?: string | null; expectedUpdatedAt?: string | null }>,
) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await requireClubSession(tx, ctx, sessionId);
    const conflicts = [];
    for (const record of records) {
      const result = await upsertAttendanceRecord(tx, ctx, sessionId, record);
      if (result.outcome === 'conflict') {
        conflicts.push({
          playerId: record.playerId,
          reason: result.reason,
          serverRecord: attendanceSnapshot(result.record),
        });
      }
    }
    if (conflicts.length) {
      throw Errors.conflict('Attendance was updated by another coach.');
    }
    return { ok: true };
  });
}

export async function getAttendance(ctx: TenantContext, sessionId: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await requireClubSession(tx, ctx, sessionId);
    return tx
      .select()
      .from(trainingAttendance)
      .where(and(eq(trainingAttendance.sessionId, sessionId), eq(trainingAttendance.tenantId, ctx.tenantId)));
  });
}

export async function listInjuries(ctx: TenantContext) {
  if (!canViewMedical(ctx)) throw Errors.forbidden('Missing permission medical.view.');
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const rows = await tx.select().from(injuries).where(eq(injuries.tenantId, ctx.tenantId)).orderBy(desc(injuries.occurredOn));
    const playerRows = await tx.select().from(players).where(eq(players.tenantId, ctx.tenantId));
    const scopedSquadIds = squadIdsForQuery(ctx);
    return rows
      .map((row) => {
        const player = playerRows.find((item) => item.id === row.playerId);
        return { ...row, playerName: player ? `${player.firstName} ${player.lastName}` : '', squadId: player?.squadId ?? null };
      })
      .filter((row) => !scopedSquadIds || (row.squadId !== null && scopedSquadIds.includes(row.squadId)))
      .map(({ squadId: _squadId, ...row }) => row);
  });
}

export async function saveInjury(ctx: TenantContext, input: Record<string, unknown>, id?: string) {
  if (!canEditMedical(ctx)) throw Errors.forbidden('Missing permission medical.edit.');
  return withTenantTransaction(ctx.tenantId, (tx) => saveInjuryInTx(tx, ctx, input, id));
}

export async function saveInjuryInTx(
  tx: DbTx,
  ctx: TenantContext,
  input: Record<string, unknown>,
  id?: string,
  options: {
    expectedUpdatedAt?: string | null;
    /** Set for an edit queued on a phone. */
    recordedAt?: string;
    createIfMissing?: boolean;
    allowInactiveStatus?: boolean;
  } = {},
) {
  if (!canEditMedical(ctx)) throw Errors.forbidden('Missing permission medical.edit.');
    const playerId = String(input.playerId);
    await requireClubPlayer(tx, ctx, playerId);
    const status = (input.status as string) || 'open';
    await assertStatusOption(tx, ctx.tenantId, 'injury_status', status, Boolean(options.allowInactiveStatus));
    await requireClubReferences(tx, ctx, { injuryTypeId: input.injuryTypeId as string | null });
    const now = new Date();
    const edit = options.recordedAt ? queuedEdit(ctx.userId, options.expectedUpdatedAt, options.recordedAt) : null;
    const recordedAt = edit?.recordedAt ?? now;
    const values = {
      playerId,
      injuryTypeId: (input.injuryTypeId as string) || null,
      occurredOn: String(input.occurredOn),
      severity: (input.severity as string) || 'minor',
      expectedReturnOn: (input.expectedReturnOn as string) || null,
      notes: (input.notes as string) || null,
      status,
    };
    if (id) {
      await lockTenantSync(tx, ctx.tenantId);
      const [existing] = await tx
        .select()
        .from(injuries)
        .where(eq(injuries.id, id))
        .limit(1);
      if (existing) {
        if (existing.tenantId !== ctx.tenantId) throw Errors.notFound('Injury not found.');
        await requireClubPlayer(tx, ctx, existing.playerId);
        if (edit) {
          const unchanged = (Object.keys(values) as Array<keyof typeof values>).every((key) => existing[key] === values[key]);
          if (unchanged) return existing;
          if (hasUnseenEdit(existing, edit)) {
            // Notes are left out: this result is stored with the transaction, outside the medical tables.
            throw Errors.conflict('Injury was updated by another user.', {
              id: existing.id,
              playerId: existing.playerId,
              occurredOn: existing.occurredOn,
              severity: existing.severity,
              status: existing.status,
              updatedAt: existing.updatedAt.toISOString(),
            });
          }
          if (isSuperseded(existing, edit)) return existing;
        }
        const [row] = await tx
          .update(injuries)
          .set({ ...values, ...editedBy(editorId(ctx), existing, recordedAt), updatedAt: now })
          .where(and(eq(injuries.id, id), eq(injuries.tenantId, ctx.tenantId)))
          .returning();
        if (!row) throw Errors.notFound();
        return row;
      }
      if (!options.createIfMissing) throw Errors.notFound();
    }
    const [row] = await tx
      .insert(injuries)
      .values({ id: id ?? newId(), tenantId: ctx.tenantId, ...values, recordedBy: editorId(ctx), recordedAt, updatedAt: now })
      .returning();
    return row;
}

export async function listIncome(ctx: TenantContext, raw: Record<string, unknown>) {
  const query = parseListQuery(raw, {
    allowedSortFields: ['createdAt', 'receivedOn'],
    allowedFilterKeys: ['categoryId'],
    defaultSort: 'createdAt.desc',
    pagination: 'offset',
  });
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const filters = [eq(income.tenantId, ctx.tenantId)];
    if (query.filters.categoryId && !isUuid(query.filters.categoryId)) {
      throw Errors.validation('Category filter must be a valid ID.', { 'filter[categoryId]': 'Invalid ID.' });
    }
    if (query.filters.categoryId) filters.push(eq(income.categoryId, query.filters.categoryId));
    const rows = await tx
      .select()
      .from(income)
      .where(and(...filters))
      .orderBy(desc(income.receivedOn), desc(income.id))
      .limit(query.limit + 1)
      .offset(query.offset);
    const sliced = pageSlice(rows, query.limit);
    return listResponse({
      items: sliced.items,
      limit: query.limit,
      offset: query.offset,
      total: await tx.$count(income, and(...filters)),
      sort: query.sort,
      filters: query.filters,
      hasMore: sliced.hasMore,
    });
  });
}

/** A cleared text field can arrive as an empty string. */
function blankToNull<T extends object>(input: T): T {
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, value === '' ? null : value])) as T;
}

async function requireFinanceReferences(
  tx: DbTx,
  ctx: TenantContext,
  categoryRegistry: 'income-categories' | 'expense-categories',
  input: UpdateIncome & UpdateExpense,
) {
  const category = { table: namedRegistryTables[categoryRegistry], label: 'Category' };
  await requireClubReference(tx, ctx, 'categoryId', input.categoryId, category);
  await requireClubReferences(tx, ctx, { paymentMethodId: input.paymentMethodId });
  if (input.squadId) await requireClubSquad(tx, ctx, input.squadId);
  if (input.fixtureId) await requireClubFixture(tx, ctx, input.fixtureId);
  if (input.playerId) await requireClubPlayer(tx, ctx, input.playerId);
  for (const [table, id, message] of [
    [members, input.memberId, 'Member not found.'],
    [staff, input.staffId, 'Staff member not found.'],
  ] as const) {
    if (!id) continue;
    const [row] = await tx
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.id, id), eq(table.tenantId, ctx.tenantId)))
      .limit(1);
    if (!row) throw Errors.notFound(message);
  }
}

export async function createIncome(ctx: TenantContext, input: CreateIncome) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await requireFinanceReferences(tx, ctx, 'income-categories', input);
    const receiptNumber = await nextDocumentNumber(tx, ctx.tenantId, 'income', 'RCP');
    const [row] = await tx
      .insert(income)
      .values({ ...blankToNull(input), id: newId(), tenantId: ctx.tenantId, receiptNumber })
      .returning();
    return row;
  });
}

export async function updateIncome(ctx: TenantContext, id: string, input: UpdateIncome) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await requireFinanceReferences(tx, ctx, 'income-categories', input);
    const [row] = await tx
      .update(income)
      .set({ ...blankToNull(input), updatedAt: new Date() })
      .where(and(eq(income.id, id), eq(income.tenantId, ctx.tenantId)))
      .returning();
    if (!row) throw Errors.notFound();
    return row;
  });
}

export async function listExpenses(ctx: TenantContext, raw: Record<string, unknown>) {
  const query = parseListQuery(raw, {
    allowedSortFields: ['createdAt'],
    allowedFilterKeys: ['status'],
    defaultSort: 'createdAt.desc',
    pagination: 'offset',
  });
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const filters = [eq(expenses.tenantId, ctx.tenantId)];
    if (query.filters.status) filters.push(eq(expenses.status, query.filters.status));
    const rows = await tx
      .select()
      .from(expenses)
      .where(and(...filters))
      .orderBy(desc(expenses.createdAt), desc(expenses.id))
      .limit(query.limit + 1)
      .offset(query.offset);
    const sliced = pageSlice(rows, query.limit);
    return listResponse({
      items: sliced.items,
      limit: query.limit,
      offset: query.offset,
      total: await tx.$count(expenses, and(...filters)),
      sort: query.sort,
      filters: query.filters,
      hasMore: sliced.hasMore,
    });
  });
}

export async function createExpense(ctx: TenantContext, input: CreateExpense) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await requireFinanceReferences(tx, ctx, 'expense-categories', input);
    const voucherNumber = await nextDocumentNumber(tx, ctx.tenantId, 'expense', 'EXP');
    const [row] = await tx
      .insert(expenses)
      .values({ ...blankToNull(input), id: newId(), tenantId: ctx.tenantId, voucherNumber, status: 'approved' })
      .returning();
    return row;
  });
}

export async function updateExpense(ctx: TenantContext, id: string, input: UpdateExpense) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await requireFinanceReferences(tx, ctx, 'expense-categories', input);
    const [row] = await tx
      .update(expenses)
      .set({ ...blankToNull(input), updatedAt: new Date() })
      .where(and(eq(expenses.id, id), eq(expenses.tenantId, ctx.tenantId)))
      .returning();
    if (!row) throw Errors.notFound();
    return row;
  });
}

export async function setExpenseStatus(ctx: TenantContext, id: string, status: 'approved' | 'rejected') {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .update(expenses)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(expenses.id, id), eq(expenses.tenantId, ctx.tenantId)))
      .returning();
    if (!row) throw Errors.notFound();
    return row;
  });
}

export async function dashboard(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const memberRows = await tx.select().from(members).where(eq(members.tenantId, ctx.tenantId));
    let activeMembers = 0;
    let overdueDues = 0;
    for (const member of memberRows) {
      const computed = await memberStatus(tx, ctx.tenantId, member);
      if (computed.status === 'active') activeMembers += 1;
      if (computed.status === 'overdue') overdueDues += 1;
    }
    const month = todayIso().slice(0, 7);
    const incomeRows = await tx.select().from(income).where(eq(income.tenantId, ctx.tenantId));
    const expenseRows = await tx
      .select()
      .from(expenses)
      .where(and(eq(expenses.tenantId, ctx.tenantId), eq(expenses.status, 'approved')));
    const monthIncome = incomeRows
      .filter((row) => String(row.receivedOn).startsWith(month))
      .reduce((sum, row) => sum + Number(row.amount), 0);
    const monthExpenses = expenseRows
      .filter((row) => String(row.incurredOn).startsWith(month))
      .reduce((sum, row) => sum + Number(row.amount), 0);
    const scopedSquadIds = squadIdsForQuery(ctx);
    const upcomingRows = await tx
      .select()
      .from(fixtures)
      .where(eq(fixtures.tenantId, ctx.tenantId))
      .orderBy(fixtures.kickoffAt);
    const upcoming = upcomingRows
      .filter((row) => !scopedSquadIds || (row.squadId !== null && scopedSquadIds.includes(row.squadId)))
      .slice(0, 5);
    const injuryRecords = canViewMedical(ctx)
      ? await tx
          .select()
          .from(injuries)
          .where(eq(injuries.tenantId, ctx.tenantId))
          .orderBy(desc(injuries.occurredOn))
      : [];
    const playerRows = await tx.select().from(players).where(eq(players.tenantId, ctx.tenantId));
    const injuryRows = injuryRecords
      .map((row) => {
        const player = playerRows.find((item) => item.id === row.playerId);
        return {
          ...row,
          playerName: player ? `${player.firstName} ${player.lastName}` : '',
          squadId: player?.squadId ?? null,
        };
      })
      .filter((row) => !scopedSquadIds || (row.squadId !== null && scopedSquadIds.includes(row.squadId)));
    const sessions = await tx.select().from(trainingSessions).where(eq(trainingSessions.tenantId, ctx.tenantId));
    const scopedSessionIds = new Set(
      sessions
        .filter((session) => !scopedSquadIds || scopedSquadIds.includes(session.squadId))
        .map((session) => session.id),
    );
    const attendance = (await tx.select().from(trainingAttendance).where(eq(trainingAttendance.tenantId, ctx.tenantId))).filter(
      (row) => scopedSessionIds.has(row.sessionId),
    );
    const attendanceRate = attendanceRatePercent(attendance, await loadAttendanceCounter(tx, ctx.tenantId));
    const months = Array.from({ length: 6 }, (_, index) => {
      const date = new Date();
      date.setUTCMonth(date.getUTCMonth() - (5 - index));
      return date.toISOString().slice(0, 7);
    });
    const categoryNameById = await nameLookup(tx, ctx.tenantId, namedRegistryTables['expense-categories']);
    const memberDonations = incomeRows
      .filter((row) => Boolean(row.memberId))
      .reduce((sum, row) => sum + Number(row.amount), 0);
    return {
      activeMembers,
      monthIncome: money(monthIncome),
      monthExpenses: money(monthExpenses),
      netBalance: money(monthIncome - monthExpenses),
      overdueDues,
      memberDonations: money(memberDonations),
      attendanceRate,
      upcomingFixtures: upcoming.map((row) => ({
        id: row.id,
        label: `${row.homeAway} fixture`,
        kickoffAt: row.kickoffAt.toISOString(),
      })),
      recentInjuries: injuryRows.slice(0, 5).map((row) => ({
        id: row.id,
        playerName: row.playerName,
        occurredOn: row.occurredOn,
        status: row.status,
      })),
      performance: months.map((label) => ({
        label,
        turnover: money(incomeRows.filter((row) => String(row.receivedOn).startsWith(label)).reduce((s, r) => s + Number(r.amount), 0)),
        collections: money(incomeRows.filter((row) => String(row.receivedOn).startsWith(label)).reduce((s, r) => s + Number(r.amount), 0)),
        expenses: money(
          expenseRows.filter((row) => String(row.incurredOn).startsWith(label)).reduce((s, r) => s + Number(r.amount), 0),
        ),
      })),
      expenseSlices: Object.entries(
        expenseRows.reduce<Record<string, number>>((acc, row) => {
          const name = categoryNameById.get(row.categoryId) ?? 'Other';
          acc[name] = (acc[name] ?? 0) + Number(row.amount);
          return acc;
        }, {}),
      ).map(([label, amount]) => ({ label, amount: money(amount) })),
    };
  });
}

type ReportColumn = { key: string; label: string; align?: 'left' | 'right'; kind?: 'text' | 'money' | 'status' | 'date' };
type ReportRow = Record<string, string | number | null>;
type ReportResult = {
  columns: ReportColumn[];
  rows: ReportRow[];
  summary: { label: string; value: string }[];
};

async function nameLookup(
  tx: DbTx,
  tenantId: string,
  table: (typeof namedRegistryTables)[NamedRegistryKey],
) {
  const rows = await tx.select({ id: table.id, name: table.name }).from(table).where(eq(table.tenantId, tenantId));
  return new Map(rows.map((row) => [row.id, row.name]));
}

function personName(row: { firstName: string; lastName: string } | undefined) {
  return row ? `${row.firstName} ${row.lastName}` : '';
}

function lookup(map: Map<string, string>, id: string | null | undefined) {
  return id ? (map.get(id) ?? '') : '';
}

export async function reports(ctx: TenantContext, kind: string): Promise<ReportResult> {
  const tenantId = ctx.tenantId;
  return withTenantTransaction(tenantId, async (tx) => {
    if (kind === 'income-expense') {
      const incomeRows = await tx.select().from(income).where(eq(income.tenantId, tenantId));
      const expenseRows = await tx.select().from(expenses).where(eq(expenses.tenantId, tenantId));
      const incomeCats = await nameLookup(tx, tenantId, namedRegistryTables['income-categories']);
      const expenseCats = await nameLookup(tx, tenantId, namedRegistryTables['expense-categories']);
      const methods = await nameLookup(tx, tenantId, namedRegistryTables['payment-methods']);
      const rows: ReportRow[] = [
        ...incomeRows.map((row) => ({
          date: row.receivedOn,
          type: 'Income',
          reference: row.receiptNumber,
          category: lookup(incomeCats, row.categoryId),
          party: row.source,
          method: lookup(methods, row.paymentMethodId),
          status: row.status,
          income: money(row.amount),
          expense: null,
        })),
        ...expenseRows.map((row) => ({
          date: row.incurredOn,
          type: 'Expense',
          reference: row.voucherNumber,
          category: lookup(expenseCats, row.categoryId),
          party: row.payee,
          method: lookup(methods, row.paymentMethodId),
          status: row.status,
          income: null,
          expense: money(row.amount),
        })),
      ].sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const incomeTotal = incomeRows.reduce((s, r) => s + Number(r.amount), 0);
      const expenseTotal = expenseRows.reduce((s, r) => s + Number(r.amount), 0);
      return {
        columns: [
          { key: 'date', label: 'Date', kind: 'date' },
          { key: 'type', label: 'Type' },
          { key: 'reference', label: 'Reference' },
          { key: 'category', label: 'Category' },
          { key: 'party', label: 'Source / payee' },
          { key: 'method', label: 'Payment method' },
          { key: 'status', label: 'Status', kind: 'status' },
          { key: 'income', label: 'Income', align: 'right', kind: 'money' },
          { key: 'expense', label: 'Expense', align: 'right', kind: 'money' },
        ],
        rows,
        summary: [
          { label: 'Total income', value: money(incomeTotal) },
          { label: 'Total expenses', value: money(expenseTotal) },
          { label: 'Net', value: money(incomeTotal - expenseTotal) },
        ],
      };
    }

    if (kind === 'arrears') {
      const dues = await tx
        .select()
        .from(subscriptionDues)
        .where(and(eq(subscriptionDues.tenantId, tenantId), eq(subscriptionDues.status, 'unpaid')))
        .orderBy(subscriptionDues.dueDate);
      const memberRows = await tx.select().from(members).where(eq(members.tenantId, tenantId));
      const subRows = await tx.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId));
      const planRows = await tx.select().from(membershipPlans).where(eq(membershipPlans.tenantId, tenantId));
      const today = todayIso();
      const rows = dues.map((due) => {
        const member = memberRows.find((item) => item.id === due.memberId);
        const sub = subRows.find((item) => item.id === due.subscriptionId);
        const plan = planRows.find((item) => item.id === sub?.planId);
        const daysOverdue = Math.max(0, Math.floor((Date.parse(today) - Date.parse(due.dueDate)) / 86_400_000));
        return {
          memberCode: member?.code ?? '',
          member: personName(member),
          phone: member?.phone ?? '',
          email: member?.email ?? '',
          plan: plan?.name ?? '',
          dueDate: due.dueDate,
          daysOverdue,
          status: daysOverdue > 0 ? 'overdue' : 'due',
          amount: money(due.amount),
        };
      });
      const total = dues.reduce((s, r) => s + Number(r.amount), 0);
      return {
        columns: [
          { key: 'memberCode', label: 'Member #' },
          { key: 'member', label: 'Member' },
          { key: 'phone', label: 'Phone' },
          { key: 'email', label: 'Email' },
          { key: 'plan', label: 'Plan' },
          { key: 'dueDate', label: 'Due date', kind: 'date' },
          { key: 'daysOverdue', label: 'Days overdue', align: 'right' },
          { key: 'status', label: 'Status', kind: 'status' },
          { key: 'amount', label: 'Amount', align: 'right', kind: 'money' },
        ],
        rows,
        summary: [
          { label: 'Outstanding dues', value: String(rows.length) },
          { label: 'Overdue', value: String(rows.filter((row) => row.status === 'overdue').length) },
          { label: 'Total outstanding', value: money(total) },
        ],
      };
    }

    if (kind === 'membership') {
      const memberRows = await tx
        .select()
        .from(members)
        .where(eq(members.tenantId, tenantId))
        .orderBy(members.lastName);
      const rows: ReportRow[] = [];
      const counts: Record<string, number> = {};
      for (const member of memberRows) {
        const computed = await memberStatus(tx, tenantId, member);
        counts[computed.status] = (counts[computed.status] ?? 0) + 1;
        rows.push({
          code: member.code,
          member: personName(member),
          phone: member.phone ?? '',
          email: member.email ?? '',
          joinedOn: member.joinedOn ?? '',
          plan: computed.plan?.name ?? '',
          endDate: computed.subscription?.endDate ?? '',
          status: computed.status,
        });
      }
      return {
        columns: [
          { key: 'code', label: 'Member #' },
          { key: 'member', label: 'Member' },
          { key: 'phone', label: 'Phone' },
          { key: 'email', label: 'Email' },
          { key: 'joinedOn', label: 'Joined', kind: 'date' },
          { key: 'plan', label: 'Plan' },
          { key: 'endDate', label: 'Subscription ends', kind: 'date' },
          { key: 'status', label: 'Status', kind: 'status' },
        ],
        rows,
        summary: [
          { label: 'Members', value: String(rows.length) },
          ...Object.entries(counts).map(([status, count]) => ({
            label: status.charAt(0).toUpperCase() + status.slice(1),
            value: String(count),
          })),
        ],
      };
    }

    if (kind === 'attendance') {
      const scopedSquadIds = squadIdsForQuery(ctx);
      const attendance = await tx.select().from(trainingAttendance).where(eq(trainingAttendance.tenantId, tenantId));
      const sessions = await tx.select().from(trainingSessions).where(eq(trainingSessions.tenantId, tenantId));
      const playerRows = await tx.select().from(players).where(eq(players.tenantId, tenantId));
      const squadRows = await tx.select().from(squads).where(eq(squads.tenantId, tenantId));
      const venueNames = await nameLookup(tx, tenantId, namedRegistryTables.venues);
      const rows = attendance
        .map((item) => {
          const session = sessions.find((entry) => entry.id === item.sessionId);
          const player = playerRows.find((entry) => entry.id === item.playerId);
          return {
            sessionDate: session ? session.startsAt.toISOString().slice(0, 16).replace('T', ' ') : '',
            squad: squadRows.find((entry) => entry.id === session?.squadId)?.name ?? '',
            squadId: session?.squadId ?? null,
            venue: lookup(venueNames, session?.venueId),
            playerCode: player?.code ?? '',
            player: personName(player),
            status: item.status,
          };
        })
        .filter((row) => !scopedSquadIds || (row.squadId !== null && scopedSquadIds.includes(row.squadId)))
        .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate))
        .map(({ squadId: _squadId, ...row }) => row);
      const attendanceRate = attendanceRatePercent(rows, await loadAttendanceCounter(tx, tenantId));
      return {
        columns: [
          { key: 'sessionDate', label: 'Session', kind: 'date' },
          { key: 'squad', label: 'Squad' },
          { key: 'venue', label: 'Venue' },
          { key: 'playerCode', label: 'Player #' },
          { key: 'player', label: 'Player' },
          { key: 'status', label: 'Attendance', kind: 'status' },
        ],
        rows,
        summary: [
          { label: 'Sessions', value: String(new Set(rows.map((item) => item.sessionDate)).size) },
          { label: 'Records', value: String(rows.length) },
          {
            label: 'Attendance rate',
            value: `${attendanceRate}%`,
          },
        ],
      };
    }

    if (kind === 'injuries') {
      if (!canViewMedical(ctx)) throw Errors.forbidden('Missing permission medical.view.');
      const scopedSquadIds = squadIdsForQuery(ctx);
      const injuryRows = await tx
        .select()
        .from(injuries)
        .where(eq(injuries.tenantId, tenantId))
        .orderBy(desc(injuries.occurredOn));
      const playerRows = await tx.select().from(players).where(eq(players.tenantId, tenantId));
      const squadRows = await tx.select().from(squads).where(eq(squads.tenantId, tenantId));
      const typeNames = await nameLookup(tx, tenantId, namedRegistryTables['injury-types']);
      const rows = injuryRows
        .map((row) => {
          const player = playerRows.find((entry) => entry.id === row.playerId);
          return {
            occurredOn: row.occurredOn,
            player: personName(player),
            squad: squadRows.find((entry) => entry.id === player?.squadId)?.name ?? '',
            squadId: player?.squadId ?? null,
            injuryType: lookup(typeNames, row.injuryTypeId),
            severity: row.severity,
            expectedReturnOn: row.expectedReturnOn ?? '',
            status: row.status,
            notes: row.notes ?? '',
          };
        })
        .filter((row) => !scopedSquadIds || (row.squadId !== null && scopedSquadIds.includes(row.squadId)))
        .map(({ squadId: _squadId, ...row }) => row);
      return {
        columns: [
          { key: 'occurredOn', label: 'Occurred', kind: 'date' },
          { key: 'player', label: 'Player' },
          { key: 'squad', label: 'Squad' },
          { key: 'injuryType', label: 'Injury type' },
          { key: 'severity', label: 'Severity' },
          { key: 'expectedReturnOn', label: 'Expected return', kind: 'date' },
          { key: 'status', label: 'Status', kind: 'status' },
          { key: 'notes', label: 'Notes' },
        ],
        rows,
        summary: [
          { label: 'Injuries', value: String(rows.length) },
          { label: 'Open', value: String(rows.filter((row) => row.status !== 'cleared').length) },
          { label: 'Cleared', value: String(rows.filter((row) => row.status === 'cleared').length) },
        ],
      };
    }

    if (kind === 'fixtures') {
      const scopedSquadIds = squadIdsForQuery(ctx);
      const fixtureRows = (
        await tx
          .select()
          .from(fixtures)
          .where(eq(fixtures.tenantId, tenantId))
          .orderBy(desc(fixtures.kickoffAt))
      ).filter((row) => !scopedSquadIds || (row.squadId !== null && scopedSquadIds.includes(row.squadId)));
      const results = await tx.select().from(matchResults).where(eq(matchResults.tenantId, tenantId));
      const squadRows = await tx.select().from(squads).where(eq(squads.tenantId, tenantId));
      const competitionNames = await nameLookup(tx, tenantId, namedRegistryTables.competitions);
      const opponentNames = await nameLookup(tx, tenantId, namedRegistryTables['opposition-teams']);
      const venueNames = await nameLookup(tx, tenantId, namedRegistryTables.venues);
      let won = 0;
      let lost = 0;
      let drawn = 0;
      const rows = fixtureRows.map((row) => {
        const result = results.find((item) => item.fixtureId === row.id);
        let outcome = '';
        if (result) {
          const ours = row.homeAway === 'away' ? result.awayScore : result.homeScore;
          const theirs = row.homeAway === 'away' ? result.homeScore : result.awayScore;
          outcome = ours > theirs ? 'Won' : ours < theirs ? 'Lost' : 'Drawn';
          if (outcome === 'Won') won += 1;
          else if (outcome === 'Lost') lost += 1;
          else drawn += 1;
        }
        return {
          kickoffAt: row.kickoffAt.toISOString().slice(0, 16).replace('T', ' '),
          competition: lookup(competitionNames, row.competitionId),
          squad: squadRows.find((entry) => entry.id === row.squadId)?.name ?? '',
          opponent: lookup(opponentNames, row.opponentId),
          venue: lookup(venueNames, row.venueId),
          homeAway: row.homeAway,
          score: result ? `${result.homeScore} - ${result.awayScore}` : '',
          outcome,
          status: row.status,
        };
      });
      return {
        columns: [
          { key: 'kickoffAt', label: 'Kickoff', kind: 'date' },
          { key: 'competition', label: 'Competition' },
          { key: 'squad', label: 'Squad' },
          { key: 'opponent', label: 'Opponent' },
          { key: 'venue', label: 'Venue' },
          { key: 'homeAway', label: 'Home / away', kind: 'status' },
          { key: 'score', label: 'Score (H - A)', align: 'right' },
          { key: 'outcome', label: 'Result' },
          { key: 'status', label: 'Status', kind: 'status' },
        ],
        rows,
        summary: [
          { label: 'Fixtures', value: String(rows.length) },
          { label: 'Won', value: String(won) },
          { label: 'Lost', value: String(lost) },
          { label: 'Drawn', value: String(drawn) },
        ],
      };
    }

    throw Errors.notFound('Unknown report.');
  });
}

export { documentSequences, sql, listEntity };
