export type MassUnit = 'mg' | 'mcg';
export type SyringeSize = 0.3 | 0.5 | 1.0;
export type Route = 'SubQ' | 'IM';
export type FrequencyType =
  | 'daily'
  | 'twice_daily'
  | 'every_other_day'
  | 'specific_days'
  | 'cycling';

export type InjectionZoneId =
  | 'abd-lu-outer'
  | 'abd-lu-inner'
  | 'abd-ru-inner'
  | 'abd-ru-outer'
  | 'abd-ll-outer'
  | 'abd-ll-inner'
  | 'abd-rl-inner'
  | 'abd-rl-outer'
  | 'thigh-l'
  | 'thigh-r'
  | 'glute-l'
  | 'glute-r'
  | 'delt-l'
  | 'delt-r';

export type ZoneStatus = 'ready' | 'recent' | 'avoid' | 'disabled';

export interface Protocol {
  id: string;
  name: string;
  doseAmount: number;
  doseUnit: MassUnit;
  syringeUnits: number;
  volumeMl: number;
  syringeSize: SyringeSize;
  route: Route;
  frequencyType: FrequencyType;
  specificDays?: number[]; // 0 = Sun .. 6 = Sat
  cycleOnDays?: number;
  cycleOffDays?: number;
  startDate: string; // YYYY-MM-DD
  vialQuantityMg: number;
  remainingMg: number;
  bacWaterMl: number;
  reconstitutedDate: string; // YYYY-MM-DD
  active: boolean;
  notes?: string;
  color: string;
}

export interface DoseLog {
  id: string;
  protocolId: string;
  protocolName: string;
  doseAmount: number;
  doseUnit: MassUnit;
  syringeUnits: number;
  volumeMl: number;
  route: Route;
  siteId: InjectionZoneId;
  timestamp: string; // ISO 8601
  slotIndex?: number; // 0 = single/AM, 1 = PM
  notes?: string;
}

export interface AppState {
  protocols: Protocol[];
  logs: DoseLog[];
  disabledSites: InjectionZoneId[];
  isSampleData: boolean;
  theme: 'light' | 'dark';
}

export interface CalculatorPrefill {
  vialQuantityMg: number;
  bacWaterMl: number;
  doseAmount: number;
  doseUnit: MassUnit;
  syringeSize: SyringeSize;
  syringeUnits: number;
  volumeMl: number;
}
