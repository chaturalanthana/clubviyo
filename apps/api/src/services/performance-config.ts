import type {
  CreateMeasurementUnit,
  CreateOptionSet,
  CreateParameter,
  CreatePerformanceTarget,
  CreateTemplate,
  ParameterOption,
  ScoringConfig,
  UpdateParameter,
  UpdateTemplate,
} from '@cluberp/shared';
import { ATTENDANCE_STATUS_SET, defaultCountsTowardAttendance } from '@cluberp/shared';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { TenantContext } from '../context/tenant.js';
import {
  measurementUnits,
  optionItems,
  optionSets,
  parameterVersions,
  parameters,
  performanceTargets,
  templateVersions,
  templates,
  type TemplateDefinition,
  type TemplateParameterRef,
} from '../db/schema/performance.js';
import { matchRecorders } from '../db/schema/performance.js';
import { fixtures, matchSquad, players, squads } from '../db/schema/rugby.js';
import { memberships } from '../db/schema/rbac.js';
import { users } from '../db/schema/users.js';
import { withTenantTransaction } from '../db/tenant-tx.js';
import type { DbTx } from '../db/types.js';
import { Errors } from '../errors/app-error.js';
import { isForeignKeyViolation, isUniqueViolation } from '../errors/client-error.js';
import { newId } from '../lib/ids.js';
import { writeAudit } from './audit.js';
import { assertSquadAccess } from './access.js';
import { clubSport, inClubSport, resolveClubSportId } from './club-sport.js';

function slugCode(name: string, fallback: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return slug || fallback;
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function rethrowDuplicateCode(error: unknown, message: string): never {
  if (isUniqueViolation(error)) {
    throw Errors.conflict(message, { code: 'This code is already used.' });
  }
  throw error;
}

/** Always one item: the sport chosen in club settings. */
export async function listSports(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const row = await clubSport(tx, ctx.tenantId);
    return { items: [{ ...row, createdAt: iso(row.createdAt), updatedAt: iso(row.updatedAt) }] };
  });
}

export async function listMeasurementUnits(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const rows = await tx
      .select()
      .from(measurementUnits)
      .where(eq(measurementUnits.tenantId, ctx.tenantId))
      .orderBy(asc(measurementUnits.name));
    return { items: rows };
  });
}

async function requireClubUnit(tx: DbTx, tenantId: string, id: string) {
  const [unit] = await tx
    .select({ isDefault: measurementUnits.isDefault })
    .from(measurementUnits)
    .where(and(eq(measurementUnits.id, id), eq(measurementUnits.tenantId, tenantId)))
    .limit(1);
  if (!unit) throw Errors.notFound('Unit not found.');
  if (unit.isDefault) throw Errors.forbidden('Default units cannot be changed. Add a new unit instead.');
}

export async function saveMeasurementUnit(ctx: TenantContext, input: CreateMeasurementUnit, id?: string) {
  try {
    return await withTenantTransaction(ctx.tenantId, async (tx) => {
    const code = input.code ?? slugCode(input.name, `unit_${Date.now()}`);
    if (id) {
      await requireClubUnit(tx, ctx.tenantId, id);
      const [row] = await tx
        .update(measurementUnits)
        .set({
          ...(input.name ? { name: input.name } : {}),
          ...(input.code ? { code: input.code } : {}),
          ...(input.symbol ? { symbol: input.symbol } : {}),
          ...(input.status ? { status: input.status } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(measurementUnits.id, id), eq(measurementUnits.tenantId, ctx.tenantId)))
        .returning();
      if (!row) throw Errors.notFound('Unit not found.');
      return row;
    }
    const [row] = await tx
      .insert(measurementUnits)
      .values({
        id: newId(),
        tenantId: ctx.tenantId,
        code,
        name: input.name,
        symbol: input.symbol,
        status: input.status ?? 'active',
      })
      .returning();
    return row;
    });
  } catch (error) {
    rethrowDuplicateCode(error, 'A measurement unit with this code already exists.');
  }
}

/** Returns the unit, now inactive, when any parameter version uses it, and null when it was deleted. */
export async function deleteMeasurementUnit(ctx: TenantContext, id: string) {
  const ownUnit = and(eq(measurementUnits.id, id), eq(measurementUnits.tenantId, ctx.tenantId));
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await requireClubUnit(tx, ctx.tenantId, id);
    try {
      // The nested transaction is a savepoint. Without it a refused delete aborts the whole transaction.
      await tx.transaction((nested) => nested.delete(measurementUnits).where(ownUnit));
      return null;
    } catch (error) {
      if (!isForeignKeyViolation(error)) throw error;
    }
    const [kept] = await tx
      .update(measurementUnits)
      .set({ status: 'inactive', updatedAt: new Date() })
      .where(ownUnit)
      .returning();
    if (!kept) throw Errors.notFound('Unit not found.');
    return kept;
  });
}

