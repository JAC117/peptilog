import { describe, expect, it } from 'vitest';
import type { SyncBase } from '../../src/utils/storage';
import { createSeedData } from '../../src/utils/seedData';
import { decideRemoteReconcile } from '../../src/utils/syncReconcile';
import { makeLog, makeProtocol, makeUser } from '../fixtures/factories';

const real = makeUser({ name: 'Alex' });
const realEdited = makeUser({ name: 'Alex', logs: [makeLog('l0'), makeLog('new')] });
const sample = createSeedData().users[0];
const baseFor = (users = [real], overrides: Partial<SyncBase> = {}): SyncBase => ({
  revision: 40,
  usersJson: JSON.stringify(users),
  storeId: 'store-A',
  serverUpdatedAt: '2026-12-20T10:00:00.000Z',
  ...overrides,
});
const remote = (users = [real], revision = 40, meta = {}) => ({
  users,
  revision,
  meta: { storeId: 'store-A', ...meta },
});

describe('decideRemoteReconcile', () => {
  it('never replaces real data on this device with a sample-only server copy', () => {
    expect(decideRemoteReconcile({ base: null, localUsers: [real], remote: remote([sample], 1) })).toBe('push');
    expect(
      decideRemoteReconcile({
        base: baseFor(),
        localUsers: [real],
        remote: remote([sample], 1, { storeId: 'store-B' }),
      })
    ).toBe('push');
  });

  it('takes the server copy on first sync, unless that would drop real data', () => {
    expect(decideRemoteReconcile({ base: null, localUsers: [sample], remote: remote([real], 3) })).toBe('adopt');
  });

  it('takes a different data store as it is', () => {
    expect(
      decideRemoteReconcile({
        base: baseFor(),
        localUsers: [realEdited],
        remote: remote([makeUser({ name: 'Imported' })], 2, { storeId: 'store-B' }),
      })
    ).toBe('adopt');
  });

  it('keeps a Home Assistant backup restore instead of pushing over it', () => {
    const restored = [makeUser({ name: 'From backup' })];
    expect(decideRemoteReconcile({ base: baseFor(), localUsers: [real], remote: remote(restored, 35) })).toBe('adopt');
    // An older recovery marker inside the restored backup doesn't count
    expect(
      decideRemoteReconcile({
        base: baseFor(),
        localUsers: [real],
        remote: remote(restored, 35, { recoveredAt: '2026-12-01T00:00:00.000Z' }),
      })
    ).toBe('adopt');
  });

  it('re-applies only this device\'s unsent changes onto a restored copy', () => {
    expect(
      decideRemoteReconcile({ base: baseFor(), localUsers: [realEdited], remote: remote([makeUser()], 35) })
    ).toBe('merge');
  });

  it('pushes when the server restored its own backup after this device last synced', () => {
    expect(
      decideRemoteReconcile({
        base: baseFor(),
        localUsers: [real],
        remote: remote([makeUser({ name: 'older' })], 39, { recoveredAt: '2026-12-21T09:00:00.000Z' }),
      })
    ).toBe('push');
  });

  it('handles unsent changes against an unchanged or a newer server copy', () => {
    expect(decideRemoteReconcile({ base: baseFor(), localUsers: [realEdited], remote: remote([real], 40) })).toBe('push');
    expect(
      decideRemoteReconcile({ base: baseFor(), localUsers: [realEdited], remote: remote([makeUser({ name: 'B' })], 41) })
    ).toBe('merge');
    expect(decideRemoteReconcile({ base: baseFor(), localUsers: [real], remote: remote([real], 41) })).toBe('adopt');
  });

  it('counts a profile the user added to as real data, even while it still shows samples', () => {
    const sampleWithOwn = { ...sample, protocols: [makeProtocol({ id: 'mine' }), ...sample.protocols] };
    // On the server: not replaced by this device's copy
    expect(
      decideRemoteReconcile({ base: baseFor(), localUsers: [real], remote: remote([sampleWithOwn], 41) })
    ).toBe('adopt');
    // On this device: not replaced by a sample-only server copy
    expect(
      decideRemoteReconcile({ base: null, localUsers: [sampleWithOwn], remote: remote([sample], 1) })
    ).toBe('push');
  });

  it('does not mistake data stored with its keys in another order for unsent changes', () => {
    const skip = { id: 'p1|2026-12-20|0', protocolId: 'p1', dateKey: '2026-12-20', slotIndex: 0 };
    const createdAt = '2026-12-20T09:00:00.000Z';
    const asSaved = makeUser({ doseAdjustments: [{ ...skip, createdAt, kind: 'skipped' }] });
    const asReloaded = makeUser({ doseAdjustments: [{ ...skip, kind: 'skipped', createdAt }] });
    expect(JSON.stringify(asSaved)).not.toBe(JSON.stringify(asReloaded));
    expect(
      decideRemoteReconcile({ base: baseFor([asSaved]), localUsers: [asReloaded], remote: remote([real], 41) })
    ).toBe('adopt');
  });

  it('puts lost writes back only on a device that had seen them', () => {
    const recovered = { recoveredAt: '2026-12-21T09:00:00.000Z', recoveredRevision: 39 };
    const decide = (revision: number, baseRevision = 40) =>
      decideRemoteReconcile({
        base: baseFor([real], { revision: baseRevision }),
        localUsers: [real],
        remote: remote([makeUser({ name: 'other' })], revision, recovered),
      });
    expect(decide(39)).toBe('push'); // nobody has saved since the recovery
    expect(decide(40)).toBe('recover'); // another device has, reusing revision 40
    expect(decide(45)).toBe('recover');
    expect(decide(45, 38)).toBe('adopt'); // this device never saw the lost revision
  });

  it('merges onto different data that has the same revision number', () => {
    const other = remote([makeUser({ name: 'Restored, then edited' })], 40);
    expect(decideRemoteReconcile({ base: baseFor(), localUsers: [realEdited], remote: other })).toBe('merge');
    expect(decideRemoteReconcile({ base: baseFor(), localUsers: [real], remote: other })).toBe('adopt');
  });

  it('treats a sync record from before store IDs as the same store', () => {
    const legacyBase = baseFor([real], { storeId: undefined, serverUpdatedAt: undefined });
    expect(decideRemoteReconcile({ base: legacyBase, localUsers: [real], remote: remote([makeUser()], 35) })).toBe('adopt');
  });
});
