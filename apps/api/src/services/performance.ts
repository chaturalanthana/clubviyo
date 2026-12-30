import { createHash } from 'node:crypto';
import { MAX_STORED_DECIMAL, hasPermission, type SubmitAssessment, type SubmitMatchEvent } from '@cluberp/shared';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { TenantContext } from '../context/tenant.js';
import {
  assessmentValues,
  assessments,
  injuryUpdates,
  matchPerformanceEvents,
  matchRecorders,
  optionItems,
  parameterVersions,
  parameters,
  playerAvailability,
  templateVersions,
  templates,
} from '../db/schema/performance.js';
import { seasons } from '../db/schema/master-data.js';
import { fixtures, injuries, players, squads, trainingAttendance, trainingSessions } from '../db/schema/rugby.js';
import { tenantSettings, tenants } from '../db/schema/tenants.js';
import { users } from '../db/schema/users.js';
import { withTenantTransaction } from '../db/tenant-tx.js';
import type { DbTx } from '../db/types.js';
import { Errors } from '../errors/app-error.js';
import { isUuid, newId } from '../lib/ids.js';
import { findMembershipWithPermissions } from '../repositories/rbac.js';
import {
  assertSquadAccess,
  canEditMedical,
  canViewMedical,
  squadIdsForQuery,
} from './access.js';
import { editedBy, hasUnseenEdit, isSuperseded, lockTenantSync, queuedEdit } from './edit-conflicts.js';
import { netMatchScore, scoreCapturedValue, scoreMatchEvent } from './scoring.js';
import { assertStatusOption, attendanceRatePercent, loadAttendanceCounter } from './status-options.js';

function storedScore(score: number): string {
  if (!Number.isFinite(score) || Math.abs(score) > MAX_STORED_DECIMAL) {
    throw Errors.validation('Score is too large to store. Check the value and its scoring points.');
  }
  return String(score);
}

async function requirePlayer(tx: DbTx, ctx: TenantContext, idOrCode: string) {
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
  return row;
}

async function requireFixture(tx: DbTx, ctx: TenantContext, fixtureId: string) {
  const [fixture] = await tx
    .select()
    .from(fixtures)
    .where(and(eq(fixtures.id, fixtureId), eq(fixtures.tenantId, ctx.tenantId)))
    .limit(1);
  if (!fixture) throw Errors.notFound('Fixture not found.');
  assertSquadAccess(ctx, fixture.squadId, 'Fixture not found.');
  return fixture;
}

async function requireRecorder(tx: DbTx, ctx: TenantContext, fixtureId: string) {
  const assigned = await tx
    .select()
    .from(matchRecorders)
    .where(and(eq(matchRecorders.fixtureId, fixtureId), eq(matchRecorders.tenantId, ctx.tenantId)));
  if (assigned.length === 0) return;
  if (!assigned.some((row) => row.userId === ctx.userId)) {
    throw Errors.forbidden('You are not a recorder for this match.');
  }
}

export async function getMeContext(ctx: TenantContext) {
  const membership = await findMembershipWithPermissions(ctx.userId, ctx.tenantId);
  if (!membership) throw Errors.tenantInvalid();
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, ctx.userId)).limit(1);
    const [club] = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
    const [settings] = await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, ctx.tenantId)).limit(1);
    if (!user || !club) throw Errors.notFound('Club not found.');
    const scopedSquadIds = squadIdsForQuery(ctx);
    const squadFilters = [eq(squads.tenantId, ctx.tenantId)];
    if (scopedSquadIds) {
      if (scopedSquadIds.length === 0) {
        const seasonRows = await tx.select().from(seasons).where(eq(seasons.tenantId, ctx.tenantId));
        return contextPayload(user, club, settings, membership, [], seasonRows);
      }
      squadFilters.push(inArray(squads.id, [...scopedSquadIds]));
    }
    const squadRows = await tx.select().from(squads).where(and(...squadFilters));
    const seasonRows = await tx.select().from(seasons).where(eq(seasons.tenantId, ctx.tenantId));
    return contextPayload(user, club, settings, membership, squadRows, seasonRows);
  });
}