async function loadOptionSet(tx: DbTx, tenantId: string, id: string) {
  const [set] = await tx
    .select()
    .from(optionSets)
    .where(and(eq(optionSets.id, id), eq(optionSets.tenantId, tenantId)))
    .limit(1);
  if (!set) throw Errors.notFound('Option set not found.');
  const items = await tx
    .select()
    .from(optionItems)
    .where(and(eq(optionItems.optionSetId, id), eq(optionItems.tenantId, tenantId)))
    .orderBy(asc(optionItems.sortOrder), asc(optionItems.label));
  return { ...set, items };
}

export async function listOptionSets(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const sets = await tx.select().from(optionSets).where(eq(optionSets.tenantId, ctx.tenantId)).orderBy(asc(optionSets.name));
    const items = await tx.select().from(optionItems).where(eq(optionItems.tenantId, ctx.tenantId));
    return {
      items: sets.map((set) => ({
        ...set,
        items: items
          .filter((item) => item.optionSetId === set.id)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((item) => ({
            id: item.id,
            code: item.code,
            label: item.label,
            sortOrder: item.sortOrder,
            status: item.status,
            countsTowardAttendance: item.countsTowardAttendance,
          })),
      })),
    };
  });
}

export async function getOptionSet(ctx: TenantContext, id: string) {
  return withTenantTransaction(ctx.tenantId, (tx) => loadOptionSet(tx, ctx.tenantId, id));
}

function assertCountsAllowed(setCode: string, countsTowardAttendance: boolean | undefined) {
  if (!countsTowardAttendance || setCode === ATTENDANCE_STATUS_SET) return;
  throw Errors.validation('Only attendance statuses can count toward attendance.', {
    countsTowardAttendance: 'Only available for attendance statuses.',
  });
}

function countsForNewItem(setCode: string, item: { code: string; countsTowardAttendance?: boolean }) {
  return item.countsTowardAttendance ?? (setCode === ATTENDANCE_STATUS_SET && defaultCountsTowardAttendance(item.code));
}

async function replaceOptionItems(
  tx: DbTx,
  tenantId: string,
  optionSetId: string,
  setCode: string,
  items: NonNullable<CreateOptionSet['items']>,
) {
  const existing = await tx
    .select()
    .from(optionItems)
    .where(and(eq(optionItems.optionSetId, optionSetId), eq(optionItems.tenantId, tenantId)));
  const keep = new Set(items.map((item) => item.id).filter(Boolean) as string[]);
  for (const row of existing) {
    if (!keep.has(row.id) && !items.some((item) => item.code === row.code)) {
      await tx
        .update(optionItems)
        .set({ status: 'inactive', updatedAt: new Date() })
        .where(eq(optionItems.id, row.id));
    }
  }
  let order = 0;
  for (const item of items) {
    assertCountsAllowed(setCode, item.countsTowardAttendance);
    const current = existing.find((row) => row.id === item.id || row.code === item.code);
    if (current) {
      await tx
        .update(optionItems)
        .set({
          code: item.code,
          label: item.label,
          sortOrder: item.sortOrder ?? order,
          status: item.status ?? 'active',
          countsTowardAttendance: item.countsTowardAttendance ?? current.countsTowardAttendance,
          updatedAt: new Date(),
        })
        .where(eq(optionItems.id, current.id));
    } else {
      await tx.insert(optionItems).values({
        id: newId(),
        tenantId,
        optionSetId,
        code: item.code,
        label: item.label,
        sortOrder: item.sortOrder ?? order,
        status: item.status ?? 'active',
        countsTowardAttendance: countsForNewItem(setCode, item),
      });
    }
    order += 1;
  }
}

