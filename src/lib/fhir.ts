import type { DataSet, GlucoseReading, InsulinDose, Phase } from './types';
import { addDays, todayKey } from './dates';
import { computeCorrelation } from './engine';
import { describeStrength, formatP } from './stats';
import { contextInfo } from './context';
import { upliftPercent } from './forecast';

/**
 * FHIR R4 handoff bundle.
 *
 * This is a pragmatic collection bundle for a care-team review: a Patient
 * shell, CGM observations, insulin statements and one narrative report. It is
 * not a certified EHR integration and carries no identifiers beyond the name
 * the user typed into the local profile.
 */

export interface FhirOptions {
  glucoseDays?: number;
  insulinDays?: number;
}

const MGDL_LOINC = '2339-0';
const CATEGORY_SYSTEM = 'http://terminology.hl7.org/CodeSystem/observation-category';
const UCUM = 'http://unitsofmeasure.org';

function iso(timestamp: number): string {
  return new Date(timestamp).toISOString();
}

function observation(reading: GlucoseReading, index: number): Record<string, unknown> {
  return {
    resourceType: 'Observation',
    id: `glucose-${index}`,
    status: 'final',
    category: [
      {
        coding: [{ system: CATEGORY_SYSTEM, code: 'laboratory', display: 'Laboratory' }],
      },
    ],
    code: {
      coding: [{ system: 'http://loinc.org', code: MGDL_LOINC, display: 'Glucose [Mass/volume] in Blood' }],
      text: 'Continuous glucose monitor reading',
    },
    subject: { reference: 'Patient/sokericycle-patient' },
    effectiveDateTime: iso(reading.t),
    valueQuantity: { value: reading.mgdl, unit: 'mg/dL', system: UCUM, code: 'mg/dL' },
    device: { display: reading.source === 'demo' ? 'Synthetic CGM (demo)' : 'CGM' },
    note: reading.source === 'demo' ? [{ text: 'Synthetic demo record, not patient data.' }] : undefined,
  };
}

function medicationStatement(dose: InsulinDose, index: number): Record<string, unknown> {
  const label = dose.kind === 'basal' ? 'Basal insulin' : 'Bolus insulin';
  return {
    resourceType: 'MedicationStatement',
    id: `insulin-${index}`,
    status: 'recorded',
    medicationCodeableConcept: { text: label },
    subject: { reference: 'Patient/sokericycle-patient' },
    effectiveDateTime: iso(dose.t),
    dateAsserted: iso(dose.t),
    dosage: [
      {
        text: `${dose.units} U ${dose.kind}`,
        doseAndRate: [
          {
            doseQuantity: { value: dose.units, unit: 'U', system: UCUM, code: '[iU]' },
          },
        ],
      },
    ],
    note: dose.source === 'demo' ? [{ text: 'Synthetic demo record, not patient data.' }] : undefined,
  };
}

function phaseLabel(phase: Phase | null): string {
  if (!phase) return 'unknown phase';
  return `${phase} phase`;
}

