import { describe, expect, it } from 'vitest';
import { mergeUsersThreeWay, withoutLostWrites } from '../../src/utils/syncMerge';
import type { Protocol } from '../../src/types';
import { makeLog, makeProtocol, makeUser } from '../fixtures/factories';

const base = makeProtocol({ activeVialId: 'v0', remainingMg: 1 }); // 250 mcg from 5 mg / 2 mL: 10 IU
const newVial = (id: string, extra: Partial<Protocol> = {}): Protocol => ({
  ...base,
  activeVialId: id,
  remainingMg: extra.vialQuantityMg ?? 5,
  vialResetAt: `reset-${id}`,
  reconstitutedDate: '2026-12-20',
  ...extra,
});
const merge = (local: Protocol, remote: Protocol) =>
  mergeUsersThreeWay(
    [makeUser({ protocols: [base] })],
    [makeUser({ protocols: [local] })],
    [makeUser({ protocols: [remote] })]
  )[0].protocols[0];

describe('merging protocols whose vial or dose changed on two devices', () => {
  it('takes every vial field from the kept vial, so the draw matches it', () => {
    // This device's new vial is the same size as the old one, so only the other device "changed" it
    const merged = merge(
      newVial('vLocal'),
      newVial('vRemote', { vialQuantityMg: 10, syringeUnits: 5, volumeMl: 0.05 })
    );
    expect(merged).toMatchObject({
      activeVialId: 'vLocal',
      vialQuantityMg: 5,
      bacWaterMl: 2,
      remainingMg: 5,
      syringeUnits: 10,
      volumeMl: 0.1,
    });
  });

  it('works out the draw again when the dose and the vial changed on different devices', () => {
    const merged = merge(
      { ...base, doseAmount: 500, syringeUnits: 20, volumeMl: 0.2 },
      newVial('vRemote', { bacWaterMl: 3, syringeUnits: 15, volumeMl: 0.15 })
    );
    expect(merged).toMatchObject({ doseAmount: 500, bacWaterMl: 3, syringeUnits: 30, volumeMl: 0.3 });
  });

  it('keeps a new vial from another device over a date correction to the old one', () => {
    const merged = merge({ ...base, reconstitutedDate: '2026-12-02' }, newVial('vRemote'));
    expect(merged).toMatchObject({
      activeVialId: 'vRemote',
      reconstitutedDate: '2026-12-20',
      remainingMg: 5,
    });
  });

  it('keeps the other device\'s deduction when only the date was corrected here', () => {
    const merged = merge({ ...base, reconstitutedDate: '2026-12-02' }, { ...base, remainingMg: 0.75 });
    expect(merged).toMatchObject({ reconstitutedDate: '2026-12-02', remainingMg: 0.75 });
  });
});

describe('merging data that was reloaded', () => {
  it('honours an undo on another device when this copy only differs in key order', () => {
    const skip = { id: 'p1|2026-12-20|0', protocolId: 'p1', dateKey: '2026-12-20', slotIndex: 0 };
    const createdAt = '2026-12-20T09:00:00.000Z';
    const merged = mergeUsersThreeWay(
      [makeUser({ doseAdjustments: [{ ...skip, createdAt, kind: 'skipped' }] })],
      [makeUser({ logs: [makeLog('new'), makeLog('l0')], doseAdjustments: [{ ...skip, kind: 'skipped', createdAt }] })],
      [makeUser({ doseAdjustments: [] })]
    );
    expect(merged[0].doseAdjustments).toEqual([]);
    expect(merged[0].logs.map((l) => l.id)).toEqual(['new', 'l0']);
  });
});

describe('withoutLostWrites', () => {
  it('puts back doses the server lost, keeping what others have logged since and deducting both from remainingMg', () => {
    const pBase = makeProtocol({ id: 'p1', activeVialId: 'v0', vialQuantityMg: 5, remainingMg: 4.75 });
    const pRemote = makeProtocol({ id: 'p1', activeVialId: 'v0', vialQuantityMg: 5, remainingMg: 4.75 });
    const seen = [
      makeUser({
        protocols: [pBase],
        logs: [makeLog('lost', { protocolId: 'p1', vialId: 'v0', doseAmount: 250, doseUnit: 'mcg' }), makeLog('l0')],
      }),
    ];
    const local = [
      makeUser({
        protocols: [{ ...pBase, remainingMg: 4.5 }],
        logs: [
          makeLog('unsent', { protocolId: 'p1', vialId: 'v0', doseAmount: 250, doseUnit: 'mcg' }),
          makeLog('lost', { protocolId: 'p1', vialId: 'v0', doseAmount: 250, doseUnit: 'mcg' }),
          makeLog('l0'),
        ],
      }),
    ];
    const remote = [
      makeUser({
        protocols: [pRemote],
        logs: [makeLog('others', { protocolId: 'p1', vialId: 'v0', doseAmount: 250, doseUnit: 'mcg' }), makeLog('l0')],
      }),
    ];
    const merged = mergeUsersThreeWay(withoutLostWrites(seen, remote), local, remote);
    expect(merged[0].logs.map((l) => l.id).sort()).toEqual(['l0', 'lost', 'others', 'unsent']);
    // 5.0 - 0.25 (lost) - 0.25 (others) - 0.25 (unsent) = 4.25
    expect(merged[0].protocols[0].remainingMg).toBe(4.25);
  });
});
