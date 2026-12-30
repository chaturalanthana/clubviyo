import { eq } from 'drizzle-orm';
import type { DbTx } from '../db/types.js';
import {
  measurementUnits,
  optionItems,
  optionSets,
  parameterVersions,
  parameters,
  sports,
  templateVersions,
  templates,
} from '../db/schema/performance.js';
import { newId } from '../lib/ids.js';

/** Development-only example configuration. Not used by provisionTenant. */
export async function seedPerformanceExamples(tx: DbTx, tenantId: string) {
  const [existing] = await tx.select({ id: sports.id }).from(sports).where(eq(sports.tenantId, tenantId)).limit(1);
  if (existing) return;

  const rugbyId = newId();
  await tx.insert(sports).values({
    id: rugbyId,
    tenantId,
    code: 'rugby',
    name: 'Rugby',
    searchText: 'rugby',
  });

  const units = [
    { code: 'cm', name: 'Centimetre', symbol: 'cm' },
    { code: 'kg', name: 'Kilogram', symbol: 'kg' },
    { code: 's', name: 'Second', symbol: 's' },
    { code: 'pts', name: 'Points', symbol: 'pts' },
  ];
  const unitIds: Record<string, string> = {};
  for (const unit of units) {
    const id = newId();
    unitIds[unit.code] = id;
    await tx.insert(measurementUnits).values({ id, tenantId, ...unit });
  }

  const availabilitySetId = newId();
  await tx.insert(optionSets).values({
    id: availabilitySetId,
    tenantId,
    code: 'availability_status',
    name: 'Availability',
  });
  const availabilityItems = [
    { code: 'available', label: 'Available' },
    { code: 'unavailable', label: 'Unavailable' },
    { code: 'injured', label: 'Injured' },
  ];
  for (const [index, item] of availabilityItems.entries()) {
    await tx.insert(optionItems).values({
      id: newId(),
      tenantId,
      optionSetId: availabilitySetId,
      code: item.code,
      label: item.label,
      sortOrder: index,
    });
  }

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
    unitId: unitIds.s,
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
