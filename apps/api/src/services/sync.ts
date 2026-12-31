import {
  assessmentSubmitPayloadSchema,
  attendanceUpsertPayloadSchema,
  availabilityUpsertPayloadSchema,
  evaluationSubmitPayloadSchema,
  hasPermission,
  injuryUpsertPayloadSchema,
  matchEventPayloadSchema,
  matchEventReversalPayloadSchema,
  timestampSchema,
  type PermissionKey,
  type SyncTransaction,
} from '@cluberp/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { TenantContext } from '../context/tenant.js';
import {
  clientTransactions,
  measurementUnits,
  optionItems,
  optionSets,
  parameterVersions,
  parameters,
  playerAvailability,
  templateVersions,
  templates,
} from '../db/schema/performance.js';
import { ageGroups, playerPositions, venues } from '../db/schema/master-data.js';
import {
  fixtures,
  injuries,
  matchSquad,
  players,
  squads,
  trainingAttendance,
  trainingSessions,
} from '../db/schema/rugby.js';
import { withTenantTransaction } from '../db/tenant-tx.js';
import type { DbTx } from '../db/types.js';
import { Errors } from '../errors/app-error.js';
import { isUniqueViolation, toClientError } from '../errors/client-error.js';
import { newId } from '../lib/ids.js';
import { logger } from '../lib/logger.js';
import { assertSquadAccess, canViewMedical } from './access.js';
import { clubSport, inClubSport } from './club-sport.js';
import { saveInjuryInTx, upsertAttendanceRecord } from './club.js';
import { lockTenantSync } from './edit-conflicts.js';
import {
  reverseMatchEventInTx,
  submitAssessmentInTx,
  submitMatchEventInTx,
  upsertAvailabilityInTx,
} from './performance.js';

type Collection<T> = { upserts: T[]; ids: string[] };

type SyncResult = {
  clientTransactionId: string;
  status: 'applied' | 'duplicate' | 'rejected' | 'conflict';
  serverId?: string | null;
  error?: { code: string; message: string; fields?: Record<string, string> };
  conflict?: { reason: string; serverRecord: Record<string, unknown> };
  originalStatus?: string;
};

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function parseSince(since: string | undefined): Date | null {
  if (!since) return null;
  const parsed = new Date(since);
  if (Number.isNaN(parsed.getTime())) throw Errors.validation('since must be an ISO-8601 timestamp.', { since: 'Invalid.' });
  return parsed;
}

function changedSince(updatedAt: Date | string | null | undefined, since: Date | null): boolean {
  if (!since) return true;
  if (!updatedAt) return true;
  const value = updatedAt instanceof Date ? updatedAt : new Date(updatedAt);
  return value.getTime() > since.getTime();
}

function collection<T extends { id: string }>(rows: T[], upserts: T[]): Collection<T> {
  return { upserts, ids: rows.map((row) => row.id) };
}

