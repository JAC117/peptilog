import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeUser } from '../fixtures/factories';
import { startAddonServer, type RunningServer } from './serverHarness';

let server: RunningServer;

beforeAll(async () => {
  server = await startAddonServer();
});
afterAll(async () => {
  await server?.stop();
});

const putState = (body: unknown) =>
  fetch(`${server.baseUrl}/api/state`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('/api/state revisions', () => {
  it('starts empty, then increments the revision on each save', async () => {
    expect((await fetch(`${server.baseUrl}/api/state`)).status).toBe(404);

    const first = await putState({ users: [makeUser()], baseRevision: 0 });
    expect(first.status).toBe(200);
    expect(((await first.json()) as { revision: number }).revision).toBe(1);

    const second = await putState({ users: [makeUser({ name: 'B' })], baseRevision: 1 });
    expect(((await second.json()) as { revision: number }).revision).toBe(2);
  });

  it('answers a stale save with 409 and the current state (the client then merges)', async () => {
    const stale = await putState({ users: [makeUser({ name: 'stale' })], baseRevision: 1 });
    expect(stale.status).toBe(409);
    const body = (await stale.json()) as { state: { revision: number; users: { name: string }[] } };
    expect(body.state.revision).toBe(2);
    expect(body.state.users[0].name).toBe('B');
  });

  it('rejects an empty users array', async () => {
    const res = await putState({ users: [], baseRevision: 2 });
    expect(res.status).toBe(400);
  });

  it('returns 409 when baseRevision is omitted on existing state and 400 when invalid', async () => {
    const omitted = await putState({ users: [makeUser({ name: 'blind-overwrite' })] });
    expect(omitted.status).toBe(409);

    const invalid = await putState({ users: [makeUser()], baseRevision: -1 });
    expect(invalid.status).toBe(400);
  });

  it('does not treat leading double-slash paths as a protocol-relative host', async () => {
    const res = await fetch(`${server.baseUrl}//assets/missing-chunk.js`);
    expect(res.status).toBe(404);
  });
});
