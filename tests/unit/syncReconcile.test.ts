import { describe, expect, it } from 'vitest';
import type { SyncBase } from '../../src/utils/storage';
import { decideRemoteReconcile } from '../../src/utils/syncReconcile';
import { makeLog, makeUser } from '../fixtures/factories';

const real = makeUser({ name: 'Alex' });
const realEdited = makeUser({ name: 'Alex', logs: [makeLog('l0'), makeLog('new')] });
const sample = makeUser({ id: 'user-default', name: 'Primary User', isSampleData: true });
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

  it('treats a sync record from before store IDs as the same store', () => {
    const legacyBase = baseFor([real], { storeId: undefined, serverUpdatedAt: undefined });
    expect(decideRemoteReconcile({ base: legacyBase, localUsers: [real], remote: remote([makeUser()], 35) })).toBe('adopt');
  });
});
