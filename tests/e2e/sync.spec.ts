import { expect, test, type Page } from '@playwright/test';
import {
  closeDevices,
  freshDayOffset,
  futureDay,
  isStateCall,
  openDevice,
  serverState,
  startBatch,
  startSelecting,
  type ServerState,
} from './helpers';

/**
 * Multi-device sync against the real Home Assistant add-on server. Each browser context
 * plays a separate device sharing the add-on's /data state. Each test pins its own future day
 * so it has doses due to select, whatever ran before it.
 */

test.afterEach(closeDevices);

const logsWithNote = (state: ServerState, note: string) =>
  state.users.flatMap((u) => u.logs).filter((l) => l.notes === note).length;

async function submitBatch(page: Page, note: string, expectedSaveStatus = 200) {
  await startBatch(page);
  await page.locator('#batch-notes').fill(note);
  const saved = page.waitForResponse(isStateCall('PUT', expectedSaveStatus));
  await page.locator('#btn-confirm-batch-log').click();
  await saved;
}

test('the dose selection and confirm sheet keep in-progress edits when a background sync refresh arrives', async ({
  browser,
}) => {
  const device = await openDevice(browser, futureDay(freshDayOffset(), 9));
  const note = `kept-${Date.now()}`;

  // Untick one dose so the selection differs from the default, then open the sheet
  await startSelecting(device);
  await device.locator('label[data-slot-key]').last().locator('input[type=checkbox]').uncheck();
  const reviewLabel = await device.locator('#btn-review-batch').innerText();
  await device.locator('#btn-review-batch').click();
  await device.locator('#batch-notes').fill(note);

  // Another device renames the profile while the sheet is open
  const state = await serverState(device);
  const users = state.users.map((u, i) => (i === 0 ? { ...u, name: `${u.name} (remote)` } : u));
  const put = await device.request.put('./api/state', {
    data: { users, baseRevision: state.revision },
  });
  expect(put.ok()).toBe(true);

  // Returning focus to the tab pulls the newer revision
  const refreshed = device.waitForResponse(isStateCall('GET', 200));
  await device.evaluate(() => window.dispatchEvent(new Event('focus')));
  await refreshed;
  await expect(device.getByText('(remote)').first()).toBeVisible();

  // Neither the open sheet nor the selection behind it was reset
  await expect(device.locator('#batch-notes')).toHaveValue(note);
  await expect(device.locator('#btn-review-batch')).toHaveText(reviewLabel);
  await expect(device.locator('label[data-slot-key]').last().locator('input')).not.toBeChecked();

  const saved = device.waitForResponse(isStateCall('PUT', 200));
  await device.locator('#btn-confirm-batch-log').click();
  await saved;
  expect(logsWithNote(await serverState(device), note)).toBeGreaterThan(0);
});

test('a device with stale data merges its doses after a 409 instead of discarding them', async ({
  browser,
}) => {
  const day = futureDay(freshDayOffset(), 9);
  const deviceA = await openDevice(browser, day);
  const deviceB = await openDevice(browser, day);
  const noteA = `from-A-${Date.now()}`;
  const noteB = `from-B-${Date.now()}`;

  await submitBatch(deviceA, noteA);
  const afterA = await serverState(deviceA);
  const loggedByA = logsWithNote(afterA, noteA);
  expect(loggedByA).toBeGreaterThan(0);

  // Device B never refreshed, so its save is rejected first and then merged + retried
  const conflict = deviceB.waitForResponse(isStateCall('PUT', 409));
  await submitBatch(deviceB, noteB, 200);
  await conflict;

  const final = await serverState(deviceB);
  expect(final.revision).toBeGreaterThan(afterA.revision);
  expect(logsWithNote(final, noteA)).toBe(loggedByA);
  expect(logsWithNote(final, noteB)).toBeGreaterThan(0);
  expect(final.users[0].logs.length).toBe(
    afterA.users[0].logs.length + logsWithNote(final, noteB)
  );
});