function contextPayload(
  user: typeof users.$inferSelect,
  club: typeof tenants.$inferSelect,
  settings: typeof tenantSettings.$inferSelect | undefined,
  membership: { roleId: string; roleKey: string; permissions: string[]; squadScope: string },
  squadRows: Array<typeof squads.$inferSelect>,
  seasonRows: Array<typeof seasons.$inferSelect>,
) {
  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      mustChangePassword: Boolean(user.mustChangePassword),
    },
    club: {
      id: club.id,
      name: club.name,
      timezone: settings?.timeZone ?? 'Asia/Colombo',
    },
    membership: {
      roleId: membership.roleId,
      roleKey: membership.roleKey,
      permissions: membership.permissions,
      squadScope: membership.squadScope === 'assigned' ? 'assigned' : 'all',
    },
    squads: squadRows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      seasonId: row.seasonId,
      sportId: row.sportId,
      status: row.status,
    })),
    seasons: seasonRows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      startDate: String(row.startDate),
      endDate: String(row.endDate),
      status: row.status,
    })),
    offlinePolicy: {
      normalAccessHours: settings?.offlineNormalHours ?? 72,
      medicalAccessHours: settings?.offlineMedicalHours ?? 24,
    },
    serverTime: new Date().toISOString(),
  };
}

export async function coachingDashboard(ctx: TenantContext, squadId: string | undefined) {
  if (!squadId) throw Errors.validation('squadId is required.', { squadId: 'Required.' });
  if (!isUuid(squadId)) throw Errors.validation('squadId must be a valid ID.', { squadId: 'Invalid ID.' });
  return withTenantTransaction(ctx.tenantId, async (tx) => {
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
    const sessions = await tx
      .select()
      .from(trainingSessions)
      .where(and(eq(trainingSessions.tenantId, ctx.tenantId), eq(trainingSessions.squadId, squadId)));
    const sessionIds = sessions.map((row) => row.id);
    const attendance =
      sessionIds.length === 0
        ? []
        : await tx
            .select()
            .from(trainingAttendance)
            .where(and(eq(trainingAttendance.tenantId, ctx.tenantId), inArray(trainingAttendance.sessionId, sessionIds)));
    const attendanceRate = attendanceRatePercent(attendance, await loadAttendanceCounter(tx, ctx.tenantId));

    const availabilityRows =
      playerIds.length === 0
        ? []
        : await tx
            .select()
            .from(playerAvailability)
            .where(and(eq(playerAvailability.tenantId, ctx.tenantId), inArray(playerAvailability.playerId, playerIds)))
            .orderBy(desc(playerAvailability.effectiveOn), desc(playerAvailability.recordedAt));
    const latestAvailability = new Map<string, string>();
    for (const row of availabilityRows) {
      if (!latestAvailability.has(row.playerId)) latestAvailability.set(row.playerId, row.status);
    }
    const availableCount = playerRows.filter((row) => (latestAvailability.get(row.id) ?? 'available') === 'available').length;
    const unavailableCount = playerRows.length - availableCount;

    const upcoming = await tx
      .select()
      .from(fixtures)
      .where(and(eq(fixtures.tenantId, ctx.tenantId), eq(fixtures.squadId, squadId)))
      .orderBy(fixtures.kickoffAt);
    const assessmentRows =
      playerIds.length === 0
        ? []
        : await tx
            .select()
            .from(assessments)
            .where(and(eq(assessments.tenantId, ctx.tenantId), inArray(assessments.playerId, playerIds)));
    const scored = assessmentRows.filter((row) => row.totalScore !== null);
    const averageAssessmentScore = scored.length
      ? Math.round((scored.reduce((sum, row) => sum + Number(row.totalScore), 0) / scored.length) * 100) / 100
      : 0;

    const medical = canViewMedical(ctx);
    const injuryRows = medical
      ? playerIds.length === 0
        ? []
        : await tx
            .select()
            .from(injuries)
            .where(and(eq(injuries.tenantId, ctx.tenantId), inArray(injuries.playerId, playerIds), eq(injuries.status, 'open')))
      : [];

    return {
      squadId,
      squadName: squad.name,
      playerCount: playerRows.length,
      availableCount,
      unavailableCount,
      attendanceRate,
      averageAssessmentScore,
      assessmentCount: assessmentRows.length,
      injuredCount: medical ? injuryRows.length : null,
      upcomingFixtures: upcoming
        .filter((row) => row.status === 'scheduled')
        .slice(0, 5)
        .map((row) => ({
          id: row.id,
          kickoffAt: row.kickoffAt.toISOString(),
          homeAway: row.homeAway,
          status: row.status,
        })),
      recentInjuries: medical
        ? injuryRows.slice(0, 5).map((row) => {
            const player = playerRows.find((item) => item.id === row.playerId);
            return {
              id: row.id,
              playerId: row.playerId,
              playerName: player ? `${player.firstName} ${player.lastName}` : '',
              occurredOn: row.occurredOn,
              status: row.status,
            };
          })
        : [],
    };
  });
}

