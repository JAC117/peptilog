import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startAddonServer, type RunningServer } from './serverHarness';

let server: RunningServer;

beforeAll(async () => {
  server = await startAddonServer();
});
afterAll(async () => {
  await server?.stop();
});

async function createDownload(body: Record<string, unknown>) {
  return fetch(`${server.baseUrl}/api/download`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function createToken(content = 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n'): Promise<string> {
  const res = await createDownload({
    filename: 'pepilog-schedule-2026-12-16.ics',
    mimeType: 'text/calendar;charset=utf-8',
    content,
  });
  expect(res.status).toBe(200);
  const { token } = (await res.json()) as { token: string };
  expect(token).toMatch(/^[a-f0-9]{48}$/);
  return token;
}

describe('POST /api/download', () => {
  it('rejects unsafe filenames', async () => {
    for (const filename of ['../etc/passwd.json', 'a b.csv', 'x.html', 'quote".ics', '']) {
      const res = await createDownload({ filename, mimeType: 'text/csv', content: 'a' });
      expect(res.status, filename).toBe(400);
    }
  });

  it('rejects MIME types outside the export allowlist', async () => {
    const res = await createDownload({ filename: 'a.json', mimeType: 'text/html', content: '<b>' });
    expect(res.status).toBe(400);
  });

  it('rejects malformed JSON and non-POST methods', async () => {
    const bad = await fetch(`${server.baseUrl}/api/download`, { method: 'POST', body: '{nope' });
    expect(bad.status).toBe(400);
    const get = await fetch(`${server.baseUrl}/api/download`);
    expect(get.status).toBe(405);
  });
});

describe('GET /api/download/:token', () => {
  it('serves the export as a no-store attachment with the normalized MIME type', async () => {
    const token = await createToken('BEGIN:VCALENDAR');
    const res = await fetch(`${server.baseUrl}/api/download/${token}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="pepilog-schedule-2026-12-16.ics"'
    );
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await res.text()).toBe('BEGIN:VCALENDAR');
  });

  it('allows at most 3 GETs per token, and HEAD does not count', async () => {
    const token = await createToken();
    const url = `${server.baseUrl}/api/download/${token}`;

    expect((await fetch(url, { method: 'HEAD' })).status).toBe(200);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await fetch(url)).status);
    }
    expect(statuses).toEqual([200, 200, 200, 404]);
  });

  it('returns 404 for unknown or malformed tokens', async () => {
    expect((await fetch(`${server.baseUrl}/api/download/${'0'.repeat(48)}`)).status).toBe(404);
    expect((await fetch(`${server.baseUrl}/api/download/not-a-token`)).status).toBe(404);
  });
});