export async function saveOptionSet(ctx: TenantContext, input: CreateOptionSet, id?: string) {
  try {
    return await withTenantTransaction(ctx.tenantId, async (tx) => {
    const code = input.code ?? slugCode(input.name, `options_${Date.now()}`);
    if (id) {
      const [row] = await tx
        .update(optionSets)
        .set({
          ...(input.name ? { name: input.name } : {}),
          ...(input.code ? { code: input.code } : {}),
          ...(input.status ? { status: input.status } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(optionSets.id, id), eq(optionSets.tenantId, ctx.tenantId)))
        .returning();
      if (!row) throw Errors.notFound('Option set not found.');
      if (input.items) await replaceOptionItems(tx, ctx.tenantId, id, row.code, input.items);
      return loadOptionSet(tx, ctx.tenantId, id);
    }
    const setId = newId();
    await tx.insert(optionSets).values({
      id: setId,
      tenantId: ctx.tenantId,
      code,
      name: input.name,
      status: input.status ?? 'active',
    });
    if (input.items) await replaceOptionItems(tx, ctx.tenantId, setId, code, input.items);
    return loadOptionSet(tx, ctx.tenantId, setId);
    });
  } catch (error) {
    rethrowDuplicateCode(error, 'An option set or item with this code already exists.');
  }
}

export async function deleteOptionSet(ctx: TenantContext, id: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .update(optionSets)
      .set({ status: 'inactive', updatedAt: new Date() })
      .where(and(eq(optionSets.id, id), eq(optionSets.tenantId, ctx.tenantId)))
      .returning();
    if (!row) throw Errors.notFound('Option set not found.');
    return row;
  });
}

