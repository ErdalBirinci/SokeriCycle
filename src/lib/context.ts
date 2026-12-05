import type { CycleContext } from './types';

export interface ContextInfo {
  id: CycleContext;
  label: string;
  short: string;
  note: string;
  /** Ovulation timing is only projected when the cycle is expected to ovulate. */
  predictsOvulation: boolean;
  /** Replaces "period" language where bleeding is not a natural period. */
  bleedingLabel: string;
}

export const CYCLE_CONTEXTS: ContextInfo[] = [
  {
    id: 'natural',
    label: 'Natural cycle',
    short: 'Natural',
    note: 'Phase boundaries follow your bleeding starts and a luteal length estimate.',
    predictsOvulation: true,
    bleedingLabel: 'Period',
  },
  {
    id: 'hormonal-contraception',
    label: 'Hormonal contraception',
    short: 'Contraception',
    note: 'Withdrawal bleeding is not a natural period, so ovulation is not projected. Day-of-pack patterns still show how insulin needs move.',
    predictsOvulation: false,
    bleedingLabel: 'Withdrawal bleed',
  },
  {
    id: 'perimenopause',
    label: 'Perimenopause',
    short: 'Perimenopause',
    note: 'Cycle length often varies. Phase averages are still useful, but forecasts are labeled as less certain.',
    predictsOvulation: false,
    bleedingLabel: 'Bleeding',
  },
  {
    id: 'irregular',
    label: 'Irregular cycles (e.g. PCOS)',
    short: 'Irregular',
    note: 'Without reliable ovulation timing, the app leans on observed day counts rather than a fixed phase calendar.',
    predictsOvulation: false,
    bleedingLabel: 'Bleeding',
  },
];

export function contextInfo(id: CycleContext | undefined): ContextInfo {
  return CYCLE_CONTEXTS.find((context) => context.id === id) ?? CYCLE_CONTEXTS[0];
}
