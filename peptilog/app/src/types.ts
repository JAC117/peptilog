export type MassUnit = 'mg' | 'mcg';
export type SyringeSize = 0.3 | 0.5 | 1.0;
export type Route = 'SubQ' | 'IM';
export type FrequencyType =
  | 'daily'
  | 'twice_daily'
  | 'every_other_day'
  | 'specific_days'
  | 'cycling';

export type ThighQuadrant = 'uo' | 'ui' | 'lo' | 'li';

export type InjectionZoneId =
  | 'abd-lu'
  | 'abd-ru'
  | 'abd-ll'
  | 'abd-rl'
  | `thigh-l-${ThighQuadrant}`
  | `thigh-r-${ThighQuadrant}`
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

export type StorageLocation = 'freezer' | 'fridge' | 'room_temp';
export type InventoryForm = 'lyophilized' | 'reconstituted' | 'diluent';
export type InventoryUnit = 'mg' | 'mcg' | 'mL';

export interface InventoryItem {
  id: string;
  name: string;
  form: InventoryForm;
  location: StorageLocation;
  quantity: number;
  strengthAmount: number;
  strengthUnit: InventoryUnit;
  batchNumber?: string;
  vendor?: string;
  expirationDate?: string; // YYYY-MM-DD
  reconstitutedDate?: string; // YYYY-MM-DD
  notes?: string;
  updatedAt: string; // ISO 8601
}

export interface UserProfile {
  id: string;
  name: string;
  avatarColor: string;
  protocols: Protocol[];
  logs: DoseLog[];
  disabledSites: InjectionZoneId[];
  inventory: InventoryItem[];
  isSampleData: boolean;
}

export interface AppState {
  users: UserProfile[];
  activeUserId: string;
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