export async function saveOptionItem(
  ctx: TenantContext,
  optionSetId: string,
  input: { code: string; label: string; sortOrder?: number; status?: string; countsTowardAttendance?: boolean },
  id?: string,
) {
  try {
    return await withTenantTransaction(ctx.tenantId, async (tx) => {
    const set = await loadOptionSet(tx, ctx.tenantId, optionSetId);
    assertCountsAllowed(set.code, input.countsTowardAttendance);
    if (id) {
      const [row] = await tx
        .update(optionItems)
        .set({
          ...(input.code ? { code: input.code } : {}),
          ...(input.label ? { label: input.label } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          ...(input.status ? { status: input.status } : {}),
          ...(input.countsTowardAttendance !== undefined ? { countsTowardAttendance: input.countsTowardAttendance } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(optionItems.id, id), eq(optionItems.tenantId, ctx.tenantId), eq(optionItems.optionSetId, optionSetId)))
        .returning();
      if (!row) throw Errors.notFound('Option item not found.');
      await tx
        .update(optionSets)
        .set({ updatedAt: new Date() })
        .where(and(eq(optionSets.id, optionSetId), eq(optionSets.tenantId, ctx.tenantId)));
      return row;
    }
    const [row] = await tx
      .insert(optionItems)
      .values({
        id: newId(),
        tenantId: ctx.tenantId,
        optionSetId,
        code: input.code,
        label: input.label,
        sortOrder: input.sortOrder ?? 0,
        status: input.status ?? 'active',
        countsTowardAttendance: countsForNewItem(set.code, input),
      })
      .returning();
    await tx
      .update(optionSets)
      .set({ updatedAt: new Date() })
      .where(and(eq(optionSets.id, optionSetId), eq(optionSets.tenantId, ctx.tenantId)));
    return row;
    });
  } catch (error) {
    rethrowDuplicateCode(error, 'An option item with this code already exists in this set.');
  }
}

/** Each version gets its own set, so later edits do not change what earlier results say. */
async function insertParameterOptions(tx: DbTx, tenantId: string, parameterId: string, versionId: string, options: ParameterOption[]) {
  const [parameter] = await tx
    .select({ name: parameters.name })
    .from(parameters)
    .where(and(eq(parameters.id, parameterId), eq(parameters.tenantId, tenantId)))
    .limit(1);
  const optionSetId = newId();
  await tx.insert(optionSets).values({ id: optionSetId, tenantId, code: `parameter_${versionId}`, name: parameter!.name });
  const used = new Set(options.flatMap((option) => (option.code ? [option.code.toLowerCase()] : [])));
  const items = options.map((option, index) => {
    let code = option.code;
    if (!code) {
      const base = slugCode(option.label, `option_${index + 1}`).slice(0, 70);
      code = base;
      for (let n = 2; used.has(code); n += 1) code = `${base}_${n}`;
      used.add(code);
    }
    return { id: newId(), tenantId, optionSetId, code, label: option.label, sortOrder: index };
  });
  await tx.insert(optionItems).values(items);
  const optionScores = Object.fromEntries(
    items.flatMap((item, index) => {
      const score = options[index]!.score;
      return score === undefined ? [] : [[item.code, score]];
    }),
  );
  return { optionSetId, optionScores };
}

async function insertParameterVersion(
  tx: DbTx,
  tenantId: string,
  parameterId: string,
  version: number,
  definition: CreateParameter['definition'],
) {
  if (definition.unitId) {
    const [unit] = await tx
      .select({ id: measurementUnits.id })
      .from(measurementUnits)
      .where(and(eq(measurementUnits.id, definition.unitId), eq(measurementUnits.tenantId, tenantId)))
      .limit(1);
    if (!unit) throw Errors.validation('Unit not found.', { unitId: 'Unknown unit.' });
  }
  if (definition.optionSetId) {
    const [set] = await tx
      .select({ id: optionSets.id })
      .from(optionSets)
      .where(and(eq(optionSets.id, definition.optionSetId), eq(optionSets.tenantId, tenantId)))
      .limit(1);
    if (!set) throw Errors.validation('Option set not found.', { optionSetId: 'Unknown option set.' });
  }
  const isChoice = definition.valueType === 'option' || definition.valueType === 'rating';
  if (isChoice && !definition.options && !definition.optionSetId) {
    throw Errors.validation('Add at least one option.', { options: 'Add at least one option.' });
  }
  if (!isChoice && definition.options) {
    throw Errors.validation('Only option and rating parameters can have options.', { options: 'Not available for this value type.' });
  }
  const versionId = newId();
  const own = definition.options ? await insertParameterOptions(tx, tenantId, parameterId, versionId, definition.options) : null;
  const scoringConfig = definition.scoringConfig ?? {};
  await tx.insert(parameterVersions).values({
    id: versionId,
    tenantId,
    parameterId,
    version,
    valueType: definition.valueType,
    unitId: definition.unitId ?? null,
    optionSetId: own?.optionSetId ?? definition.optionSetId ?? null,
    minValue: definition.minValue === null || definition.minValue === undefined ? null : String(definition.minValue),
    maxValue: definition.maxValue === null || definition.maxValue === undefined ? null : String(definition.maxValue),
    scoringMethod: definition.scoringMethod ?? 'none',
    scoringConfig: own && definition.scoringMethod === 'option_map' ? { ...scoringConfig, optionScores: own.optionScores } : scoringConfig,
  });
  await tx
    .update(parameters)
    .set({ currentVersionId: versionId, updatedAt: new Date() })
    .where(and(eq(parameters.id, parameterId), eq(parameters.tenantId, tenantId)));
  return versionId;
}

async function loadParameter(tx: DbTx, tenantId: string, id: string) {
  const [row] = await tx
    .select()
    .from(parameters)
    .where(and(eq(parameters.id, id), eq(parameters.tenantId, tenantId)))
    .limit(1);
  if (!row) throw Errors.notFound('Parameter not found.');
  const versions = await tx
    .select()
    .from(parameterVersions)
    .where(and(eq(parameterVersions.parameterId, id), eq(parameterVersions.tenantId, tenantId)))
    .orderBy(desc(parameterVersions.version));
  const current = versions.find((item) => item.id === row.currentVersionId) ?? versions[0] ?? null;
  const set = current?.optionSetId ? await loadOptionSet(tx, tenantId, current.optionSetId) : null;
  const scores = (current?.scoringConfig as ScoringConfig | undefined)?.optionScores;
  const options = (set?.items ?? [])
    .filter((item) => item.status === 'active')
    .map((item) => ({ id: item.id, code: item.code, label: item.label, score: scores?.[item.code] ?? null }));
  return {
    ...row,
    versionId: current?.id ?? null,
    version: current?.version ?? null,
    valueType: current?.valueType ?? null,
    unitId: current?.unitId ?? null,
    optionSetId: current?.optionSetId ?? null,
    currentVersion: current ? { ...current, options } : null,
    versions,
  };
}

export async function listParameters(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const sport = await clubSport(tx, ctx.tenantId);
    const rows = await tx
      .select()
      .from(parameters)
      .where(and(eq(parameters.tenantId, ctx.tenantId), inClubSport(parameters.sportId, sport.id)))
      .orderBy(asc(parameters.name));
    const versions = await tx.select().from(parameterVersions).where(eq(parameterVersions.tenantId, ctx.tenantId));
    return {
      items: rows.map((row) => {
        const current = versions.find((item) => item.id === row.currentVersionId);
        return {
          id: row.id,
          code: row.code,
          name: row.name,
          sportId: row.sportId,
          status: row.status,
          versionId: current?.id ?? null,
          version: current?.version ?? null,
          valueType: current?.valueType ?? null,
          unitId: current?.unitId ?? null,
          optionSetId: current?.optionSetId ?? null,
          updatedAt: iso(row.updatedAt),
        };
      }),
    };
  });
}