export async function getPlayerPerformance(ctx: TenantContext, idOrCode: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const player = await requirePlayer(tx, ctx, idOrCode);
    const assessmentRows = await tx
      .select()
      .from(assessments)
      .where(and(eq(assessments.playerId, player.id), eq(assessments.tenantId, ctx.tenantId)))
      .orderBy(desc(assessments.recordedAt));
    const assessmentIds = assessmentRows.map((row) => row.id);
    const values =
      assessmentIds.length === 0
        ? []
        : await tx
            .select()
            .from(assessmentValues)
            .where(and(eq(assessmentValues.tenantId, ctx.tenantId), inArray(assessmentValues.assessmentId, assessmentIds)));
    const events = await tx
      .select()
      .from(matchPerformanceEvents)
      .where(and(eq(matchPerformanceEvents.playerId, player.id), eq(matchPerformanceEvents.tenantId, ctx.tenantId)))
      .orderBy(desc(matchPerformanceEvents.recordedAt));
    const availability = await tx
      .select()
      .from(playerAvailability)
      .where(and(eq(playerAvailability.playerId, player.id), eq(playerAvailability.tenantId, ctx.tenantId)))
      .orderBy(desc(playerAvailability.effectiveOn), desc(playerAvailability.recordedAt));
    const medical = canViewMedical(ctx);
    const injuryRows = medical
      ? await tx
          .select()
          .from(injuries)
          .where(and(eq(injuries.playerId, player.id), eq(injuries.tenantId, ctx.tenantId)))
          .orderBy(desc(injuries.occurredOn))
      : [];
    const updates = medical
      ? await tx
          .select()
          .from(injuryUpdates)
          .where(and(eq(injuryUpdates.playerId, player.id), eq(injuryUpdates.tenantId, ctx.tenantId)))
          .orderBy(desc(injuryUpdates.recordedAt))
      : [];

    return {
      player: {
        id: player.id,
        code: player.code,
        firstName: player.firstName,
        lastName: player.lastName,
        squadId: player.squadId,
        jerseyNumber: player.jerseyNumber,
        positionId: player.positionId,
        status: player.status,
        hasPhoto: Boolean(player.photoData),
      },
      assessments: assessmentRows.map((row) => ({
        id: row.id,
        templateId: row.templateId,
        templateVersionId: row.templateVersionId,
        kind: row.kind,
        notes: row.notes,
        recordedAt: row.recordedAt.toISOString(),
        totalScore: row.totalScore === null ? null : Number(row.totalScore),
        values: values
          .filter((value) => value.assessmentId === row.id)
          .map((value) => ({
            parameterId: value.parameterId,
            parameterVersionId: value.parameterVersionId,
            numericValue: value.numericValue === null ? null : Number(value.numericValue),
            textValue: value.textValue,
            booleanValue: value.booleanValue,
            optionItemId: value.optionItemId,
            score: value.score === null ? null : Number(value.score),
          })),
      })),
      matchEvents: events.map((row) => ({
        id: row.id,
        fixtureId: row.fixtureId,
        parameterId: row.parameterId,
        parameterVersionId: row.parameterVersionId,
        eventCode: row.eventCode,
        period: row.period,
        numericValue: row.numericValue === null ? null : Number(row.numericValue),
        score: row.score === null ? null : Number(row.score),
        eventKind: row.eventKind,
        reversesEventId: row.reversesEventId,
        recordedAt: row.recordedAt.toISOString(),
      })),
      matchScore: netMatchScore(events),
      availability: availability.map((row) => ({
        id: row.id,
        status: row.status,
        effectiveOn: row.effectiveOn,
        notes: row.notes,
        recordedAt: row.recordedAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      injuries: injuryRows,
      injuryUpdates: updates,
    };
  });
}

export async function getPlayerPhoto(ctx: TenantContext, idOrCode: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const player = await requirePlayer(tx, ctx, idOrCode);
    if (!player.photoData) throw Errors.notFound('Photo not found.');
    const raw = player.photoData;
    const match = /^data:([^;]+);base64,(.+)$/s.exec(raw);
    const mimeType = match?.[1] ?? 'image/jpeg';
    const buffer = Buffer.from(match?.[2] ?? raw, 'base64');
    const etag = `"${createHash('sha1').update(raw).digest('hex')}"`;
    return { buffer, mimeType, etag, updatedAt: player.updatedAt };
  });
}

