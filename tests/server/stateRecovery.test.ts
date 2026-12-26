import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeUser } from '../fixtures/factories';
import { startAddonServer, type RunningServer } from './serverHarness';

let server: RunningServer | undefined;
afterEach(async () => {
  await server?.stop();
  server = undefined;
});

const stateFile = (s: RunningServer) => path.join(s.dataDir, 'peptilog-state.json');
const backupFile = (s: RunningServer) => `${stateFile(s)}.bak`;
const putState = (s: RunningServer, body: unknown) =>
  fetch(`${s.baseUrl}/api/state`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('/api/state durability and recovery', () => {
  it('keeps the previous good state as a backup on each save', async () => {
    server = await startAddonServer();
    await putState(server, { users: [makeUser({ name: 'first' })], baseRevision: 0 });
    expect(fs.existsSync(backupFile(server))).toBe(false);

    await putState(server, { users: [makeUser({ name: 'second' })], baseRevision: 1 });
    const backup = JSON.parse(fs.readFileSync(backupFile(server), 'utf-8'));
    expect(backup).toMatchObject({ revision: 1, users: [{ name: 'first' }] });
    expect(fs.readdirSync(server.dataDir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('restores the backup when the state file is damaged, keeping the damaged copy', async () => {
    server = await startAddonServer();
    await putState(server, { users: [makeUser({ name: 'first' })], baseRevision: 0 });
    await putState(server, { users: [makeUser({ name: 'second' })], baseRevision: 1 });
    fs.writeFileSync(stateFile(server), '{"users": [ {"truncated'); // e.g. a power cut mid-write

    const res = await fetch(`${server.baseUrl}/api/state`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ revision: 1, users: [{ name: 'first' }] });
    expect(fs.readdirSync(server.dataDir).some((f) => f.includes('.corrupt-'))).toBe(true);

    // Saving works again, continuing from the restored revision
    const put = await putState(server, { users: [makeUser({ name: 'third' })], baseRevision: 1 });
    expect(put.status).toBe(200);
    expect(((await put.json()) as { revision: number }).revision).toBe(2);
  });

  it('reads as empty when neither the state nor a backup is usable, so a device can re-save', async () => {
    server = await startAddonServer();
    fs.writeFileSync(stateFile(server), 'not json');

    const res = await fetch(`${server.baseUrl}/api/state`);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ revision: 0 });

    const put = await putState(server, { users: [makeUser()], baseRevision: 0 });
    expect(put.status).toBe(200);
    expect((await fetch(`${server.baseUrl}/api/state`)).status).toBe(200);
  });

  it('treats a state file without a users array as damaged', async () => {
    server = await startAddonServer();
    fs.writeFileSync(stateFile(server), JSON.stringify({ revision: 3 }));
    expect((await fetch(`${server.baseUrl}/api/state`)).status).toBe(404);
    expect(fs.readdirSync(server.dataDir).some((f) => f.includes('.corrupt-'))).toBe(true);
  });

  it('gives a new data store an ID and keeps it on every save', async () => {
    server = await startAddonServer();
    const first = await (await putState(server, { users: [makeUser()], baseRevision: 0 })).json();
    expect(first.storeId).toMatch(/^[0-9a-f-]{36}$/);
    const second = await (await putState(server, { users: [makeUser({ name: 'B' })], baseRevision: 1 })).json();
    expect(second.storeId).toBe(first.storeId);
    const current = await (await fetch(`${server.baseUrl}/api/state`)).json();
    expect(current).toMatchObject({ storeId: first.storeId, revision: 2 });
    expect(current.recoveredAt).toBeUndefined();
  });

  it('marks state it restored from its own backup, keeping the store ID', async () => {
    server = await startAddonServer();
    const { storeId } = await (await putState(server, { users: [makeUser()], baseRevision: 0 })).json();
    await putState(server, { users: [makeUser({ name: 'second' })], baseRevision: 1 });
    fs.writeFileSync(stateFile(server), '{"truncated');

    const before = Date.now();
    const restored = await (await fetch(`${server.baseUrl}/api/state`)).json();
    expect(restored).toMatchObject({ revision: 1, storeId });
    expect(Date.parse(restored.recoveredAt)).toBeGreaterThanOrEqual(before - 1000);
    expect(restored.recoveredRevision).toBe(1);

    // The marker stays with later saves, so a device that synced before the damage can tell
    const next = await (await putState(server, { users: [makeUser()], baseRevision: 1 })).json();
    expect(next.storeId).toBe(storeId);
    const after = await (await fetch(`${server.baseUrl}/api/state`)).json();
    expect(after.recoveredAt).toBe(restored.recoveredAt);
    expect(after).toMatchObject({ revision: 2, recoveredRevision: 1 });

    // Once a device that saw the lost writes puts them back with clearRecovery, the marker clears
    expect((await putState(server, { users: [makeUser()], baseRevision: 2, clearRecovery: 'yes' })).status).toBe(400);
    const cleared = await putState(server, { users: [makeUser({ name: 'recovered' })], baseRevision: 2, clearRecovery: true });
    expect(cleared.status).toBe(200);
    const finalState = await (await fetch(`${server.baseUrl}/api/state`)).json();
    expect(finalState.recoveredAt).toBeUndefined();
    expect(finalState.recoveredRevision).toBeUndefined();
  });

  it('refuses a save based on different data that had the same revision number', async () => {
    server = await startAddonServer();
    await putState(server, { users: [makeUser({ name: 'first' })], baseRevision: 0 });
    const backedUp = fs.readFileSync(stateFile(server));
    const seen = await (await putState(server, { users: [makeUser({ name: 'second' })], baseRevision: 1 })).json();

    // A backup is restored, then another device saves: revision 2 again, with other data
    fs.writeFileSync(stateFile(server), backedUp);
    await new Promise((r) => setTimeout(r, 5));
    const other = await (await putState(server, { users: [makeUser({ name: 'other' })], baseRevision: 1 })).json();
    expect(other.revision).toBe(seen.revision);

    const stale = { users: [makeUser({ name: 'stale' })], baseRevision: 2 };
    const refused = await putState(server, { ...stale, baseUpdatedAt: seen.updatedAt });
    expect(refused.status).toBe(409);
    expect((await refused.json()).state).toMatchObject({ revision: 2, users: [{ name: 'other' }] });

    expect((await putState(server, { ...stale, baseUpdatedAt: 5 })).status).toBe(400);
    expect((await putState(server, { ...stale, baseUpdatedAt: other.updatedAt })).status).toBe(200);
  });
});

