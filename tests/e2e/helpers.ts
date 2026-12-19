import { expect, type Browser, type Page, type Response } from '@playwright/test';

export interface ServerState {
  users: Array<{
    id: string;
    name: string;
    protocols: Array<{ id: string; name: string; route: 'SubQ' | 'IM'; active: boolean }>;
    logs: Array<{
      id: string;
      notes?: string;
      scheduledDateKey?: string;
      slotIndex?: number;
      protocolId: string;
      siteId: string;
    }>;
    doseAdjustments?: Array<{
      id: string;
      kind: 'skipped' | 'deferred';
      reason?: string;
      deferredUntil?: string;
    }>;
  }>;
  revision: number;
}

export const isStateCall = (method: string, status?: number) => (r: Response) =>
  new URL(r.url()).pathname.endsWith('/api/state') &&
  r.request().method() === method &&
  (status === undefined || r.status() === status);

/**
 * The first device to open an empty server seeds it with sample data dated relative to that
 * browser's clock. Seed with the real clock so tests that pin a future day still find the
 * sample protocols running, whatever order the tests run in.
 */
async function ensureSeededWithRealClock(browser: Browser): Promise<void> {
  const context = await browser.newContext();
  try {
    const res = await context.request.get('./api/state');
    if (res.status() !== 404) return;
    const page = await context.newPage();
    const seeded = page.waitForResponse(isStateCall('PUT', 200));
    await page.goto('./');
    await seeded;
  } finally {
    await context.close();
  }
}

/**
 * Opens a fresh browser context (a separate "device") and waits until it has hydrated from
 * (or seeded) the add-on's server state. Pass `clockAt` to pin the browser's clock.
 */
export async function openDevice(browser: Browser, clockAt?: Date): Promise<Page> {
  if (clockAt) await ensureSeededWithRealClock(browser);
  const page = await (await browser.newContext()).newPage();
  if (clockAt) await page.clock.install({ time: clockAt });
  // First device seeds the server (PUT); later ones hydrate from it (GET 200)
  const hydrated = page.waitForResponse(
    (r) => isStateCall('GET', 200)(r) || isStateCall('PUT', 200)(r)
  );
  await page.goto('./');
  await hydrated;
  await expect(page.getByText('Synced to Home Assistant (/data)')).toBeVisible();
  return page;
}

export async function serverState(page: Page): Promise<ServerState> {
  const res = await page.request.get('./api/state');
  expect(res.ok()).toBe(true);
  return (await res.json()) as ServerState;
}

/** Runs an action and waits for the resulting successful save to the add-on. */
export async function andWaitForSave(page: Page, action: () => Promise<void>): Promise<void> {
  const saved = page.waitForResponse(isStateCall('PUT', 200));
  await action();
  await saved;
}

export function toLocalDateKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A local date `daysAhead` days from now at the given hour, so each test gets untouched doses. */
export function futureDay(daysAhead: number, hour: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(hour, 0, 0, 0);
  return d;
}
