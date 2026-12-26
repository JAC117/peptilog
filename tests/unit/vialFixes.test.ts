import { describe, expect, it } from 'vitest';
import type { VialRecord } from '../../src/types';
import { findVialForDose, namesMatchCompound } from '../../src/utils/reconstitution';
import { mergeUsersThreeWay } from '../../src/utils/syncMerge';
import { localIso, makeInventoryItem, makeLog, makeProtocol, makeUser } from '../fixtures/factories';

const vial = (overrides: Partial<VialRecord> & Pick<VialRecord, 'id'>): VialRecord => ({
  protocolId: 'p1',
  protocolName: 'BPC-157',
  vialQuantityMg: 5,
  bacWaterMl: 2,
  concentrationMgPerMl: 2.5,
  reconstitutedDate: '2026-12-01',
  reconstitutedAt: '2026-12-01T08:00:00.000Z',
  ...overrides,
});

describe('findVialForDose', () => {
  const protocol = makeProtocol({
    id: 'p1',
    activeVialId: 'vB',
    activeBatchNumber: 'LOT-B',
    reconstitutedDate: '2026-12-15',
  });
  const history = [
    vial({ id: 'vB', reconstitutedDate: '2026-12-15', batchNumber: 'LOT-B' }),
    vial({
      id: 'vA',
      reconstitutedDate: '2026-12-01',
      endedAt: localIso('2026-12-15', 9),
      endReason: 'replaced',
      batchNumber: 'LOT-A',
    }),
    vial({ id: 'other', protocolId: 'p2', reconstitutedDate: '2026-12-01' }),
  ];

  it('uses the active vial for doses on or after its reconstitution date', () => {
    expect(findVialForDose(protocol, history, '2026-12-15')).toEqual({ vialId: 'vB', batchNumber: 'LOT-B' });
    expect(findVialForDose(protocol, history, '2026-12-20')).toEqual({ vialId: 'vB', batchNumber: 'LOT-B' });
  });

  it('uses the earlier vial that was open on the date of a backfilled dose', () => {
    expect(findVialForDose(protocol, history, '2026-12-10')).toEqual({ vialId: 'vA', batchNumber: 'LOT-A' });
  });

  it('returns null when no vial of this protocol covers the date', () => {
    expect(findVialForDose(protocol, history, '2026-11-20')).toBeNull();
    expect(findVialForDose(makeProtocol({ id: 'p9' }), history, '2026-12-10')).toBeNull();
  });
});

describe('namesMatchCompound', () => {
  it('matches the same compound regardless of strength and punctuation', () => {
    expect(namesMatchCompound('BPC-157 5mg', 'BPC 157')).toBe(true);
    expect(namesMatchCompound('bpc-157 (10 mg)', 'BPC-157')).toBe(true);
  });

  it('does not match blends or names that only start the same', () => {
    expect(namesMatchCompound('BPC-157/TB-500 Blend', 'BPC-157')).toBe(false);
    expect(namesMatchCompound('GHK-Cu', 'GH')).toBe(false);
    expect(namesMatchCompound('TB-500', 'TB')).toBe(false);
  });
});

describe('mergeUsersThreeWay with a new vial started on both devices', () => {
  const baseProtocol = makeProtocol({
    id: 'p1',
    activeVialId: 'v0',
    remainingMg: 0.5,
    vialQuantityMg: 5,
    reconstitutedDate: '2026-12-01',
  });
  const base = makeUser({
    protocols: [baseProtocol],
    logs: [],
    vialHistory: [vial({ id: 'v0' })],
  });
  const reset = (vialId: string, at: string, remainingMg: number) =>
    makeProtocol({
      ...baseProtocol,
      activeVialId: vialId,
      activeBatchNumber: `LOT-${vialId}`,
      remainingMg,
      reconstitutedDate: '2026-12-16',
      reconstitutedAt: at,
      vialResetAt: at,
    });

  it('closes the other device\'s vial and fridge item and counts its doses against the kept one', () => {
    const local = makeUser({
      protocols: [{ ...reset('vL', '2026-12-16T08:00:00.000Z', 5), activeInventoryItemId: 'inv-fridge-L' }],
      logs: [],
      inventory: [
        makeInventoryItem({ id: 'inv-fridge-L', form: 'reconstituted', location: 'fridge', protocolId: 'p1', status: 'active' }),
      ],
      vialHistory: [
        vial({ id: 'vL', fridgeInventoryItemId: 'inv-fridge-L', reconstitutedDate: '2026-12-16', reconstitutedAt: '2026-12-16T08:00:00.000Z' }),
        vial({ id: 'v0', endedAt: '2026-12-16T08:00:00.000Z', endReason: 'replaced' }),
      ],
    });
    const remote = makeUser({
      protocols: [{ ...reset('vR', '2026-12-16T08:05:00.000Z', 4.75), activeInventoryItemId: 'inv-fridge-R' }],
      logs: [makeLog('remote-dose', { protocolId: 'p1', vialId: 'vR', batchNumber: 'LOT-vR', doseAmount: 250, doseUnit: 'mcg' })],
      inventory: [
        makeInventoryItem({ id: 'inv-fridge-R', form: 'reconstituted', location: 'fridge', protocolId: 'p1', status: 'active' }),
      ],
      vialHistory: [
        vial({ id: 'vR', fridgeInventoryItemId: 'inv-fridge-R', reconstitutedDate: '2026-12-16', reconstitutedAt: '2026-12-16T08:05:00.000Z' }),
        vial({ id: 'v0', endedAt: '2026-12-16T08:05:00.000Z', endReason: 'replaced' }),
      ],
    });

    const [merged] = mergeUsersThreeWay([base], [local], [remote]);
    const protocol = merged.protocols.find((p) => p.id === 'p1')!;
    expect(protocol.activeVialId).toBe('vL');
    expect(protocol.remainingMg).toBe(4.75);
    expect(merged.logs.find((l) => l.id === 'remote-dose')).toMatchObject({ vialId: 'vL', batchNumber: 'LOT-vL' });
    expect(merged.vialHistory.find((v) => v.id === 'vR')).toMatchObject({ endReason: 'replaced' });
    expect(merged.vialHistory.find((v) => v.id === 'vR')?.endedAt).toBeTruthy();
    expect(merged.vialHistory.find((v) => v.id === 'vL')?.endedAt).toBeUndefined();
    expect(merged.inventory.find((i) => i.id === 'inv-fridge-R')?.status).toBe('finished');
    expect(merged.inventory.find((i) => i.id === 'inv-fridge-L')?.status).toBe('active');
  });

  it('leaves a single device\'s new vial alone', () => {
    const local = makeUser({ protocols: [baseProtocol], logs: [], vialHistory: [vial({ id: 'v0' })] });
    const remote = makeUser({
      protocols: [reset('vR', '2026-12-16T08:05:00.000Z', 5)],
      logs: [],
      vialHistory: [vial({ id: 'vR', reconstitutedDate: '2026-12-16' }), vial({ id: 'v0' })],
    });
    const [merged] = mergeUsersThreeWay([base], [local], [remote]);
    expect(merged.protocols[0].activeVialId).toBe('vR');
    expect(merged.vialHistory.find((v) => v.id === 'vR')?.endedAt).toBeUndefined();
  });
});