export async function submitAssessment(ctx: TenantContext, input: SubmitAssessment) {
  return withTenantTransaction(ctx.tenantId, (tx) => submitAssessmentInTx(tx, ctx, input));
}

export async function submitAssessmentInTx(
  tx: DbTx,
  ctx: TenantContext,
  input: SubmitAssessment,
  expectedKind?: 'assessment' | 'evaluation',
) {
    const player = await requirePlayer(tx, ctx, input.playerId);
    const [version] = await tx
      .select()
      .from(templateVersions)
      .where(and(eq(templateVersions.id, input.templateVersionId), eq(templateVersions.tenantId, ctx.tenantId)))
      .limit(1);
    if (!version) throw Errors.notFound('Template version not found.');
    const [template] = await tx
      .select()
      .from(templates)
      .where(and(eq(templates.id, version.templateId), eq(templates.tenantId, ctx.tenantId)))
      .limit(1);
    if (!template) throw Errors.notFound('Template not found.');
    if (expectedKind && template.kind !== expectedKind) {
      throw Errors.validation('Template kind does not match this operation.', {
        templateVersionId: `Expected a ${expectedKind} template.`,
      });
    }
    const definition = version.definition;
    const assessmentId = input.id ?? newId();
    if (input.id) {
      const [existing] = await tx
        .select({ id: assessments.id, tenantId: assessments.tenantId })
        .from(assessments)
        .where(eq(assessments.id, input.id))
        .limit(1);
      if (existing) {
        if (existing.tenantId !== ctx.tenantId) throw Errors.notFound('Assessment not found.');
        throw Errors.conflict('Assessment already exists.');
      }
    }

    const optionRows = await tx.select().from(optionItems).where(eq(optionItems.tenantId, ctx.tenantId));
    let total = 0;
    let scoredAny = false;
    const valueRows: Array<typeof assessmentValues.$inferInsert> = [];
    for (const ref of definition.parameters) {
      // Template versions saved before duplicates were rejected can list a parameter twice.
      if (valueRows.some((row) => row.parameterId === ref.parameterId)) continue;
      const captured = input.values.find((item) => item.parameterId === ref.parameterId);
      if (!captured) {
        if (ref.required) throw Errors.validation('Missing parameter value.', { [ref.parameterId]: 'Required.' });
        continue;
      }
      const versionId = captured.parameterVersionId ?? ref.parameterVersionId;
      if (versionId !== ref.parameterVersionId) {
        throw Errors.validation('Value must use the template version parameter.', {
          parameterVersionId: 'Does not match the captured template version.',
        });
      }
      const [parameterVersion] = await tx
        .select()
        .from(parameterVersions)
        .where(and(eq(parameterVersions.id, versionId), eq(parameterVersions.tenantId, ctx.tenantId)))
        .limit(1);
      if (!parameterVersion) throw Errors.notFound('Parameter version not found.');
      const option = captured.optionItemId ? optionRows.find((item) => item.id === captured.optionItemId) : undefined;
      if (captured.optionItemId && !option) {
        throw Errors.validation('Option not found.', { optionItemId: 'Unknown option.' });
      }
      const score = scoreCapturedValue(parameterVersion, {
        numericValue: captured.numericValue ?? null,
        booleanValue: captured.booleanValue ?? null,
        optionCode: option?.code ?? null,
        optionItemId: captured.optionItemId ?? null,
      });
      if (score !== null) {
        total += score;
        scoredAny = true;
      }
      valueRows.push({
        id: newId(),
        tenantId: ctx.tenantId,
        assessmentId,
        parameterId: ref.parameterId,
        parameterVersionId: versionId,
        numericValue: captured.numericValue === null || captured.numericValue === undefined ? null : String(captured.numericValue),
        textValue: captured.textValue ?? null,
        booleanValue: captured.booleanValue ?? null,
        optionItemId: captured.optionItemId ?? null,
        score: score === null ? null : storedScore(score),
      });
    }

    await tx.insert(assessments).values({
      id: assessmentId,
      tenantId: ctx.tenantId,
      playerId: player.id,
      squadId: player.squadId,
      templateId: template.id,
      templateVersionId: version.id,
      kind: template.kind,
      notes: input.notes ?? null,
      recordedBy: ctx.userId,
      recordedAt: input.recordedAt ? new Date(input.recordedAt) : new Date(),
      totalScore: scoredAny ? storedScore(total) : null,
    });
    if (valueRows.length) await tx.insert(assessmentValues).values(valueRows);
    return getAssessmentInTx(tx, ctx, assessmentId);
}

