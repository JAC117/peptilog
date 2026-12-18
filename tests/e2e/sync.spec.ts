import { expect, test, type Page } from '@playwright/test';
import { isStateCall, openDevice, serverState, type ServerState } from './helpers';

/**
 * Multi-device sync against the real Home Assistant add-on server. Each browser context
 * plays a separate device sharing the add-on's /data state.
 */

const logsWithNote = (state: ServerState, note: string) =>
  state.users.flatMap((u) => u.logs).filter((l) => l.notes === note).length;

async function submitBatch(page: Page, note: string, expectedSaveStatus = 200) {
  await page.locator('#btn-batch-log').click();
  await page.locator('#batch-notes').fill(note);
  const saved = page.waitForResponse(isStateCall('PUT', expectedSaveStatus));
  await page.locator('form button[type=submit]').click();
  await saved;
}

test('Log Multiple keeps in-progress edits when a background sync refresh arrives', async ({
  browser,
}) => {
  const device = await openDevice(browser);
  const note = `kept-${Date.now()}`;

  await device.locator('#btn-batch-log').click();
  await device.locator('#batch-notes').fill(note);

  // Another device renames the profile while the modal is open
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

  // The open form was not reset
  await expect(device.locator('#batch-notes')).toHaveValue(note);

  const saved = device.waitForResponse(isStateCall('PUT', 200));
  await device.locator('form button[type=submit]').click();
  await saved;
  expect(logsWithNote(await serverState(device), note)).toBeGreaterThan(0);
});

test('a device with stale data merges its doses after a 409 instead of discarding them', async ({
  browser,
}) => {
  const deviceA = await openDevice(browser);
  const deviceB = await openDevice(browser);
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