export async function pullConfig(ctx: TenantContext, sinceRaw: string | undefined) {
  const since = parseSince(sinceRaw);
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await lockTenantSync(tx, ctx.tenantId);
    const sport = await clubSport(tx, ctx.tenantId);
    const unitRows = await tx.select().from(measurementUnits).where(eq(measurementUnits.tenantId, ctx.tenantId));
    const setRows = await tx.select().from(optionSets).where(eq(optionSets.tenantId, ctx.tenantId));
    const itemRows = await tx.select().from(optionItems).where(eq(optionItems.tenantId, ctx.tenantId));
    const parameterRows = await tx
      .select()
      .from(parameters)
      .where(and(eq(parameters.tenantId, ctx.tenantId), inClubSport(parameters.sportId, sport.id)));
    const versionRows = await tx.select().from(parameterVersions).where(eq(parameterVersions.tenantId, ctx.tenantId));
    const templateRows = await tx
      .select()
      .from(templates)
      .where(and(eq(templates.tenantId, ctx.tenantId), inClubSport(templates.sportId, sport.id)));
    const templateVersionRows = await tx.select().from(templateVersions).where(eq(templateVersions.tenantId, ctx.tenantId));
    const positionRows = await tx.select().from(playerPositions).where(eq(playerPositions.tenantId, ctx.tenantId));
    const ageGroupRows = await tx.select().from(ageGroups).where(eq(ageGroups.tenantId, ctx.tenantId));
    const venueRows = await tx.select().from(venues).where(eq(venues.tenantId, ctx.tenantId));

    const sportsMapped = [sport].map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      status: row.status,
      updatedAt: iso(row.updatedAt),
    }));
    const unitsMapped = unitRows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      symbol: row.symbol,
      status: row.status,
      updatedAt: iso(row.updatedAt),
    }));
    const optionSetsMapped = setRows.map((row) => {
      const items = itemRows
        .filter((item) => item.optionSetId === row.id)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((item) => ({
          id: item.id,
          code: item.code,
          label: item.label,
          sortOrder: item.sortOrder,
          status: item.status,
          countsTowardAttendance: item.countsTowardAttendance,
        }));
      const itemChanged = itemRows.some(
        (item) => item.optionSetId === row.id && changedSince(item.updatedAt, since),
      );
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        status: row.status,
        items,
        updatedAt: iso(row.updatedAt),
        _changed: changedSince(row.updatedAt, since) || itemChanged,
      };
    });
    const parametersMapped = parameterRows.map((row) => {
      const current = versionRows.find((item) => item.id === row.currentVersionId);
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        sportId: row.sportId,
        status: row.status,
        versionId: current?.id ?? '',
        version: current?.version ?? 0,
        valueType: current?.valueType ?? 'text',
        unitId: current?.unitId ?? null,
        optionSetId: current?.optionSetId ?? null,
        minValue: current?.minValue === null || current?.minValue === undefined ? null : Number(current.minValue),
        maxValue: current?.maxValue === null || current?.maxValue === undefined ? null : Number(current.maxValue),
        updatedAt: iso(row.updatedAt),
      };
    });
    const templatesMapped = templateRows.map((row) => {
      const current = templateVersionRows.find((item) => item.id === row.currentVersionId);
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        kind: row.kind,
        sportId: row.sportId,
        status: row.status,
        versionId: current?.id ?? '',
        version: current?.version ?? 0,
        definition: current?.definition ?? { parameters: [] },
        updatedAt: iso(row.updatedAt),
      };
    });
    const named = (rows: Array<{ id: string; code: string; name: string; status: string; updatedAt: Date }>) =>
      rows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        status: row.status,
        updatedAt: iso(row.updatedAt),
      }));

    const serverTime = new Date().toISOString();
    return {
      nextCursor: serverTime,
      serverTime,
      hasMore: false,
      sports: collection(
        sportsMapped,
        sportsMapped.filter((row) => changedSince(row.updatedAt, since)),
      ),
      measurementUnits: collection(
        unitsMapped,
        unitsMapped.filter((row) => changedSince(row.updatedAt, since)),
      ),
      optionSets: {
        ids: optionSetsMapped.map((row) => row.id),
        upserts: optionSetsMapped.filter((row) => row._changed).map(({ _changed: _, ...row }) => row),
      },
      parameters: collection(
        parametersMapped,
        parametersMapped.filter((row) => changedSince(row.updatedAt, since)),
      ),
      templates: collection(
        templatesMapped,
        templatesMapped.filter((row) => changedSince(row.updatedAt, since)),
      ),
      positions: collection(
        named(positionRows),
        named(positionRows).filter((row) => changedSince(row.updatedAt, since)),
      ),
      ageGroups: collection(
        named(ageGroupRows),
        named(ageGroupRows).filter((row) => changedSince(row.updatedAt, since)),
      ),
      venues: collection(
        named(venueRows),
        named(venueRows).filter((row) => changedSince(row.updatedAt, since)),
      ),
    };
  });
}