async function getAssessmentInTx(tx: DbTx, ctx: TenantContext, id: string) {
  const [row] = await tx
    .select()
    .from(assessments)
    .where(and(eq(assessments.id, id), eq(assessments.tenantId, ctx.tenantId)))
    .limit(1);
  if (!row) throw Errors.notFound('Assessment not found.');
  const values = await tx
    .select()
    .from(assessmentValues)
    .where(and(eq(assessmentValues.assessmentId, id), eq(assessmentValues.tenantId, ctx.tenantId)));
  return {
    ...row,
    recordedAt: row.recordedAt.toISOString(),
    totalScore: row.totalScore === null ? null : Number(row.totalScore),
    values: values.map((value) => ({
      ...value,
      numericValue: value.numericValue === null ? null : Number(value.numericValue),
      score: value.score === null ? null : Number(value.score),
    })),
  };
}

export async function getAssessment(ctx: TenantContext, id: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const assessment = await getAssessmentInTx(tx, ctx, id);
    await requirePlayer(tx, ctx, assessment.playerId);
    return assessment;
  });
}

export async function listMatchEvents(ctx: TenantContext, fixtureId: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await requireFixture(tx, ctx, fixtureId);
    const rows = await tx
      .select()
      .from(matchPerformanceEvents)
      .where(and(eq(matchPerformanceEvents.fixtureId, fixtureId), eq(matchPerformanceEvents.tenantId, ctx.tenantId)))
      .orderBy(matchPerformanceEvents.recordedAt);
    return {
      items: rows.map((row) => ({ ...row, recordedAt: row.recordedAt.toISOString() })),
      score: netMatchScore(rows),
    };
  });
}