export async function getParameter(ctx: TenantContext, id: string) {
  return withTenantTransaction(ctx.tenantId, (tx) => loadParameter(tx, ctx.tenantId, id));
}

export async function createParameter(ctx: TenantContext, input: CreateParameter) {
  try {
    return await withTenantTransaction(ctx.tenantId, async (tx) => {
    const sportId = await resolveClubSportId(tx, ctx.tenantId, input.sportId);
    const id = newId();
    await tx.insert(parameters).values({
      id,
      tenantId: ctx.tenantId,
      code: input.code ?? slugCode(input.name, `param_${Date.now()}`),
      name: input.name,
      sportId,
      status: input.status ?? 'active',
    });
    await insertParameterVersion(tx, ctx.tenantId, id, 1, input.definition);
    await writeAudit(tx, ctx, { action: 'create', entityType: 'parameters', entityId: id, entityLabel: input.name });
    return loadParameter(tx, ctx.tenantId, id);
    });
  } catch (error) {
    rethrowDuplicateCode(error, 'A parameter with this code already exists.');
  }
}

export async function updateParameter(ctx: TenantContext, id: string, input: UpdateParameter) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const current = await loadParameter(tx, ctx.tenantId, id);
    const sportId = input.sportId === undefined ? current.sportId : await resolveClubSportId(tx, ctx.tenantId, input.sportId);
    await tx
      .update(parameters)
      .set({
        ...(input.name ? { name: input.name } : {}),
        sportId,
        ...(input.status ? { status: input.status } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(parameters.id, id), eq(parameters.tenantId, ctx.tenantId)));
    if (input.definition) {
      const nextVersion = (current.version ?? 0) + 1;
      await insertParameterVersion(tx, ctx.tenantId, id, nextVersion, input.definition);
    }
    await writeAudit(tx, ctx, { action: 'update', entityType: 'parameters', entityId: id, entityLabel: input.name ?? current.name });
    return loadParameter(tx, ctx.tenantId, id);
  });
}

export async function deleteParameter(ctx: TenantContext, id: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .update(parameters)
      .set({ status: 'inactive', updatedAt: new Date() })
      .where(and(eq(parameters.id, id), eq(parameters.tenantId, ctx.tenantId)))
      .returning();
    if (!row) throw Errors.notFound('Parameter not found.');
    return row;
  });
}

async function snapshotTemplateDefinition(
  tx: DbTx,
  tenantId: string,
  definition: CreateTemplate['definition'],
): Promise<TemplateDefinition> {
  const sport = await clubSport(tx, tenantId);
  const refs: TemplateParameterRef[] = [];
  let order = 0;
  for (const item of definition.parameters) {
    const [parameter] = await tx
      .select()
      .from(parameters)
      .where(and(eq(parameters.id, item.parameterId), eq(parameters.tenantId, tenantId)))
      .limit(1);
    if (!parameter) throw Errors.validation('Parameter not found.', { parameterId: 'Unknown parameter.' });
    if (parameter.sportId && parameter.sportId !== sport.id) {
      throw Errors.validation(`${parameter.name} belongs to another sport.`, {
        parameterId: `This club is set up for ${sport.name} only.`,
      });
    }
    const versionId = item.parameterVersionId ?? parameter.currentVersionId;
    if (!versionId) throw Errors.validation('Parameter has no version.', { parameterId: parameter.id });
    const [version] = await tx
      .select()
      .from(parameterVersions)
      .where(
        and(
          eq(parameterVersions.id, versionId),
          eq(parameterVersions.parameterId, parameter.id),
          eq(parameterVersions.tenantId, tenantId),
        ),
      )
      .limit(1);
    if (!version) throw Errors.validation('Parameter version not found.', { parameterVersionId: 'Unknown version.' });
    refs.push({
      parameterId: parameter.id,
      parameterVersionId: version.id,
      required: item.required ?? true,
      sortOrder: item.sortOrder ?? order,
    });
    order += 1;
  }
  return { parameters: refs };
}

