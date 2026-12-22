import { expect, test, type Page } from '@playwright/test';
import {
  andWaitForSave,
  closeDevices,
  freshDayOffset,
  futureDay,
  openDevice,
  serverState,
  toLocalDateKey,
} from './helpers';

/**
 * Skip / defer from the dashboard's Today's Doses checklist, saved to the real add-on server.
 * Each test pins the browser clock to its own future day so its doses start out pending.
 */

test.afterEach(closeDevices);

async function firstPendingRow(page: Page) {
  const row = page.locator('[data-slot-status="pending"]').first();
  await expect(row).toBeVisible();
  const slotKey = await row.getAttribute('data-slot-key');
  expect(slotKey).toBeTruthy();
  return { row, slotKey: slotKey!, byKey: page.locator(`[data-slot-key="${slotKey}"]`) };
}

async function adjustmentOnServer(page: Page, slotKey: string) {
  const state = await serverState(page);
  return state.users.flatMap((u) => u.doseAdjustments ?? []).find((a) => a.id === slotKey);
}

test('Skip opens a dialog to defer or skip; skipping records the reason and can be undone', async ({
  browser,
}) => {
  const page = await openDevice(browser, futureDay(freshDayOffset(), 10));
  const { row, slotKey, byKey } = await firstPendingRow(page);

  // The dialog offers both choices, and Escape dismisses it without changes
  await row.getByRole('button', { name: /Skip or defer/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Defer dose/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Skip dose/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(byKey).toHaveAttribute('data-slot-status', 'pending');

  // Skip with a reason
  await row.getByRole('button', { name: /Skip or defer/ }).click();
  await dialog.getByRole('button', { name: /Skip dose/ }).click();
  await dialog.getByRole('button', { name: 'Traveling' }).click();
  await andWaitForSave(page, () => dialog.getByRole('button', { name: 'Skip Dose' }).click());

  await expect(dialog).toBeHidden();
  await expect(byKey).toHaveAttribute('data-slot-status', 'skipped');
  await expect(byKey).toContainText('Skipped · Traveling');
  expect(await adjustmentOnServer(page, slotKey)).toMatchObject({
    kind: 'skipped',
    reason: 'Traveling',
  });

  // Undo returns the dose to pending and removes the record
  await andWaitForSave(page, () => byKey.getByRole('button', { name: /Undo skip/ }).click());
  await expect(byKey).toHaveAttribute('data-slot-status', 'pending');
  expect(await adjustmentOnServer(page, slotKey)).toBeUndefined();
});

test('deferring to tomorrow moves the dose to the next day, where logging it credits the original day', async ({
  browser,
}) => {
  const offset = freshDayOffset();
  const day = futureDay(offset, 10);
  const dayKey = toLocalDateKey(day);
  const page = await openDevice(browser, day);
  const { row, slotKey, byKey } = await firstPendingRow(page);

  await row.getByRole('button', { name: /Skip or defer/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Defer dose/ }).click();
  await dialog.getByRole('radio', { name: /^Tomorrow/ }).check();
  await andWaitForSave(page, () => dialog.getByRole('button', { name: 'Defer Dose' }).click());

  await expect(byKey).toHaveAttribute('data-slot-status', 'deferred-away');
  await expect(byKey).toContainText('Deferred to Tomorrow');
  const deferral = await adjustmentOnServer(page, slotKey);
  expect(deferral?.kind).toBe('deferred');
  expect(toLocalDateKey(new Date(deferral!.deferredUntil!))).toBe(toLocalDateKey(futureDay(offset + 1, 0)));

  // Next morning: the deferred dose is on the checklist, labelled as carried over
  await page.clock.setSystemTime(futureDay(offset + 1, 9));
  const rehydrated = page.waitForResponse((r) => r.url().endsWith('/api/state') && r.ok());
  await page.reload();
  await rehydrated;
  await expect(byKey).toHaveAttribute('data-slot-status', 'deferred');
  await expect(byKey).toContainText('from Yesterday');

  await byKey.getByRole('button', { name: 'Log Dose' }).click();
  await andWaitForSave(page, () => page.locator('form button[type=submit]').click());
  await expect(byKey).toHaveAttribute('data-slot-status', 'logged');

  const [protocolId, , slotIndex] = slotKey.split('|');
  const state = await serverState(page);
  const logged = state.users
    .flatMap((u) => u.logs)
    .find((l) => l.protocolId === protocolId && l.scheduledDateKey === dayKey);
  expect(logged?.slotIndex).toBe(Number(slotIndex));

  // History lists the deferred dose only under the day it was actually taken (offset + 1)
  const tomorrow = futureDay(offset + 1, 9);
  const tomorrowKey = toLocalDateKey(tomorrow);
  await page.getByRole('button', { name: 'History' }).first().click();
  await page.getByRole('button', { name: new RegExp(`^${tomorrow.getDate()}(\\D|$)`) }).click();
  await expect(page.getByText(/Clear day filter/)).toContainText(tomorrowKey);
  await expect(page.getByText('for Yesterday')).toBeVisible();

  if (day.getMonth() !== tomorrow.getMonth()) {
    await page.getByRole('button', { name: 'Previous month' }).click();
  }
  await page.getByRole('button', { name: new RegExp(`^${day.getDate()}(\\D|$)`) }).click();
  await expect(page.getByText(/Clear day filter/)).toContainText(dayKey);
  await expect(page.getByText('for Yesterday')).toBeHidden();
});
