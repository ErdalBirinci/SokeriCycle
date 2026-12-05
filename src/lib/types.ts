export type GlucoseUnit = 'mg/dL' | 'mmol/L';

export type Phase = 'menstrual' | 'follicular' | 'ovulation' | 'luteal';

/** What kind of cycle the user is mapping, which changes what can be predicted. */
export type CycleContext = 'natural' | 'hormonal-contraception' | 'perimenopause' | 'irregular';

export type UiScale = 'comfortable' | 'large' | 'x-large';

export type DoseKind = 'basal' | 'bolus';

export type ReadSource = 'cgm' | 'manual' | 'demo';

export interface Profile {
  name: string;
  cycleLength: number;
  periodLength: number;
  lutealLength: number;
  basalDailyUnits: number;
  icRatio: number;
  isf: number;
  targetLow: number;
  targetHigh: number;
  diagnosisYear: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CycleEntry {
  id: string;
  startDate: string; // YYYY-MM-DD, first day of bleeding
  notes?: string;
  /** Physiological certainty: confirmed by the user vs. predicted by the engine. */
  source: 'user' | 'demo';
}

export interface GlucoseReading {
  id: string;
  t: number; // epoch milliseconds
  /** Always stored in mg/dL; the display unit is a preference only. */
  mgdl: number;
  source: ReadSource;
  tag?: string;
}

export interface InsulinDose {
  id: string;
  t: number;
  units: number;
  kind: DoseKind;
  source: 'pump' | 'pen' | 'manual' | 'demo';
  note?: string;
}

export interface Settings {
  unit: GlucoseUnit;
  /** Percent rise over the follicular baseline that counts as resistance. */
  resistanceThreshold: number;
  /** How many days ahead the forecast looks. */
  leadDays: number;
  autoLockMinutes: number;
  notificationsEnabled: boolean;
  lastNotified: string | null;
  onboarded: boolean;
  demoData: boolean;
  showAdvanced: boolean;
  cycleContext: CycleContext;
  uiScale: UiScale;
}

export interface PasskeyBinding {
  credentialId: string;
  salt: string;
  iv: string;
  ct: string;
  label: string;
  createdAt: string;
}

export interface DataSet {
  profile: Profile | null;
  cycles: CycleEntry[];
  glucose: GlucoseReading[];
  insulin: InsulinDose[];
  settings: Settings;
}

export interface CipherRecord {
  id: string;
  iv: string;
  ct: string;
}

export interface VaultMeta {
  version: 1;
  salt: string;
  iterations: number;
  verifierIv: string;
  verifierCt: string;
  createdAt: string;
}

export const emptyDataset = (): DataSet => ({
  profile: null,
  cycles: [],
  glucose: [],
  insulin: [],
  settings: {
    unit: 'mg/dL',
    resistanceThreshold: 12,
    leadDays: 7,
    autoLockMinutes: 30,
    notificationsEnabled: false,
    lastNotified: null,
    onboarded: false,
    demoData: false,
    showAdvanced: false,
    cycleContext: 'natural',
    uiScale: 'comfortable',
  },
});