export function buildFhirBundle(data: DataSet, now = new Date(), options: FhirOptions = {}): Record<string, unknown> {
  const glucoseDays = options.glucoseDays ?? 14;
  const insulinDays = options.insulinDays ?? 30;
  const today = todayKey(now);
  const glucoseStart = addDays(today, -(glucoseDays - 1));
  const insulinStart = addDays(today, -(insulinDays - 1));
  const glucoseFrom = new Date(`${glucoseStart}T00:00:00`).getTime();
  const insulinFrom = new Date(`${insulinStart}T00:00:00`).getTime();

  const readings = data.glucose.filter((reading) => reading.t >= glucoseFrom && reading.t <= now.getTime());
  const doses = data.insulin.filter((dose) => dose.t >= insulinFrom && dose.t <= now.getTime());
  const map = computeCorrelation(data, now);
  const profile = data.profile;
  const context = contextInfo(data.settings.cycleContext);
  const uplift = upliftPercent(map.window?.uplift);

  const entries: Record<string, unknown>[] = [];

  entries.push({
    fullUrl: 'urn:uuid:sokericycle-patient',
    resource: {
      resourceType: 'Patient',
      id: 'sokericycle-patient',
      active: true,
      name: profile?.name ? [{ use: 'usual', text: profile.name }] : undefined,
      note: [
        {
          text: 'Generated locally by SokeriCycle. No medical record number, contact details or account identifiers are included.',
        },
      ],
    },
  });

  readings.forEach((reading, index) => entries.push({ resource: observation(reading, index) }));
  doses.forEach((dose, index) => entries.push({ resource: medicationStatement(dose, index) }));

  let conclusion = 'No CGM history in the export window.';
  if (map.overall) {
    const overall = map.overall;
    const window = map.window;
    const stats = window?.stats;
    const evidence =
      window && stats && stats.estimatePct != null
        ? ` Measured uplift ${stats.estimatePct > 0 ? '+' : ''}${Math.round(stats.estimatePct)}% (95% CI ${Math.round(
            stats.ciLowPct ?? 0,
          )}% to ${Math.round(stats.ciHighPct ?? 0)}%, p ${formatP(stats.pValue)}, ${describeStrength(stats.strength).toLowerCase()}, ${stats.cycles} cycles).`
        : '';
    conclusion =
      `Cycle day ${map.cycles.length > 0 ? 'mapped' : 'unmapped'}; ${phaseLabel(map.days[0]?.phase ?? null)} first. ` +
      `Mean glucose ${Math.round(overall.meanGlucose)} mg/dL, TIR ${Math.round(overall.tir)}%, ` +
      `CV ${Math.round(overall.cv)}%, GMI ${overall.gmi.toFixed(1)}%. ` +
      (window
        ? `Learned resistance window cycle day ${window.startDay}–${window.endDay}, about ${uplift ?? 0}% above the follicular baseline.${evidence}`
        : 'No stable resistance window was detected in the available cycles.') +
      ` Cycle context: ${context.label.toLowerCase()}. ${context.note}`;
  }

  entries.push({
    resource: {
      resourceType: 'DiagnosticReport',
      id: 'cycle-phase-summary',
      status: 'final',
      category: [
        {
          coding: [
            {
              system: CATEGORY_SYSTEM,
              code: 'laboratory',
              display: 'Laboratory',
            },
          ],
        },
      ],
      code: { text: 'Cycle-phase insulin resistance summary' },
      subject: { reference: 'Patient/sokericycle-patient' },
      effectivePeriod: { start: glucoseStart, end: today },
      issued: now.toISOString(),
      conclusion,
      note: [
        {
          text: 'Educational correlation from patient-owned data. Not a dosing recommendation. Confirm all therapy changes with the diabetes care team.',
        },
      ],
    },
  });

  return {
    resourceType: 'Bundle',
    id: `sokericycle-${today}`,
    type: 'collection',
    timestamp: now.toISOString(),
    meta: {
      tag: [{ system: 'https://sokericycle.app/provenance', code: 'local-only-export', display: 'SokeriCycle local export' }],
    },
    entry: entries,
  };
}

export function fhirFilename(now = new Date()): string {
  return `sokericycle-fhir-${todayKey(now)}.json`;
}

export function fhirSummary(data: DataSet, now = new Date()): { readings: number; doses: number; days: number } {
  const glucoseDays = 14;
  const from = new Date(`${addDays(todayKey(now), -(glucoseDays - 1))}T00:00:00`).getTime();
  return {
    readings: data.glucose.filter((reading) => reading.t >= from).length,
    doses: data.insulin.filter((dose) => dose.t >= new Date(`${addDays(todayKey(now), -29)}T00:00:00`).getTime()).length,
    days: glucoseDays,
  };
}