export async function pullSquad(ctx: TenantContext, squadId: string, sinceRaw: string | undefined) {
  const since = parseSince(sinceRaw);
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await lockTenantSync(tx, ctx.tenantId);
    const [squad] = await tx
      .select()
      .from(squads)
      .where(and(eq(squads.id, squadId), eq(squads.tenantId, ctx.tenantId)))
      .limit(1);
    if (!squad) throw Errors.notFound('Squad not found.');
    assertSquadAccess(ctx, squad.id, 'Squad not found.');

    const playerRows = await tx
      .select()
      .from(players)
      .where(and(eq(players.tenantId, ctx.tenantId), eq(players.squadId, squadId)));
    const playerIds = playerRows.map((row) => row.id);
    const sessionRows = await tx
      .select()
      .from(trainingSessions)
      .where(and(eq(trainingSessions.tenantId, ctx.tenantId), eq(trainingSessions.squadId, squadId)));
    const sessionIds = sessionRows.map((row) => row.id);
    const attendanceRows =
      sessionIds.length === 0
        ? []
        : await tx
            .select()
            .from(trainingAttendance)
            .where(and(eq(trainingAttendance.tenantId, ctx.tenantId), inArray(trainingAttendance.sessionId, sessionIds)));
    const fixtureRows = await tx
      .select()
      .from(fixtures)
      .where(and(eq(fixtures.tenantId, ctx.tenantId), eq(fixtures.squadId, squadId)));
    const fixtureIds = fixtureRows.map((row) => row.id);
    const matchSquadRows =
      fixtureIds.length === 0
        ? []
        : await tx
            .select()
            .from(matchSquad)
            .where(and(eq(matchSquad.tenantId, ctx.tenantId), inArray(matchSquad.fixtureId, fixtureIds)));
    const availabilityRows =
      playerIds.length === 0
        ? []
        : await tx
            .select()
            .from(playerAvailability)
            .where(and(eq(playerAvailability.tenantId, ctx.tenantId), inArray(playerAvailability.playerId, playerIds)));
    const medical = canViewMedical(ctx);
    const injuryRows =
      !medical || playerIds.length === 0
        ? []
        : await tx
            .select()
            .from(injuries)
            .where(and(eq(injuries.tenantId, ctx.tenantId), inArray(injuries.playerId, playerIds)));

    const playersMapped = playerRows.map((row) => ({
      id: row.id,
      code: row.code,
      firstName: row.firstName,
      lastName: row.lastName,
      dateOfBirth: row.dateOfBirth,
      positionId: row.positionId,
      squadId: row.squadId,
      jerseyNumber: row.jerseyNumber,
      status: row.status,
      photoUpdatedAt: row.photoData ? iso(row.updatedAt) : null,
      updatedAt: iso(row.updatedAt),
      medicalNotes: medical ? row.medicalNotes : null,
    }));
    const sessionsMapped = sessionRows.map((row) => ({
      id: row.id,
      squadId: row.squadId,
      venueId: row.venueId,
      startsAt: iso(row.startsAt),
      notes: row.notes,
      updatedAt: iso(row.updatedAt),
    }));
    const attendanceMapped = attendanceRows.map((row) => ({
      id: row.id,
      sessionId: row.sessionId,
      playerId: row.playerId,
      status: row.status,
      remarks: row.remarks,
      recordedBy: row.recordedBy,
      recordedAt: iso(row.recordedAt),
      updatedAt: iso(row.updatedAt),
    }));
    const fixturesMapped = fixtureRows.map((row) => ({
      id: row.id,
      squadId: row.squadId,
      seasonId: row.seasonId,
      opponentId: row.opponentId,
      venueId: row.venueId,
      homeAway: row.homeAway,
      kickoffAt: iso(row.kickoffAt),
      status: row.status,
      period: row.period,
      updatedAt: iso(row.updatedAt),
    }));
    const matchSquadMapped = matchSquadRows.map((row) => ({
      id: `${row.fixtureId}:${row.playerId}`,
      fixtureId: row.fixtureId,
      playerId: row.playerId,
      jerseyNumber: row.jerseyNumber,
      updatedAt: iso(row.updatedAt),
    }));
    const availabilityMapped = availabilityRows.map((row) => ({
      id: row.id,
      playerId: row.playerId,
      status: row.status,
      effectiveOn: row.effectiveOn,
      notes: row.notes,
      updatedAt: iso(row.updatedAt),
    }));
    const injuriesMapped = injuryRows.map((row) => ({
      id: row.id,
      playerId: row.playerId,
      injuryTypeId: row.injuryTypeId,
      occurredOn: row.occurredOn,
      severity: row.severity,
      expectedReturnOn: row.expectedReturnOn,
      notes: row.notes,
      status: row.status,
      updatedAt: iso(row.updatedAt),
    }));

    const serverTime = new Date().toISOString();
    return {
      squadId,
      nextCursor: serverTime,
      serverTime,
      hasMore: false,
      players: collection(
        playersMapped,
        playersMapped.filter((row) => changedSince(row.updatedAt, since)),
      ),
      trainingSessions: collection(
        sessionsMapped,
        sessionsMapped.filter((row) => changedSince(row.updatedAt, since)),
      ),
      attendance: collection(
        attendanceMapped,
        attendanceMapped.filter((row) => changedSince(row.updatedAt, since)),
      ),
      fixtures: collection(
        fixturesMapped,
        fixturesMapped.filter((row) => changedSince(row.updatedAt, since)),
      ),
      matchSquad: collection(
        matchSquadMapped,
        matchSquadMapped.filter((row) => changedSince(row.updatedAt, since)),
      ),
      availability: collection(
        availabilityMapped,
        availabilityMapped.filter((row) => changedSince(row.updatedAt, since)),
      ),
      injuries: medical
        ? collection(
            injuriesMapped,
            injuriesMapped.filter((row) => changedSince(row.updatedAt, since)),
          )
        : { upserts: [], ids: [] },
    };
  });
}

