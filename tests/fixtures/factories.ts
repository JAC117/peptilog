import type {
  DoseAdjustment,
  DoseLog,
  InventoryItem,
  Protocol,
  UserProfile,
} from '../../src/types';

export function makeProtocol(overrides: Partial<Protocol> = {}): Protocol {
  return {
    id: 'p1',
    name: 'BPC-157',
    doseAmount: 250,
    doseUnit: 'mcg',
    syringeUnits: 10,
    volumeMl: 0.1,
    syringeSize: 1.0,
    route: 'SubQ',
    frequencyType: 'daily',
    startDate: '2026-01-01',
    vialQuantityMg: 5,
    remainingMg: 4,
    bacWaterMl: 2,
    reconstitutedDate: '2026-12-01',
    active: true,
    color: '#0d9488',
    ...overrides,
  };
}

export function makeLog(id: string, overrides: Partial<DoseLog> = {}): DoseLog {
  return {
    id,
    protocolId: 'p1',
    protocolName: 'BPC-157',
    doseAmount: 250,
    doseUnit: 'mcg',
    syringeUnits: 10,
    volumeMl: 0.1,
    route: 'SubQ',
    siteId: 'abd-lu',
    timestamp: '2026-12-16T08:00:00.000Z',
    ...overrides,
  };
}

export function makeInventoryItem(overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: 'i1',
    name: 'BPC-157 5mg',
    form: 'lyophilized',
    location: 'freezer',
    quantity: 5,
    strengthAmount: 5,
    strengthUnit: 'mg',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

export function makeUser(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id: 'u1',
    name: 'Alex',
    avatarColor: '#334155',
    protocols: [makeProtocol()],
    logs: [makeLog('l0')],
    disabledSites: ['glute-l'],
    inventory: [makeInventoryItem()],
    doseAdjustments: [],
    vialHistory: [],
    protocolHistory: [],
    isSampleData: false,
    ...overrides,
  };
}

export function makeAdjustment(
  overrides: Partial<DoseAdjustment> & Pick<DoseAdjustment, 'dateKey' | 'kind'>
): DoseAdjustment {
  const protocolId = overrides.protocolId ?? 'p1';
  const slotIndex = overrides.slotIndex ?? 0;
  return {
    id: `${protocolId}|${overrides.dateKey}|${slotIndex}`,
    protocolId,
    slotIndex,
    createdAt: '2026-12-16T00:00:00.000Z',
    ...overrides,
  };
}

/** Local-time ISO string for a YYYY-MM-DD date at the given hour. */
export function localIso(dateKey: string, hour: number, minute = 0): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute, 0).toISOString();
}