async function insertTemplateVersion(tx: DbTx, tenantId: string, templateId: string, version: number, definition: TemplateDefinition) {
  const versionId = newId();
  await tx.insert(templateVersions).values({
    id: versionId,
    tenantId,
    templateId,
    version,
    definition,
  });
  await tx
    .update(templates)
    .set({ currentVersionId: versionId, updatedAt: new Date() })
    .where(and(eq(templates.id, templateId), eq(templates.tenantId, tenantId)));
  return versionId;
}

async function loadTemplate(tx: DbTx, tenantId: string, id: string) {
  const [row] = await tx
    .select()
    .from(templates)
    .where(and(eq(templates.id, id), eq(templates.tenantId, tenantId)))
    .limit(1);
  if (!row) throw Errors.notFound('Template not found.');
  const versions = await tx
    .select()
    .from(templateVersions)
    .where(and(eq(templateVersions.templateId, id), eq(templateVersions.tenantId, tenantId)))
    .orderBy(desc(templateVersions.version));
  const current = versions.find((item) => item.id === row.currentVersionId) ?? versions[0] ?? null;
  return {
    ...row,
    versionId: current?.id ?? null,
    version: current?.version ?? null,
    currentVersion: current,
    versions,
  };
}

export async function listTemplates(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const sport = await clubSport(tx, ctx.tenantId);
    const rows = await tx
      .select()
      .from(templates)
      .where(and(eq(templates.tenantId, ctx.tenantId), inClubSport(templates.sportId, sport.id)))
      .orderBy(asc(templates.name));
    const versions = await tx.select().from(templateVersions).where(eq(templateVersions.tenantId, ctx.tenantId));
    return {
      items: rows.map((row) => {
        const current = versions.find((item) => item.id === row.currentVersionId);
        return {
          id: row.id,
          code: row.code,
          name: row.name,
          kind: row.kind,
          sportId: row.sportId,
          status: row.status,
          versionId: current?.id ?? null,
          version: current?.version ?? null,
          updatedAt: iso(row.updatedAt),
        };
      }),
    };
  });
}

export async function getTemplate(ctx: TenantContext, id: string) {
  return withTenantTransaction(ctx.tenantId, (tx) => loadTemplate(tx, ctx.tenantId, id));
}

export async function createTemplate(ctx: TenantContext, input: CreateTemplate) {
  try {
    return await withTenantTransaction(ctx.tenantId, async (tx) => {
    const sportId = await resolveClubSportId(tx, ctx.tenantId, input.sportId);
    const id = newId();
    await tx.insert(templates).values({
      id,
      tenantId: ctx.tenantId,
      code: input.code ?? slugCode(input.name, `tmpl_${Date.now()}`),
      name: input.name,
      kind: input.kind,
      sportId,
      status: input.status ?? 'active',
    });
    const definition = await snapshotTemplateDefinition(tx, ctx.tenantId, input.definition);
    await insertTemplateVersion(tx, ctx.tenantId, id, 1, definition);
    await writeAudit(tx, ctx, { action: 'create', entityType: 'templates', entityId: id, entityLabel: input.name });
    return loadTemplate(tx, ctx.tenantId, id);
    });
  } catch (error) {
    rethrowDuplicateCode(error, 'A template with this code already exists.');
  }
}

export async function updateTemplate(ctx: TenantContext, id: string, input: UpdateTemplate) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const current = await loadTemplate(tx, ctx.tenantId, id);
    const sportId = input.sportId === undefined ? current.sportId : await resolveClubSportId(tx, ctx.tenantId, input.sportId);
    await tx
      .update(templates)
      .set({
        ...(input.name ? { name: input.name } : {}),
        sportId,
        ...(input.status ? { status: input.status } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(templates.id, id), eq(templates.tenantId, ctx.tenantId)));
    if (input.definition) {
      const definition = await snapshotTemplateDefinition(tx, ctx.tenantId, input.definition);
      await insertTemplateVersion(tx, ctx.tenantId, id, (current.version ?? 0) + 1, definition);
    }
    return loadTemplate(tx, ctx.tenantId, id);
  });
}

