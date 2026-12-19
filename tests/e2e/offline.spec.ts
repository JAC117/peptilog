import { expect, test, type Page } from '@playwright/test';
import {
  andWaitForSave,
  closeDevices,
  freshDayOffset,
  futureDay,
  isStateCall,
  openDevice,
  putServerUsers,
  seededServerState,
  serverState,
  startBatch,
} from './helpers';

/**
 * Sync when Home Assistant can't be reached: failed saves are kept, shown, retried, and merged
 * on the next launch rather than overwritten by the server's copy.
 */

test.afterEach(closeDevices);

const banner = (page: Page) => page.getByRole('status').filter({ hasText: 'Not synced to Home Assistant' });
const blockSaves = (page: Page) =>
  page.route('**/api/state', (route) =>
    route.request().method() === 'PUT' ? route.abort('internetdisconnected') : route.continue()
  );

async function logBatchWithNote(page: Page, note: string) {
  await startBatch(page);
  await page.locator('#batch-notes').fill(note);
  await page.locator('#btn-confirm-batch-log').click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

const logsWithNote = async (page: Page, note: string) =>
  (await serverState(page)).users.flatMap((u) => u.logs).filter((l) => l.notes === note).length;

test('a failed save shows a banner and is retried until it reaches Home Assistant', async ({
  browser,
}) => {
  const page = await openDevice(browser, futureDay(freshDayOffset(), 9));
  const note = `offline-${Date.now()}`;
  await blockSaves(page);

  await logBatchWithNote(page, note);
  await expect(banner(page)).toBeVisible();
  await expect(page.getByText('Not synced to Home Assistant yet: retrying')).toBeVisible();
  expect(await logsWithNote(page, note)).toBe(0);

  // "Retry now" makes another attempt straight away (still failing here)
  const attempt = page.waitForRequest(
    (r) => new URL(r.url()).pathname.endsWith('/api/state') && r.method() === 'PUT'
  );
  await page.locator('#btn-retry-sync').click();
  await attempt;
  await expect(banner(page)).toBeVisible();

  // Home Assistant is reachable again: the automatic retry gets the change through
  await page.unroute('**/api/state');
  const saved = page.waitForResponse(isStateCall('PUT', 200));
  await page.clock.fastForward('01:00');
  await saved;
  await expect(banner(page)).toBeHidden();
  await expect(page.getByText('Synced to Home Assistant (/data)')).toBeVisible();
  expect(await logsWithNote(page, note)).toBeGreaterThan(0);
});

test('changes that never reached the server survive closing the app and merge on the next launch', async ({
  browser,
}) => {
  const day = futureDay(freshDayOffset(), 9);
  const page = await openDevice(browser, day);
  const note = `unsent-${Date.now()}`;
  await blockSaves(page);
  await logBatchWithNote(page, note);
  await expect(banner(page)).toBeVisible();
  await page.close(); // the app is closed before Home Assistant is reachable again

  // Meanwhile another device saves a change of its own
  const state = await seededServerState(browser);
  const users = structuredClone(state.users);
  users[0].name = `${users[0].name.replace(/ \(remote.*\)$/, '')} (remote ${Date.now()})`;
  await putServerUsers(browser, users, state.revision);

  // Reopening the app on this device (same browser storage) keeps both changes
  const reopened = await page.context().newPage();
  await reopened.clock.install({ time: day });
  const merged = reopened.waitForResponse(isStateCall('PUT', 200));
  await reopened.goto('./');
  await merged;

  const final = await serverState(reopened);
  expect(final.users[0].name).toBe(users[0].name);
  expect(final.users.flatMap((u) => u.logs).filter((l) => l.notes === note).length).toBeGreaterThan(0);
  await expect(banner(reopened)).toBeHidden();
});

test('edits made while the app is still loading are kept', async ({ browser }) => {
  const day = futureDay(freshDayOffset(), 9);
  const page = await openDevice(browser, day);

  // Hold the server's response on the next launch, so the app is still loading
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/state', async (route) => {
    if (route.request().method() === 'GET') await gate;
    await route.continue();
  });
  await page.reload();

  // Skip a dose before the server copy has arrived
  const row = page.locator('[data-slot-status="pending"]').first();
  const slotKey = await row.getAttribute('data-slot-key');
  await row.getByRole('button', { name: /Skip or defer/ }).click();
  await page.locator('#btn-choose-skip').click();
  await page.getByRole('button', { name: 'Skip Dose' }).click();
  await expect(page.locator(`[data-slot-key="${slotKey}"]`)).toHaveAttribute('data-slot-status', 'skipped');

  // Another device saves meanwhile, then the held response arrives
  const state = await serverState(page);
  const users = structuredClone(state.users);
  users[0].name = `${users[0].name.replace(/ \(remote.*\)$/, '')} (remote ${Date.now()})`;
  await putServerUsers(browser, users, state.revision);
  await andWaitForSave(page, async () => {
    release();
  });
  await page.unroute('**/api/state');

  const final = await serverState(page);
  expect(final.users[0].name).toBe(users[0].name);
  expect(final.users.flatMap((u) => u.doseAdjustments ?? []).find((a) => a.id === slotKey)).toMatchObject({
    kind: 'skipped',
  });
  await expect(page.locator(`[data-slot-key="${slotKey}"]`)).toHaveAttribute('data-slot-status', 'skipped');
});
