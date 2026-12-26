import { describe, expect, it } from 'vitest';
import { isUntouchedSample, removeSampleData } from '../../src/utils/sampleData';
import { createSeedData } from '../../src/utils/seedData';
import type { ProtocolEvent } from '../../src/types';
import { makeInventoryItem, makeLog, makeProtocol } from '../fixtures/factories';

const seed = () => createSeedData().users[0];
const BPC = 'proto-bpc157-sample';
const IPA = 'proto-ipamorelin-sample';
const event = (protocolId: string, type: ProtocolEvent['type']): ProtocolEvent => ({
  id: `pevt-1-${type}`,
  protocolId,
  protocolName: 'x',
  type,
  timestamp: '2026-12-20T00:00:00.000Z',
  summary: '',
});

describe('removeSampleData', () => {
  it('empties a profile that holds only the samples', () => {
    expect(removeSampleData(seed())).toMatchObject({
      protocols: [],
      logs: [],
      inventory: [],
      doseAdjustments: [],
      vialHistory: [],
      protocolHistory: [],
      isSampleData: false,
    });
  });

  it('keeps everything the user added', () => {
    const u = seed();
    u.protocols.unshift(makeProtocol({ id: 'proto-mine' }));
    u.logs.unshift(makeLog('log-mine', { protocolId: 'proto-mine' }));
    u.inventory.unshift(makeInventoryItem({ id: 'inv-mine' }));
    u.disabledSites.push('glute-l');
    const cleared = removeSampleData(u);
    expect(cleared.protocols.map((p) => p.id)).toEqual(['proto-mine']);
    expect(cleared.logs.map((l) => l.id)).toEqual(['log-mine']);
    expect(cleared.inventory.map((i) => i.id)).toEqual(['inv-mine']);
    expect(cleared.disabledSites).toEqual(['glute-l']);
  });

  it('keeps a sample protocol the user logged with, its vial, and sample stock they changed', () => {
    const u = seed();
    u.logs.unshift(makeLog('log-mine', { protocolId: BPC, vialId: 'vial-bpc157-active-sample' }));
    u.inventory = u.inventory.map((i) => (i.id === 'inv-bpc157-sample' ? { ...i, quantity: 9 } : i));
    const cleared = removeSampleData(u);
    expect(cleared.protocols.map((p) => p.id)).toEqual([BPC]);
    expect(cleared.logs.map((l) => l.id)).toEqual(['log-mine']);
    expect(cleared.vialHistory.map((v) => v.id)).toEqual(['vial-bpc157-active-sample']);
    expect(cleared.inventory.map((i) => i.id)).toEqual(['inv-bpc157-sample']);
  });

  it('keeps an edited sample protocol, but not one only paused or since deleted', () => {
    const u = seed();
    u.protocolHistory.unshift(event(BPC, 'updated'), event(IPA, 'paused'));
    expect(removeSampleData(u).protocols.map((p) => p.id)).toEqual([BPC]);
    u.protocols[0].deletedAt = '2026-12-20T00:00:00.000Z';
    const cleared = removeSampleData(u);
    expect(cleared.protocols).toEqual([]);
    expect(cleared.protocolHistory).toEqual([]);
  });

  it('reconciles untouched demo remainingMg on a kept sample protocol, while keeping a custom amount', () => {
    const untouched = seed();
    untouched.protocols[0] = { ...untouched.protocols[0], remainingMg: 1.0 }; // 1.25 seeded - 0.25 real dose
    untouched.logs.unshift(
      makeLog('log-mine', { protocolId: BPC, vialId: 'vial-bpc157-active-sample', doseAmount: 250, doseUnit: 'mcg' })
    );
    expect(removeSampleData(untouched).protocols[0].remainingMg).toBe(4.75);

    const customized = seed();
    customized.protocols[0] = { ...customized.protocols[0], remainingMg: 2.75 }; // user set 3.0 then logged 0.25
    customized.logs.unshift(
      makeLog('log-mine', { protocolId: BPC, vialId: 'vial-bpc157-active-sample', doseAmount: 250, doseUnit: 'mcg' })
    );
    expect(removeSampleData(customized).protocols[0].remainingMg).toBe(2.75);
  });
});

describe('isUntouchedSample', () => {
  it('is false once the user adds anything, or for a profile without samples', () => {
    expect(isUntouchedSample(seed())).toBe(true);
    expect(isUntouchedSample({ ...seed(), protocols: [makeProtocol()] })).toBe(false);
    expect(isUntouchedSample({ ...seed(), isSampleData: false })).toBe(false);
  });
});
