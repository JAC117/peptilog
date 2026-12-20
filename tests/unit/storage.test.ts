import { describe, expect, it } from 'vitest';
import { parseImportedJson, userFilenameSlug } from '../../src/utils/storage';
import { makeUser } from '../fixtures/factories';

describe('userFilenameSlug', () => {
  it.each([
    [undefined, ''],
    ['', ''],
    ['Jo Smith!', '-jo-smith'],
    ['  --Alex--  ', '-alex'],
    ['ü', ''],
  ])('%j -> %j', (input, expected) => {
    expect(userFilenameSlug(input)).toBe(expected);
  });

  it('always yields a name accepted by the add-on download endpoint', () => {
    const name = `pepilog${userFilenameSlug('Zoë & Co. (test)')}-logs-2026-12-16.csv`;
    expect(name).toMatch(/^[a-zA-Z0-9._-]{1,120}\.(json|csv|ics)$/);
  });
});

describe('importing dose adjustments', () => {
  const importUsers = (users: unknown[]) => {
    const result = parseImportedJson(JSON.stringify({ data: { users, activeUserId: 'u1' } }));
    if (!result.ok || result.data.kind !== 'multi') throw new Error('import failed');
    return result.data.users;
  };

  it('defaults missing skip/defer data for backups made before the feature', () => {
    const { doseAdjustments: _omit, ...legacy } = makeUser();
    void _omit;
    expect(importUsers([legacy])[0].doseAdjustments).toEqual([]);
  });

  it('keeps valid entries, rebuilds their ids, and drops malformed ones', () => {
    const [user] = importUsers([
      {
        ...makeUser(),
        doseAdjustments: [
          { id: 'tampered', protocolId: 'p1', dateKey: '2026-12-16', slotIndex: 0, kind: 'skipped', reason: '  Traveling ', createdAt: 'x' },
          { protocolId: 'p1', dateKey: '2026-12-17', slotIndex: 1, kind: 'deferred', deferredUntil: '2026-12-18T08:00:00.000Z', createdAt: 'x' },
          { protocolId: 'p1', dateKey: '2026-12-18', slotIndex: 0, kind: 'deferred' }, // no time
          { protocolId: 'p1', dateKey: 'yesterday', slotIndex: 0, kind: 'skipped' },
          { protocolId: 'p1', dateKey: '2026-12-19', slotIndex: -1, kind: 'skipped' },
          { protocolId: 'p1', dateKey: '2026-12-19', slotIndex: 0, kind: 'paused' },
          null,
        ],
      },
    ]);
    expect(user.doseAdjustments).toEqual([
      { id: 'p1|2026-12-16|0', protocolId: 'p1', dateKey: '2026-12-16', slotIndex: 0, kind: 'skipped', reason: 'Traveling', createdAt: 'x' },
      { id: 'p1|2026-12-17|1', protocolId: 'p1', dateKey: '2026-12-17', slotIndex: 1, kind: 'deferred', deferredUntil: '2026-12-18T08:00:00.000Z', createdAt: 'x' },
    ]);
  });

  it('drops null or non-object entries in imported logs, protocols, and disabledSites without throwing', () => {
    const [user] = importUsers([
      {
        ...makeUser(),
        protocols: [null, 'bad', makeUser().protocols[0]],
        logs: [null, 42, { id: 'l1', siteId: 123 }],
        disabledSites: [null, 99, 'abd-lu'],
      },
    ]);
    expect(user.protocols).toHaveLength(1);
    expect(user.logs).toEqual([{ id: 'l1', siteId: 'abd-lu' }]);
    expect(user.disabledSites).toEqual(['abd-lu']);
  });
});
