import { describe, expect, it } from 'vitest';
import { mergeUsersThreeWay } from '../../src/utils/syncMerge';
import {
  makeAdjustment,
  makeInventoryItem,
  makeLog,
  makeProtocol,
  makeUser,
} from '../fixtures/factories';

const logIds = (users: ReturnType<typeof mergeUsersThreeWay>, idx = 0) =>
  users[idx].logs.map((l) => l.id);

describe('mergeUsersThreeWay', () => {
  it('keeps doses logged concurrently on both devices and combines vial deductions', () => {
    const base = [makeUser()];
    const local = [
      makeUser({
        logs: [makeLog('lA'), makeLog('l0')],
        protocols: [makeProtocol({ remainingMg: 3.75 })],
      }),
    ];
    const remote = [
      makeUser({
        logs: [makeLog('lB'), makeLog('l0')],
        protocols: [makeProtocol({ remainingMg: 3.75 })],
      }),
    ];

    const merged = mergeUsersThreeWay(base, local, remote);

    expect(logIds(merged).sort()).toEqual(['l0', 'lA', 'lB']);
    expect(merged[0].protocols[0].remainingMg).toBe(3.5);
  });

  it('places locally added logs first (newest-first convention)', () => {
    const merged = mergeUsersThreeWay(
      [makeUser()],
      [makeUser({ logs: [makeLog('lA'), makeLog('l0')] })],
      [makeUser()]
    );
    expect(logIds(merged)).toEqual(['lA', 'l0']);
  });

  it('honours local deletions while keeping remote additions', () => {
    const merged = mergeUsersThreeWay(
      [makeUser()],
      [makeUser({ logs: [] })],
      [makeUser({ logs: [makeLog('lB'), makeLog('l0')] })]
    );
    expect(logIds(merged)).toEqual(['lB']);
  });

  it('honours remote deletions of entities this device did not touch', () => {
    const merged = mergeUsersThreeWay([makeUser()], [makeUser()], [makeUser({ logs: [] })]);
    expect(logIds(merged)).toEqual([]);
  });

  it('keeps a local edit to an entity the other device deleted', () => {
    const merged = mergeUsersThreeWay(
      [makeUser()],
      [makeUser({ logs: [makeLog('l0', { notes: 'edited here' })] })],
      [makeUser({ logs: [] })]
    );
    expect(merged[0].logs).toHaveLength(1);
    expect(merged[0].logs[0].notes).toBe('edited here');
  });

  it('combines inventory quantity changes from both devices', () => {
    const merged = mergeUsersThreeWay(
      [makeUser()],
      [makeUser({ inventory: [makeInventoryItem({ quantity: 4 })] })],
      [makeUser({ inventory: [makeInventoryItem({ quantity: 3 })] })]
    );
    expect(merged[0].inventory[0].quantity).toBe(2);
  });

  it('never lets a combined inventory quantity go negative', () => {
    const merged = mergeUsersThreeWay(
      [makeUser({ inventory: [makeInventoryItem({ quantity: 1 })] })],
      [makeUser({ inventory: [makeInventoryItem({ quantity: 0 })] })],
      [makeUser({ inventory: [makeInventoryItem({ quantity: 0 })] })]
    );
    expect(merged[0].inventory[0].quantity).toBe(0);
  });

  it('merges disabled-site toggles from both devices', () => {
    const merged = mergeUsersThreeWay(
      [makeUser({ disabledSites: ['glute-l'] })],
      [makeUser({ disabledSites: ['glute-l', 'delt-r'] })],
      [makeUser({ disabledSites: [] })]
    );
    expect(merged[0].disabledSites).toEqual(['delt-r']);
  });

  it('lets a remote vial reconstitution win the vial level but keeps the local dose', () => {
    const merged = mergeUsersThreeWay(
      [makeUser()],
      [
        makeUser({
          logs: [makeLog('lA'), makeLog('l0')],
          protocols: [makeProtocol({ remainingMg: 3.75 })],
        }),
      ],
      [makeUser({ protocols: [makeProtocol({ remainingMg: 5, reconstitutedDate: '2026-12-16' })] })]
    );
    expect(merged[0].protocols[0]).toMatchObject({
      remainingMg: 5,
      reconstitutedDate: '2026-12-16',
    });
    expect(merged[0].logs).toHaveLength(2);
  });

  it('lets a local vial reconstitution win over a remote deduction', () => {
    const merged = mergeUsersThreeWay(
      [makeUser()],
      [makeUser({ protocols: [makeProtocol({ remainingMg: 5, reconstitutedDate: '2026-12-16' })] })],
      [makeUser({ protocols: [makeProtocol({ remainingMg: 3.75 })] })]
    );
    expect(merged[0].protocols[0]).toMatchObject({
      remainingMg: 5,
      reconstitutedDate: '2026-12-16',
    });
  });

  it('clamps a combined remainingMg to the vial size range', () => {
    const merged = mergeUsersThreeWay(
      [makeUser({ protocols: [makeProtocol({ remainingMg: 0.3 })] })],
      [makeUser({ protocols: [makeProtocol({ remainingMg: 0.05 })] })],
      [makeUser({ protocols: [makeProtocol({ remainingMg: 0.05 })] })]
    );
    expect(merged[0].protocols[0].remainingMg).toBe(0);
  });

  it('merges different fields edited on each device', () => {
    const merged = mergeUsersThreeWay(
      [makeUser()],
      [makeUser({ protocols: [makeProtocol({ name: 'BPC-157 (AM)' })] })],
      [makeUser({ protocols: [makeProtocol({ doseAmount: 500 })] })]
    );
    expect(merged[0].protocols[0]).toMatchObject({ name: 'BPC-157 (AM)', doseAmount: 500 });
  });

  it('prefers the local value when the same field changed on both devices', () => {
    const merged = mergeUsersThreeWay(
      [makeUser()],
      [makeUser({ name: 'Local name' })],
      [makeUser({ name: 'Remote name' })]
    );
    expect(merged[0].name).toBe('Local name');
  });

  it('unions profiles when there is no shared base', () => {
    const merged = mergeUsersThreeWay([], [makeUser()], [makeUser({ id: 'u2' })]);
    expect(merged.map((u) => u.id).sort()).toEqual(['u1', 'u2']);
  });

  it('falls back to the remote copy rather than returning no profiles', () => {
    const remote = [makeUser({ id: 'u2' })];
    const merged = mergeUsersThreeWay([makeUser(), makeUser({ id: 'u2' })], [makeUser()], remote);
    // u1 deleted remotely (untouched locally), u2 deleted locally -> nothing left
    expect(merged).toEqual(remote);
  });

  it('keeps skips and deferrals made on different devices', () => {
    const skip = makeAdjustment({ dateKey: '2026-12-16', slotIndex: 0, kind: 'skipped' });
    const defer = makeAdjustment({
      dateKey: '2026-12-16',
      slotIndex: 1,
      kind: 'deferred',
      deferredUntil: '2026-12-16T20:00:00.000Z',
    });
    const merged = mergeUsersThreeWay(
      [makeUser()],
      [makeUser({ doseAdjustments: [skip] })],
      [makeUser({ doseAdjustments: [defer] })]
    );
    expect(merged[0].doseAdjustments.map((a) => a.id).sort()).toEqual([defer.id, skip.id].sort());
  });

  it('merges a skip and a deferral of the same dose into one entry, preferring this device', () => {
    const local = makeAdjustment({ dateKey: '2026-12-16', kind: 'skipped', reason: 'Traveling' });
    const remote = makeAdjustment({
      dateKey: '2026-12-16',
      kind: 'deferred',
      deferredUntil: '2026-12-16T20:00:00.000Z',
    });
    const merged = mergeUsersThreeWay(
      [makeUser()],
      [makeUser({ doseAdjustments: [local] })],
      [makeUser({ doseAdjustments: [remote] })]
    );
    expect(merged[0].doseAdjustments).toEqual([local]);
  });

  it('honours an undo on this device while keeping the other device\'s new entries', () => {
    const shared = makeAdjustment({ dateKey: '2026-12-15', kind: 'skipped' });
    const remoteNew = makeAdjustment({ dateKey: '2026-12-16', kind: 'skipped' });
    const merged = mergeUsersThreeWay(
      [makeUser({ doseAdjustments: [shared] })],
      [makeUser({ doseAdjustments: [] })],
      [makeUser({ doseAdjustments: [shared, remoteNew] })]
    );
    expect(merged[0].doseAdjustments).toEqual([remoteNew]);
  });

  it('detects a same-day vial reconstitution via vialResetAt instead of re-deducting old doses', () => {
    const base = [
      makeUser({
        protocols: [makeProtocol({ remainingMg: 1, reconstitutedDate: '2026-12-16' })],
      }),
    ];
    const local = [
      makeUser({
        protocols: [
          makeProtocol({
            remainingMg: 5,
            reconstitutedDate: '2026-12-16',
            vialResetAt: '2026-12-16T18:00:00.000Z',
          }),
        ],
      }),
    ];
    const remote = [
      makeUser({
        protocols: [makeProtocol({ remainingMg: 0.75, reconstitutedDate: '2026-12-16' })],
      }),
    ];
    const merged = mergeUsersThreeWay(base, local, remote);
    expect(merged[0].protocols[0]).toMatchObject({
      remainingMg: 5,
      reconstitutedDate: '2026-12-16',
      vialResetAt: '2026-12-16T18:00:00.000Z',
    });
  });

  it('does not produce a skipped+future-deferredUntil hybrid when one device skips and another re-defers', () => {
    const baseAdj = makeAdjustment({
      dateKey: '2026-12-16',
      kind: 'deferred',
      deferredUntil: '2026-12-16T20:00:00.000Z',
    });
    const localReDeferred = makeAdjustment({
      dateKey: '2026-12-16',
      kind: 'deferred',
      deferredUntil: '2026-12-17T08:00:00.000Z',
    });
    const remoteSkipped = makeAdjustment({
      dateKey: '2026-12-16',
      kind: 'skipped',
      reason: 'Traveling',
    });
    const merged = mergeUsersThreeWay(
      [makeUser({ doseAdjustments: [baseAdj] })],
      [makeUser({ doseAdjustments: [localReDeferred] })],
      [makeUser({ doseAdjustments: [remoteSkipped] })]
    );
    expect(merged[0].doseAdjustments).toEqual([localReDeferred]);
  });

  it('tolerates a base saved before skip/defer data existed', () => {
    const { doseAdjustments: _omit, ...legacyBase } = makeUser();
    void _omit;
    const skip = makeAdjustment({ dateKey: '2026-12-16', kind: 'skipped' });
    const merged = mergeUsersThreeWay(
      [legacyBase as ReturnType<typeof makeUser>],
      [makeUser({ doseAdjustments: [skip] })],
      [makeUser({ name: 'Renamed' })]
    );
    expect(merged[0].doseAdjustments).toEqual([skip]);
    expect(merged[0].name).toBe('Renamed');
  });

  it('detects same-day vial reconstitution via activeVialId instead of summing deltas', () => {
    const base = [makeUser({ protocols: [makeProtocol({ activeVialId: 'v1', remainingMg: 1, reconstitutedDate: '2026-12-19' })] })];
    const local = [makeUser({ protocols: [makeProtocol({ activeVialId: 'v2', remainingMg: 5, reconstitutedDate: '2026-12-19' })] })];
    const remote = [makeUser({ protocols: [makeProtocol({ activeVialId: 'v1', remainingMg: 0.75, reconstitutedDate: '2026-12-19' })] })];

    const merged = mergeUsersThreeWay(base, local, remote);
    expect(merged[0].protocols[0]).toMatchObject({ activeVialId: 'v2', remainingMg: 5 });
  });

  it('keeps vialHistory and protocolHistory entries added concurrently on both devices', () => {
    const vA = {
      id: 'vA',
      protocolId: 'p1',
      protocolName: 'BPC-157',
      vialQuantityMg: 5,
      bacWaterMl: 2,
      concentrationMgPerMl: 2.5,
      reconstitutedDate: '2026-12-18',
      reconstitutedAt: '2026-12-18T08:00:00.000Z',
    };
    const vB = { ...vA, id: 'vB', reconstitutedDate: '2026-12-19', reconstitutedAt: '2026-12-19T08:00:00.000Z' };
    const eA = {
      id: 'eA',
      protocolId: 'p1',
      protocolName: 'BPC-157',
      type: 'updated' as const,
      timestamp: '2026-12-18T09:00:00.000Z',
      summary: 'Updated dose',
    };
    const eB = { ...eA, id: 'eB', type: 'paused' as const, summary: 'Paused protocol' };

    const merged = mergeUsersThreeWay(
      [makeUser()],
      [makeUser({ vialHistory: [vA], protocolHistory: [eA] })],
      [makeUser({ vialHistory: [vB], protocolHistory: [eB] })]
    );
    expect(merged[0].vialHistory.map((v) => v.id).sort()).toEqual(['vA', 'vB']);
    expect(merged[0].protocolHistory.map((e) => e.id).sort()).toEqual(['eA', 'eB']);
  });

  it('preserves soft-deleted protocols and their doseAdjustments across sync merges', () => {
    const adj = makeAdjustment({ dateKey: '2026-12-16', kind: 'skipped' });
    const base = [makeUser({ doseAdjustments: [adj] })];
    const local = [
      makeUser({
        protocols: [makeProtocol({ active: false, deletedAt: '2026-12-19T10:00:00.000Z' })],
        doseAdjustments: [adj],
      }),
    ];
    const remote = [
      makeUser({
        protocols: [makeProtocol({ notes: 'edited remotely' })],
        doseAdjustments: [adj],
      }),
    ];
    const merged = mergeUsersThreeWay(base, local, remote);
    expect(merged[0].protocols[0]).toMatchObject({
      active: false,
      deletedAt: '2026-12-19T10:00:00.000Z',
      notes: 'edited remotely',
    });
    expect(merged[0].doseAdjustments).toEqual([adj]);
  });

  it('does not mix active vial link fields when both devices reconstitute concurrently', () => {
    const base = [makeUser({ protocols: [makeProtocol({ activeVialId: 'v0', remainingMg: 0.5 })] })];
    const local = [
      makeUser({
        protocols: [
          makeProtocol({
            activeVialId: 'vLocal',
            remainingMg: 5,
            reconstitutedDate: '2026-12-19',
          }),
        ],
      }),
    ];
    const remote = [
      makeUser({
        protocols: [
          makeProtocol({
            activeVialId: 'vRemote',
            activeInventoryItemId: 'inv-remote',
            activeBatchNumber: 'LOT-REMOTE',
            remainingMg: 5,
            reconstitutedDate: '2026-12-19',
          }),
        ],
      }),
    ];

    const merged = mergeUsersThreeWay(base, local, remote);
    expect(merged[0].protocols[0].activeVialId).toBe('vLocal');
    expect(merged[0].protocols[0].activeInventoryItemId).toBeUndefined();
    expect(merged[0].protocols[0].activeBatchNumber).toBeUndefined();
  });
});
