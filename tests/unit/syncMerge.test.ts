import { describe, expect, it } from 'vitest';
import { mergeUsersThreeWay } from '../../src/utils/syncMerge';
import { makeInventoryItem, makeLog, makeProtocol, makeUser } from '../fixtures/factories';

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
});
