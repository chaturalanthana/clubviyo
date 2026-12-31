import { and, eq } from 'drizzle-orm';
import type { DbTx } from '../db/types.js';
import {
  measurementUnits,
  optionItems,
  optionSets,
  parameterVersions,
  parameters,
  templateVersions,
  templates,
} from '../db/schema/performance.js';
import { newId } from '../lib/ids.js';
import { clubSport } from '../services/club-sport.js';

/** Development-only example configuration. Not used by provisionTenant. */
export async function seedPerformanceExamples(tx: DbTx, tenantId: string) {
  const sport = await clubSport(tx, tenantId);
  if (sport.code !== 'rugby') return;
  const [existing] = await tx.select({ id: parameters.id }).from(parameters).where(eq(parameters.tenantId, tenantId)).limit(1);
  if (existing) return;
  const rugbyId = sport.id;

  const [second] = await tx
    .select({ id: measurementUnits.id })
    .from(measurementUnits)
    .where(and(eq(measurementUnits.tenantId, tenantId), eq(measurementUnits.code, 's')))
    .limit(1);

  const { ensureDefaultStatusOptionSets } = await import('../services/provision.js');
  await ensureDefaultStatusOptionSets(tx, tenantId);

  const ratingSetId = newId();
  await tx.insert(optionSets).values({
    id: ratingSetId,
    tenantId,
    code: 'rating_5',
    name: 'Five point rating',
  });
  for (let n = 1; n <= 5; n += 1) {
    await tx.insert(optionItems).values({
      id: newId(),
      tenantId,
      optionSetId: ratingSetId,
      code: String(n),
      label: String(n),
      sortOrder: n - 1,
    });
  }

  async function addParameter(input: {
    code: string;
    name: string;
    valueType: string;
    unitId?: string;
    optionSetId?: string;
    minValue?: string;
    maxValue?: string;
    scoringMethod: string;
    scoringConfig: Record<string, unknown>;
  }) {
    const parameterId = newId();
    const versionId = newId();
    await tx.insert(parameters).values({
      id: parameterId,
      tenantId,
      code: input.code,
      name: input.name,
      sportId: rugbyId,
      currentVersionId: versionId,
    });
    await tx.insert(parameterVersions).values({
      id: versionId,
      tenantId,
      parameterId,
      version: 1,
      valueType: input.valueType,
      unitId: input.unitId ?? null,
      optionSetId: input.optionSetId ?? null,
      minValue: input.minValue ?? null,
      maxValue: input.maxValue ?? null,
      scoringMethod: input.scoringMethod,
      scoringConfig: input.scoringConfig,
    });
    return { parameterId, versionId };
  }

  const sprint = await addParameter({
    code: 'sprint_10m',
    name: '10 m sprint',
    valueType: 'number',
    unitId: second?.id,
    minValue: '1.4',
    maxValue: '3.0',
    scoringMethod: 'linear',
    scoringConfig: { min: 1.4, max: 3.0, higherIsBetter: false },
  });
  const rating = await addParameter({
    code: 'coach_rating',
    name: 'Coach rating',
    valueType: 'rating',
    optionSetId: ratingSetId,
    scoringMethod: 'option_map',
    scoringConfig: { optionScores: { '1': 20, '2': 40, '3': 60, '4': 80, '5': 100 } },
  });
  const tryEvent = await addParameter({
    code: 'try',
    name: 'Try',
    valueType: 'integer',
    scoringMethod: 'points',
    scoringConfig: { points: 5 },
  });

  async function addTemplate(code: string, name: string, kind: string, refs: Array<{ parameterId: string; versionId: string }>) {
    const templateId = newId();
    const versionId = newId();
    await tx.insert(templates).values({
      id: templateId,
      tenantId,
      code,
      name,
      kind,
      sportId: rugbyId,
      currentVersionId: versionId,
    });
    await tx.insert(templateVersions).values({
      id: versionId,
      tenantId,
      templateId,
      version: 1,
      definition: {
        parameters: refs.map((ref, index) => ({
          parameterId: ref.parameterId,
          parameterVersionId: ref.versionId,
          required: true,
          sortOrder: index,
        })),
      },
    });
  }

  await addTemplate('rapid_assess', 'Rapid assessment', 'assessment', [
    { parameterId: sprint.parameterId, versionId: sprint.versionId },
    { parameterId: rating.parameterId, versionId: rating.versionId },
  ]);
  await addTemplate('match_events', 'Match events', 'match', [{ parameterId: tryEvent.parameterId, versionId: tryEvent.versionId }]);
}
