import { expect, type Browser, type BrowserContext, type Page, type Response } from '@playwright/test';

export interface ServerState {
  users: Array<{
    id: string;
    name: string;
    protocols: Array<{
      id: string;
      name: string;
      route: 'SubQ' | 'IM';
      active: boolean;
      [field: string]: unknown;
    }>;
    logs: Array<{
      id: string;
      notes?: string;
      scheduledDateKey?: string;
      slotIndex?: number;
      protocolId: string;
      siteId: string;
      unscheduled?: boolean;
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

const openContexts: BrowserContext[] = [];

/**
 * Closes every device opened with openDevice. Call from `test.afterEach` so app instances from
 * earlier tests don't keep running against the shared server.
 */
export async function closeDevices(): Promise<void> {
  await Promise.all(openContexts.splice(0).map((c) => c.close().catch(() => {})));
}

/** Reads the server state and seeds it first (with the real clock) if it is still empty. */
export async function seededServerState(browser: Browser): Promise<ServerState> {
  await ensureSeededWithRealClock(browser);
  const context = await browser.newContext();
  try {
    const res = await context.request.get('./api/state');
    expect(res.ok()).toBe(true);
    return (await res.json()) as ServerState;
  } finally {
    await context.close();
  }
}

/** Replaces the server state's users, as another device saving would. */
export async function putServerUsers(
  browser: Browser,
  users: ServerState['users'],
  baseRevision: number
): Promise<void> {
  const context = await browser.newContext();
  try {
    const res = await context.request.put('./api/state', { data: { users, baseRevision } });
    expect(res.ok()).toBe(true);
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
  const context = await browser.newContext();
  openContexts.push(context);
  const page = await context.newPage();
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

/**
 * A random day offset 100–3100 days ahead. Tests pin their clock to `futureDay(offset, …)` so
 * each run (including repeats and CI retries against the same server) starts from doses that
 * no earlier run has logged, skipped or deferred.
 */
export function freshDayOffset(): number {
  return 100 + Math.floor(Math.random() * 3000);
}

/** A local date `daysAhead` days from now at the given hour. */
export function futureDay(daysAhead: number, hour: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(hour, 0, 0, 0);
  return d;
}

/** Enters select mode on Today's Doses, where every dose still due today starts ticked. */
export async function startSelecting(page: Page): Promise<void> {
  await page.locator('#btn-select-doses').click();
  await expect(page.getByRole('region', { name: 'Selected doses' })).toBeVisible();
}

/** Select mode, then "Log N doses": leaves the confirm sheet open for site, time and notes. */
export async function startBatch(page: Page): Promise<void> {
  await startSelecting(page);
  await page.locator('#btn-review-batch').click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

/** A unique name or id, so repeated runs against the same server don't collide. */
export const rid = (prefix: string) => `${prefix}-${Math.floor(Math.random() * 1e9)}`;
export const shiftKey = (d: Date, days: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + days);
  return toLocalDateKey(x);
};

export type Rec = Record<string, unknown>;
export type UserRec = {
  protocols: Rec[];
  logs: Rec[];
  vialHistory: Rec[];
  inventory: Rec[];
  doseAdjustments: Rec[];
  name: string;
};

/** Adds a daily protocol (and its vial records / logs) to the server before a device opens. */
export async function addProtocol(
  browser: Browser,
  edit: (u: UserRec) => void
) {
  const state = await seededServerState(browser);
  const users = structuredClone(state.users) as unknown as UserRec[];
  edit(users[0]);
  await putServerUsers(browser, users as never, state.revision);
}

export const dailyProtocol = (id: string, name: string, extra: Rec = {}): Rec => ({
  id,
  name,
  doseAmount: 250,
  doseUnit: 'mcg',
  syringeUnits: 10,
  volumeMl: 0.1,
  syringeSize: 0.5,
  route: 'SubQ',
  frequencyType: 'daily',
  startDate: '2026-01-01',
  vialQuantityMg: 5,
  remainingMg: 5,
  bacWaterMl: 2,
  active: true,
  color: '#0d9488',
  ...extra,
});

/** What the server holds for one protocol. */
export const mine = async (page: Page, protocolId: string) => {
  const user = (await serverState(page)).users[0] as unknown as UserRec;
  return {
    protocol: user.protocols.find((p) => p.id === protocolId) as Rec,
    logs: user.logs.filter((l) => l.protocolId === protocolId),
    vials: user.vialHistory.filter((v) => v.protocolId === protocolId),
    adjustments: user.doseAdjustments.filter((a) => a.protocolId === protocolId),
    inventory: user.inventory,
  };
};

/** The dashboard card for a protocol (it has the New Vial, Log and Edit buttons). */
export const protocolCard = (page: Page, name: string) =>
  page
    .locator('div', { hasText: name })
    .filter({ has: page.getByRole('button', { name: 'New Vial' }) })
    .last();

/** A protocol's rows in Today's Doses. */
export const doseRow = (page: Page, name: string) =>
  page.locator('[data-slot-key]', { hasText: name });