function requireItemPermission(ctx: TenantContext, permission: PermissionKey) {
  if (!hasPermission(ctx.permissions, permission)) {
    throw Errors.forbidden(`Missing permission ${permission}.`);
  }
}

function parsePayload<T>(schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false; error: { flatten: () => { fieldErrors: Record<string, string[] | undefined>; formErrors: string[] } } } }, payload: unknown): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const flat = result.error.flatten();
    const fields: Record<string, string> = {};
    for (const [key, messages] of Object.entries(flat.fieldErrors)) {
      if (messages?.[0]) fields[key] = messages[0];
    }
    throw Errors.validation(flat.formErrors[0] || Object.values(fields)[0] || 'Payload is invalid.', fields);
  }
  return result.data;
}

async function assertSquadHint(tx: DbTx, ctx: TenantContext, squadId: string | undefined, actualSquadId: string | null | undefined) {
  if (!squadId) return;
  const [squad] = await tx
    .select({ id: squads.id })
    .from(squads)
    .where(and(eq(squads.id, squadId), eq(squads.tenantId, ctx.tenantId)))
    .limit(1);
  if (!squad) throw Errors.notFound('Squad not found.');
  assertSquadAccess(ctx, squad.id, 'Squad not found.');
  if (actualSquadId && actualSquadId !== squadId) {
    throw Errors.validation('Record does not belong to this squad.', { squadId: 'Mismatch.' });
  }
}

function attendanceConflict(record: {
  id: string;
  sessionId: string;
  playerId: string;
  status: string;
  remarks: string | null;
  recordedBy: string | null;
  recordedAt: Date | null;
  updatedAt: Date;
}): SyncResult['conflict'] {
  return {
    reason: 'Attendance was updated by another coach.',
    serverRecord: {
      id: record.id,
      sessionId: record.sessionId,
      playerId: record.playerId,
      status: record.status,
      remarks: record.remarks,
      recordedBy: record.recordedBy,
      recordedAt: iso(record.recordedAt),
      updatedAt: iso(record.updatedAt),
    },
  };
}