export async function submitMatchEvent(ctx: TenantContext, fixtureId: string, input: SubmitMatchEvent) {
  return withTenantTransaction(ctx.tenantId, (tx) => submitMatchEventInTx(tx, ctx, fixtureId, input));
}

export async function submitMatchEventInTx(
  tx: DbTx,
  ctx: TenantContext,
  fixtureId: string,
  input: SubmitMatchEvent,
) {
    const fixture = await requireFixture(tx, ctx, fixtureId);
    await requireRecorder(tx, ctx, fixtureId);
    const player = await requirePlayer(tx, ctx, input.playerId);
    if (fixture.squadId && player.squadId && player.squadId !== fixture.squadId) {
      throw Errors.validation('Player is not in this squad.', { playerId: 'Not in this squad.' });
    }
    const eventId = input.id ?? newId();
    if (input.id) {
      const [existing] = await tx.select().from(matchPerformanceEvents).where(eq(matchPerformanceEvents.id, input.id)).limit(1);
      if (existing) {
        if (existing.tenantId !== ctx.tenantId) throw Errors.notFound('Event not found.');
        throw Errors.conflict('Event already exists.');
      }
    }
    let parameterId: string | null = null;
    let version = null;
    if (input.parameterVersionId) {
      const [parameterVersion] = await tx
        .select()
        .from(parameterVersions)
        .where(and(eq(parameterVersions.id, input.parameterVersionId), eq(parameterVersions.tenantId, ctx.tenantId)))
        .limit(1);
      if (!parameterVersion) throw Errors.notFound('Parameter version not found.');
      version = parameterVersion;
      parameterId = parameterVersion.parameterId;
    } else if (input.eventCode) {
      const [parameter] = await tx
        .select()
        .from(parameters)
        .where(and(eq(parameters.code, input.eventCode), eq(parameters.tenantId, ctx.tenantId)))
        .limit(1);
      if (parameter?.currentVersionId) {
        const [parameterVersion] = await tx
          .select()
          .from(parameterVersions)
          .where(eq(parameterVersions.id, parameter.currentVersionId))
          .limit(1);
        version = parameterVersion ?? null;
        parameterId = parameter.id;
      }
    }
    const score = scoreMatchEvent(version, input.numericValue ?? 1);
    const [row] = await tx
      .insert(matchPerformanceEvents)
      .values({
        id: eventId,
        tenantId: ctx.tenantId,
        fixtureId,
        playerId: player.id,
        parameterId,
        parameterVersionId: version?.id ?? input.parameterVersionId ?? null,
        eventCode: input.eventCode ?? null,
        period: input.period ?? fixture.period,
        numericValue: input.numericValue === null || input.numericValue === undefined ? null : String(input.numericValue),
        score: storedScore(score),
        eventKind: 'event',
        recordedBy: ctx.userId,
        recordedAt: input.recordedAt ? new Date(input.recordedAt) : new Date(),
      })
      .returning();
    return row;
}

export async function reverseMatchEvent(ctx: TenantContext, eventId: string, input: { id?: string; recordedAt?: string }) {
  return withTenantTransaction(ctx.tenantId, (tx) => reverseMatchEventInTx(tx, ctx, eventId, input));
}