export async function deleteTemplate(ctx: TenantContext, id: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .update(templates)
      .set({ status: 'inactive', updatedAt: new Date() })
      .where(and(eq(templates.id, id), eq(templates.tenantId, ctx.tenantId)))
      .returning();
    if (!row) throw Errors.notFound('Template not found.');
    return row;
  });
}

export async function listPerformanceTargets(ctx: TenantContext) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const sport = await clubSport(tx, ctx.tenantId);
    const rows = await tx
      .select()
      .from(performanceTargets)
      .where(and(eq(performanceTargets.tenantId, ctx.tenantId), inClubSport(performanceTargets.sportId, sport.id)));
    return { items: rows };
  });
}

export async function savePerformanceTarget(
  ctx: TenantContext,
  input: Partial<CreatePerformanceTarget> & { parameterId?: string },
  id?: string,
) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [existing] = id
      ? await tx
          .select()
          .from(performanceTargets)
          .where(and(eq(performanceTargets.id, id), eq(performanceTargets.tenantId, ctx.tenantId)))
          .limit(1)
      : [];
    if (id && !existing) throw Errors.notFound('Target not found.');
    const parameterId = input.parameterId ?? existing?.parameterId;
    if (!parameterId) throw Errors.validation('Parameter is required.', { parameterId: 'Required.' });
    const [parameter] = await tx
      .select({ id: parameters.id })
      .from(parameters)
      .where(and(eq(parameters.id, parameterId), eq(parameters.tenantId, ctx.tenantId)))
      .limit(1);
    if (!parameter) throw Errors.validation('Parameter not found.', { parameterId: 'Unknown parameter.' });
    const squadId = input.squadId === undefined ? (existing?.squadId ?? null) : input.squadId;
    if (squadId) assertSquadAccess(ctx, squadId, 'Squad not found.');
    if (input.squadId) {
      const [squad] = await tx
        .select({ id: squads.id })
        .from(squads)
        .where(and(eq(squads.id, input.squadId), eq(squads.tenantId, ctx.tenantId)))
        .limit(1);
      if (!squad) throw Errors.notFound('Squad not found.');
    }
    const sportId =
      existing && input.sportId === undefined
        ? existing.sportId
        : await resolveClubSportId(tx, ctx.tenantId, input.sportId);
    const payload = {
      parameterId,
      squadId,
      sportId,
      targetValue:
        input.targetValue === undefined
          ? (existing?.targetValue ?? null)
          : input.targetValue === null
            ? null
            : String(input.targetValue),
      minValue:
        input.minValue === undefined ? (existing?.minValue ?? null) : input.minValue === null ? null : String(input.minValue),
      maxValue:
        input.maxValue === undefined ? (existing?.maxValue ?? null) : input.maxValue === null ? null : String(input.maxValue),
      comparison: input.comparison ?? existing?.comparison ?? 'gte',
      status: input.status ?? existing?.status ?? 'active',
      updatedAt: new Date(),
    };
    if (id) {
      const [row] = await tx
        .update(performanceTargets)
        .set(payload)
        .where(and(eq(performanceTargets.id, id), eq(performanceTargets.tenantId, ctx.tenantId)))
        .returning();
      if (!row) throw Errors.notFound('Target not found.');
      return row;
    }
    const [row] = await tx
      .insert(performanceTargets)
      .values({ id: newId(), tenantId: ctx.tenantId, ...payload })
      .returning();
    return row;
  });
}

export async function deletePerformanceTarget(ctx: TenantContext, id: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const [row] = await tx
      .update(performanceTargets)
      .set({ status: 'inactive', updatedAt: new Date() })
      .where(and(eq(performanceTargets.id, id), eq(performanceTargets.tenantId, ctx.tenantId)))
      .returning();
    if (!row) throw Errors.notFound('Target not found.');
    return row;
  });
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