async function applyOne(tx: DbTx, ctx: TenantContext, item: SyncTransaction): Promise<SyncResult> {
  const occurredAt = item.occurredAt;
  if (occurredAt !== undefined && !timestampSchema.safeParse(occurredAt).success) {
    throw Errors.validation('occurredAt must be a valid date and time.', { occurredAt: 'Invalid.' });
  }
  const recordedAt = occurredAt ?? new Date().toISOString();
  switch (item.type) {
    case 'attendance.upsert': {
      requireItemPermission(ctx, 'training.edit');
      const payload = parsePayload(attendanceUpsertPayloadSchema, item.payload);
      const [session] = await tx
        .select()
        .from(trainingSessions)
        .where(and(eq(trainingSessions.id, payload.sessionId), eq(trainingSessions.tenantId, ctx.tenantId)))
        .limit(1);
      if (!session) throw Errors.notFound('Training session not found.');
      await assertSquadHint(tx, ctx, item.squadId, session.squadId);
      const result = await upsertAttendanceRecord(tx, ctx, payload.sessionId, {
        playerId: payload.playerId,
        status: payload.status,
        allowInactiveStatus: true,
        remarks: payload.remarks,
        expectedUpdatedAt: payload.expectedUpdatedAt,
        recordedAt,
      });
      if (result.outcome === 'conflict') {
        return {
          clientTransactionId: item.clientTransactionId,
          status: 'conflict',
          serverId: result.record.id,
          conflict: attendanceConflict(result.record),
        };
      }
      return { clientTransactionId: item.clientTransactionId, status: 'applied', serverId: result.record.id };
    }
    case 'assessment.submit': {
      requireItemPermission(ctx, 'performance.create');
      const payload = parsePayload(assessmentSubmitPayloadSchema, item.payload);
      const row = await submitAssessmentInTx(
        tx,
        ctx,
        {
          ...payload,
          recordedAt: payload.recordedAt ?? occurredAt,
        },
        'assessment',
      );
      await assertSquadHint(tx, ctx, item.squadId, row.squadId);
      return { clientTransactionId: item.clientTransactionId, status: 'applied', serverId: row.id };
    }
    case 'evaluation.submit': {
      requireItemPermission(ctx, 'performance.create');
      const payload = parsePayload(evaluationSubmitPayloadSchema, item.payload);
      const row = await submitAssessmentInTx(
        tx,
        ctx,
        {
          ...payload,
          recordedAt: payload.recordedAt ?? occurredAt,
        },
        'evaluation',
      );
      await assertSquadHint(tx, ctx, item.squadId, row.squadId);
      return { clientTransactionId: item.clientTransactionId, status: 'applied', serverId: row.id };
    }
    case 'match.event': {
      requireItemPermission(ctx, 'performance.create');
      const payload = parsePayload(matchEventPayloadSchema, item.payload);
      const [fixture] = await tx
        .select()
        .from(fixtures)
        .where(and(eq(fixtures.id, payload.fixtureId), eq(fixtures.tenantId, ctx.tenantId)))
        .limit(1);
      if (!fixture) throw Errors.notFound('Fixture not found.');
      await assertSquadHint(tx, ctx, item.squadId, fixture.squadId);
      const row = await submitMatchEventInTx(tx, ctx, payload.fixtureId, {
        id: payload.id,
        playerId: payload.playerId,
        parameterVersionId: payload.parameterVersionId,
        eventCode: payload.eventCode,
        period: payload.period,
        numericValue: payload.numericValue,
        recordedAt: payload.recordedAt ?? occurredAt,
      });
      return { clientTransactionId: item.clientTransactionId, status: 'applied', serverId: row!.id };
    }
    case 'match.event.reversal': {
      if (
        !hasPermission(ctx.permissions, 'performance.create') &&
        !hasPermission(ctx.permissions, 'performance.edit')
      ) {
        throw Errors.forbidden('Missing permission performance.create or performance.edit.');
      }
      const payload = parsePayload(matchEventReversalPayloadSchema, item.payload);
      let eventId = payload.reversesServerId;
      if (!eventId && payload.reversesClientTransactionId) {
        const [originalTx] = await tx
          .select()
          .from(clientTransactions)
          .where(
            and(
              eq(clientTransactions.tenantId, ctx.tenantId),
              eq(clientTransactions.clientTransactionId, payload.reversesClientTransactionId),
            ),
          )
          .limit(1);
        const original = originalTx?.result as SyncResult | undefined;
        if (!originalTx || originalTx.status !== 'applied' || !original?.serverId) {
          throw Errors.notFound('Original match event was not found.');
        }
        eventId = original.serverId;
      }
      if (!eventId) throw Errors.validation('reversesClientTransactionId or reversesServerId is required.');
      const row = await reverseMatchEventInTx(tx, ctx, eventId, {
        id: payload.id,
        recordedAt: payload.recordedAt ?? occurredAt,
      });
      return { clientTransactionId: item.clientTransactionId, status: 'applied', serverId: row!.id };
    }
    case 'availability.upsert': {
      requireItemPermission(ctx, 'performance.edit');
      const payload = parsePayload(availabilityUpsertPayloadSchema, item.payload);
      const row = await upsertAvailabilityInTx(tx, ctx, payload.playerId, {
        ...payload,
        allowInactiveStatus: true,
        recordedAt,
      });
      return { clientTransactionId: item.clientTransactionId, status: 'applied', serverId: row!.id };
    }
    case 'injury.upsert': {
      requireItemPermission(ctx, 'medical.edit');
      const payload = parsePayload(injuryUpsertPayloadSchema, item.payload);
      const row = await saveInjuryInTx(
        tx,
        ctx,
        {
          playerId: payload.playerId,
          injuryTypeId: payload.injuryTypeId,
          occurredOn: payload.occurredOn,
          severity: payload.severity,
          expectedReturnOn: payload.expectedReturnOn,
          notes: payload.notes,
          status: payload.status,
        },
        payload.id,
        {
          expectedUpdatedAt: payload.expectedUpdatedAt,
          recordedAt,
          createIfMissing: true,
          allowInactiveStatus: true,
        },
      );
      return { clientTransactionId: item.clientTransactionId, status: 'applied', serverId: row!.id };
    }
    default:
      throw Errors.validation('Unknown transaction type.', { type: 'Unsupported.' });
  }
}

