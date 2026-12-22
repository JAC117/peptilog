import { expect, test, type Page } from '@playwright/test';
import { closeDevices, freshDayOffset, futureDay, openDevice, toLocalDateKey } from './helpers';

/**
 * A dashboard left open overnight (a Home Assistant panel, the Companion App) moves to the new
 * day, both at midnight and when the page is shown again, so selecting doses uses today.
 */

test.afterEach(closeDevices);

const dateHeading = (page: Page) =>
  page.getByRole('heading', { name: /Active Protocols/ }).locator('xpath=following-sibling::p');

async function expectChecklistFor(page: Page, day: Date) {
  const key = toLocalDateKey(day);
  const label = await page.evaluate(
    (iso) =>
      new Date(iso).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }),
    day.toISOString()
  );
  await expect(dateHeading(page)).toHaveText(label);
  // Every scheduled row belongs to that day (doses deferred in from earlier days aside)
  const keys = await page.locator('[data-slot-key]').evaluateAll((rows) =>
    rows.map((r) => r.getAttribute('data-slot-key') ?? '')
  );
  expect(keys.length).toBeGreaterThan(0);
  expect(keys.every((k) => k.split('|')[1] === key)).toBe(true);
}

test('the dashboard rolls over to the new day at midnight', async ({ browser }) => {
  const offset = freshDayOffset();
  const lateEvening = futureDay(offset, 23);
  lateEvening.setMinutes(59, 0, 0);
  const page = await openDevice(browser, lateEvening);
  await expectChecklistFor(page, lateEvening);

  await page.clock.fastForward('02:00'); // past midnight
  await expectChecklistFor(page, futureDay(offset + 1, 0));
});

test('reopening the app on a later day shows that day, and Select ticks its doses', async ({
  browser,
}) => {
  const offset = freshDayOffset();
  const day = futureDay(offset, 21);
  const page = await openDevice(browser, day);
  await expectChecklistFor(page, day);

  // The device sleeps overnight (timers don't run), then the app is shown again
  const nextMorning = futureDay(offset + 1, 8);
  await page.clock.setSystemTime(nextMorning);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expectChecklistFor(page, nextMorning);

  await page.locator('#btn-select-doses').click();
  const ticked = await page
    .locator('label[data-slot-key]')
    .filter({ has: page.locator('input:checked') })
    .evaluateAll((rows) => rows.map((r) => r.getAttribute('data-slot-key') ?? ''));
  expect(ticked.length).toBeGreaterThan(0);
  expect(ticked.every((k) => k.split('|')[1] === toLocalDateKey(nextMorning))).toBe(true);
});

test('upcoming scheduled doses appear on the dashboard and on future calendar days in History', async ({
  browser,
}) => {
  const offset = freshDayOffset();
  const day = futureDay(offset, 10);
  const tomorrow = futureDay(offset + 1, 10);
  const page = await openDevice(browser, day);

  const upcoming = page.locator('#upcoming-doses-section');
  await expect(upcoming).toBeVisible();
  await expect(upcoming).toContainText('Tomorrow');
  await expect(upcoming).toContainText('in next 7d');

  await upcoming.getByRole('button', { name: '14d', exact: true }).click();
  await expect(upcoming).toContainText('in next 14d');

  await page.locator('#btn-toggle-upcoming').click();
  await expect(page.locator('#btn-toggle-upcoming')).toHaveAttribute('aria-expanded', 'false');
  await expect(upcoming).not.toContainText('Tomorrow');

  await page.locator('#btn-toggle-upcoming').click();
  await expect(page.locator('#btn-toggle-upcoming')).toHaveAttribute('aria-expanded', 'true');
  await expect(upcoming).toContainText('Tomorrow');

  // Switch to History and inspect a future scheduled day on the calendar
  await page.getByRole('button', { name: 'History', exact: true }).click();
  if (tomorrow.getMonth() !== day.getMonth()) {
    await page.getByRole('button', { name: 'Next month' }).click();
  }

  const futureCell = page.locator('button', { hasText: /\d+ due/ }).first();
  await expect(futureCell).toBeVisible();
  await futureCell.click();

  const futurePanel = page.locator('#history-future-scheduled');
  await expect(futurePanel).toBeVisible();
  await expect(futurePanel).toContainText('Scheduled doses');
  await expect(futurePanel.locator('li').first()).toBeVisible();
});