export async function getMatchSquad(ctx: TenantContext, fixtureId: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await requireFixture(tx, ctx, fixtureId);
    const rows = await tx
      .select()
      .from(matchSquad)
      .where(and(eq(matchSquad.fixtureId, fixtureId), eq(matchSquad.tenantId, ctx.tenantId)));
    return {
      items: rows.map((row) => ({
        id: `${row.fixtureId}:${row.playerId}`,
        fixtureId: row.fixtureId,
        playerId: row.playerId,
        jerseyNumber: row.jerseyNumber,
      })),
    };
  });
}

export async function saveMatchSquad(
  ctx: TenantContext,
  fixtureId: string,
  entries: Array<{ playerId: string; jerseyNumber?: string | null }>,
) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    const fixture = await requireFixture(tx, ctx, fixtureId);
    await tx.delete(matchSquad).where(and(eq(matchSquad.fixtureId, fixtureId), eq(matchSquad.tenantId, ctx.tenantId)));
    for (const entry of entries) {
      const [player] = await tx
        .select()
        .from(players)
        .where(and(eq(players.id, entry.playerId), eq(players.tenantId, ctx.tenantId)))
        .limit(1);
      if (!player) throw Errors.notFound('Player not found.');
      assertSquadAccess(ctx, player.squadId, 'Player not found.');
      if (fixture.squadId && player.squadId && player.squadId !== fixture.squadId) {
        throw Errors.validation('Player is not in this squad.', { playerId: 'Not in this squad.' });
      }
      await tx.insert(matchSquad).values({
        tenantId: ctx.tenantId,
        fixtureId,
        playerId: entry.playerId,
        jerseyNumber: entry.jerseyNumber ?? player.jerseyNumber,
      });
    }
    return getMatchSquadInTx(tx, ctx, fixtureId);
  });
}

async function getMatchSquadInTx(tx: DbTx, ctx: TenantContext, fixtureId: string) {
  const rows = await tx
    .select()
    .from(matchSquad)
    .where(and(eq(matchSquad.fixtureId, fixtureId), eq(matchSquad.tenantId, ctx.tenantId)));
  return {
    items: rows.map((row) => ({
      id: `${row.fixtureId}:${row.playerId}`,
      fixtureId: row.fixtureId,
      playerId: row.playerId,
      jerseyNumber: row.jerseyNumber,
    })),
  };
}

export async function getMatchRecorders(ctx: TenantContext, fixtureId: string) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await requireFixture(tx, ctx, fixtureId);
    return listMatchRecordersInTx(tx, ctx, fixtureId);
  });
}

/** Includes recorders who have since lost access to the club, so an admin can see and replace them. */
async function listMatchRecordersInTx(tx: DbTx, ctx: TenantContext, fixtureId: string) {
  const rows = await tx
    .select({ recorder: matchRecorders, displayName: users.displayName, membershipStatus: memberships.status })
    .from(matchRecorders)
    .innerJoin(users, eq(users.id, matchRecorders.userId))
    .leftJoin(memberships, and(eq(memberships.userId, matchRecorders.userId), eq(memberships.tenantId, ctx.tenantId)))
    .where(and(eq(matchRecorders.fixtureId, fixtureId), eq(matchRecorders.tenantId, ctx.tenantId)));
  return {
    items: rows.map(({ recorder, displayName, membershipStatus }) => ({
      ...recorder,
      displayName,
      hasAccess: membershipStatus === 'active',
    })),
  };
}

export async function saveMatchRecorders(ctx: TenantContext, fixtureId: string, userIds: string[]) {
  return withTenantTransaction(ctx.tenantId, async (tx) => {
    await requireFixture(tx, ctx, fixtureId);
    const previous = await tx
      .delete(matchRecorders)
      .where(and(eq(matchRecorders.fixtureId, fixtureId), eq(matchRecorders.tenantId, ctx.tenantId)))
      .returning({ userId: matchRecorders.userId });
    for (const userId of userIds) {
      const [membership] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.userId, userId), eq(memberships.status, 'active')))
        .limit(1);
      if (!membership && !previous.some((row) => row.userId === userId)) {
        throw Errors.validation('Recorder is not a club member.', { userIds: 'Unknown user.' });
      }
      await tx.insert(matchRecorders).values({
        id: newId(),
        tenantId: ctx.tenantId,
        fixtureId,
        userId,
      });
    }
    return listMatchRecordersInTx(tx, ctx, fixtureId);
  });
}