export async function reverseMatchEventInTx(
  tx: DbTx,
  ctx: TenantContext,
  eventId: string,
  input: { id?: string; recordedAt?: string },
) {
    const [original] = await tx
      .select()
      .from(matchPerformanceEvents)
      .where(and(eq(matchPerformanceEvents.id, eventId), eq(matchPerformanceEvents.tenantId, ctx.tenantId)))
      .limit(1)
      // A second undo waits here, then finds the first one below.
      .for('update');
    if (!original) throw Errors.notFound('Event not found.');
    await requireFixture(tx, ctx, original.fixtureId);
    await requireRecorder(tx, ctx, original.fixtureId);
    const canEdit = hasPermission(ctx.permissions, 'performance.edit');
    const canUndoOwn =
      hasPermission(ctx.permissions, 'performance.create') && original.recordedBy === ctx.userId;
    if (!canEdit && !canUndoOwn) {
      throw Errors.forbidden('You can reverse only events you recorded, unless you have performance.edit.');
    }
    if (original.eventKind === 'reversal') throw Errors.invalidState('A reversal cannot be reversed.');
    const [already] = await tx
      .select({ id: matchPerformanceEvents.id })
      .from(matchPerformanceEvents)
      .where(
        and(
          eq(matchPerformanceEvents.tenantId, ctx.tenantId),
          eq(matchPerformanceEvents.reversesEventId, original.id),
          eq(matchPerformanceEvents.eventKind, 'reversal'),
        ),
      )
      .limit(1);
    if (already) throw Errors.conflict('Event already reversed.');
    if (input.id) {
      const [existing] = await tx
        .select({ id: matchPerformanceEvents.id })
        .from(matchPerformanceEvents)
        .where(eq(matchPerformanceEvents.id, input.id))
        .limit(1);
      if (existing) throw Errors.conflict('Event already exists.');
    }
    const reversalId = input.id ?? newId();
    const [row] = await tx
      .insert(matchPerformanceEvents)
      .values({
        id: reversalId,
        tenantId: ctx.tenantId,
        fixtureId: original.fixtureId,
        playerId: original.playerId,
        parameterId: original.parameterId,
        parameterVersionId: original.parameterVersionId,
        eventCode: original.eventCode,
        period: original.period,
        numericValue: original.numericValue,
        score: original.score === null ? null : String(-Number(original.score)),
        eventKind: 'reversal',
        reversesEventId: original.id,
        recordedBy: ctx.userId,
        recordedAt: input.recordedAt ? new Date(input.recordedAt) : new Date(),
      })
      .returning();
    return row;
}

export async function upsertAvailability(
  ctx: TenantContext,
  playerId: string,
  input: { id?: string; status: string; effectiveOn: string; notes?: string | null; expectedUpdatedAt?: string | null },
) {
  return withTenantTransaction(ctx.tenantId, (tx) => upsertAvailabilityInTx(tx, ctx, playerId, input));
}