function resultFromError(clientTransactionId: string, cause: unknown): SyncResult {
  if (isUniqueViolation(cause)) {
    // Not a decision about this record. The phone retries a 500 by itself, but not a 409.
    logger.error({ err: cause, clientTransactionId }, 'Sync item still collides after a second try');
    throw Errors.internal();
  }
  const error = toClientError(cause);
  if (error) {
    if (error.code === 'CONFLICT') {
      return {
        clientTransactionId,
        status: 'conflict',
        conflict: { reason: error.message, serverRecord: error.serverRecord ?? {} },
      };
    }
    return {
      clientTransactionId,
      status: 'rejected',
      error: { code: error.code, message: error.message, ...(error.fields ? { fields: error.fields } : {}) },
    };
  }
  throw cause;
}

async function claimTransaction(tx: DbTx, ctx: TenantContext, item: SyncTransaction): Promise<SyncResult | null> {
  const inserted = await tx
    .insert(clientTransactions)
    .values({
      id: newId(),
      tenantId: ctx.tenantId,
      clientTransactionId: item.clientTransactionId,
      userId: ctx.userId,
      type: item.type,
      status: 'pending',
      result: {},
    })
    .onConflictDoNothing({
      target: [clientTransactions.tenantId, clientTransactions.clientTransactionId],
    })
    .returning({ id: clientTransactions.id });
  if (inserted.length > 0) return null;
  const [existing] = await tx
    .select()
    .from(clientTransactions)
    .where(
      and(
        eq(clientTransactions.tenantId, ctx.tenantId),
        eq(clientTransactions.clientTransactionId, item.clientTransactionId),
      ),
    )
    .limit(1);
  const original = (existing?.result ?? {}) as SyncResult;
  return {
    ...original,
    clientTransactionId: item.clientTransactionId,
    status: 'duplicate',
    originalStatus: existing?.status ?? original.status,
    serverId: original.serverId ?? null,
  };
}

async function storeResult(tx: DbTx, ctx: TenantContext, item: SyncTransaction, result: SyncResult) {
  await tx
    .update(clientTransactions)
    .set({
      status: result.status,
      result: result as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(clientTransactions.tenantId, ctx.tenantId),
        eq(clientTransactions.clientTransactionId, item.clientTransactionId),
      ),
    );
}

async function applyInSavepoint(tx: DbTx, ctx: TenantContext, item: SyncTransaction): Promise<SyncResult> {
  await tx.execute(sql`SAVEPOINT apply_sync_item`);
  try {
    const applied = await applyOne(tx, ctx, item);
    await tx.execute(sql`RELEASE SAVEPOINT apply_sync_item`);
    return applied;
  } catch (error) {
    await tx.execute(sql`ROLLBACK TO SAVEPOINT apply_sync_item`);
    throw error;
  }
}

export async function applyTransactions(ctx: TenantContext, transactions: SyncTransaction[]) {
  const results: SyncResult[] = [];
  for (const item of transactions) {
    const result = await withTenantTransaction(ctx.tenantId, async (tx) => {
      const duplicate = await claimTransaction(tx, ctx, item);
      if (duplicate) return duplicate;
      const applied = await applyInSavepoint(tx, ctx, item)
        // Another request saved the same record in between. It is visible now, so the second try gets the usual answer.
        .catch((error: unknown) => (isUniqueViolation(error) ? applyInSavepoint(tx, ctx, item) : Promise.reject(error)))
        .catch((error: unknown) => resultFromError(item.clientTransactionId, error));
      await storeResult(tx, ctx, item, applied);
      return applied;
    });
    results.push(result);
  }
  return { results };
}