function availabilityConflict(row: typeof playerAvailability.$inferSelect) {
  return Errors.conflict('Availability was updated by another coach.', {
    id: row.id,
    playerId: row.playerId,
    status: row.status,
    effectiveOn: row.effectiveOn,
    notes: row.notes,
    recordedAt: row.recordedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

export async function upsertAvailabilityInTx(
  tx: DbTx,
  ctx: TenantContext,
  playerId: string,
  input: {
    id?: string;
    status: string;
    effectiveOn: string;
    notes?: string | null;
    expectedUpdatedAt?: string | null;
    allowInactiveStatus?: boolean;
    /** Set for an edit queued on a phone. Without `expectedUpdatedAt`, the coach saw no availability. */
    recordedAt?: string;
  },
) {
    const player = await requirePlayer(tx, ctx, playerId);
    await assertStatusOption(tx, ctx.tenantId, 'availability_status', input.status, Boolean(input.allowInactiveStatus));
    await lockTenantSync(tx, ctx.tenantId);
    const [byId] = input.id
      ? await tx.select().from(playerAvailability).where(eq(playerAvailability.id, input.id)).limit(1)
      : [];
    if (byId && (byId.tenantId !== ctx.tenantId || byId.playerId !== player.id)) {
      throw Errors.notFound('Availability not found.');
    }
    const history = await tx
      .select()
      .from(playerAvailability)
      .where(and(eq(playerAvailability.playerId, player.id), eq(playerAvailability.tenantId, ctx.tenantId)))
      .orderBy(desc(playerAvailability.effectiveOn), desc(playerAvailability.recordedAt));
    const latest = history[0];
    let target = byId;
    let recordedAt = new Date();
    if (input.recordedAt) {
      const edit = queuedEdit(ctx.userId, input.expectedUpdatedAt, input.recordedAt);
      recordedAt = edit.recordedAt;
      const unchanged =
        latest?.status === input.status &&
        latest.effectiveOn === input.effectiveOn &&
        latest.notes === (input.notes ?? null);
      if (unchanged) return latest;
      // The phone edits the latest entry it saw. An entry from someone else that ranks at or above it is news.
      const unseen = [...(byId ? [byId] : []), ...history].find(
        (row) => (!edit.seenAt || !byId || row.effectiveOn >= byId.effectiveOn) && hasUnseenEdit(row, edit),
      );
      if (unseen) throw availabilityConflict(unseen);
      target ??= history.find((row) => row.effectiveOn === input.effectiveOn);
      if (target && isSuperseded(target, edit)) return target;
    } else if (input.expectedUpdatedAt) {
      const seen = input.id ? byId : latest;
      if (seen && seen.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString()) {
        throw availabilityConflict(seen);
      }
    }
    const values = { status: input.status, effectiveOn: input.effectiveOn, notes: input.notes ?? null };
    if (target) {
      const [row] = await tx
        .update(playerAvailability)
        .set({ ...values, ...editedBy(ctx.userId, target, recordedAt), updatedAt: new Date() })
        .where(and(eq(playerAvailability.id, target.id), eq(playerAvailability.tenantId, ctx.tenantId)))
        .returning();
      return row;
    }
    const [row] = await tx
      .insert(playerAvailability)
      .values({
        id: input.id ?? newId(),
        tenantId: ctx.tenantId,
        playerId: player.id,
        ...values,
        recordedBy: ctx.userId,
        recordedAt,
      })
      .returning();
    return row;
}

export async function addInjuryUpdate(
  ctx: TenantContext,
  injuryId: string,
  input: { id?: string; status?: string; notes?: string | null; recordedAt?: string },
) {
  if (!canEditMedical(ctx)) throw Errors.forbidden('Missing permission medical.edit.');
  return withTenantTransaction(ctx.tenantId, (tx) => addInjuryUpdateInTx(tx, ctx, injuryId, input));
}

export async function addInjuryUpdateInTx(
  tx: DbTx,
  ctx: TenantContext,
  injuryId: string,
  input: { id?: string; status?: string; notes?: string | null; recordedAt?: string },
) {
  if (!canEditMedical(ctx)) throw Errors.forbidden('Missing permission medical.edit.');
    await lockTenantSync(tx, ctx.tenantId);
    const [injury] = await tx
      .select()
      .from(injuries)
      .where(and(eq(injuries.id, injuryId), eq(injuries.tenantId, ctx.tenantId)))
      .limit(1);
    if (!injury) throw Errors.notFound('Injury not found.');
    await requirePlayer(tx, ctx, injury.playerId);
    if (input.id) {
      const [existing] = await tx
        .select({ id: injuryUpdates.id })
        .from(injuryUpdates)
        .where(eq(injuryUpdates.id, input.id))
        .limit(1);
      if (existing) throw Errors.conflict('Injury update already exists.');
    }
    if (input.status) {
      await assertStatusOption(tx, ctx.tenantId, 'injury_status', input.status, false);
      await tx
        .update(injuries)
        .set({ status: input.status, ...editedBy(ctx.userId, injury, new Date()), updatedAt: new Date() })
        .where(and(eq(injuries.id, injuryId), eq(injuries.tenantId, ctx.tenantId)));
    }
    const [row] = await tx
      .insert(injuryUpdates)
      .values({
        id: input.id ?? newId(),
        tenantId: ctx.tenantId,
        injuryId,
        playerId: injury.playerId,
        status: input.status ?? injury.status,
        notes: input.notes ?? null,
        recordedBy: ctx.userId,
        recordedAt: input.recordedAt ? new Date(input.recordedAt) : new Date(),
      })
      .returning();
    return row;
}
