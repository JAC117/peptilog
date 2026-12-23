import { expect, test, type Page } from '@playwright/test';
import {
  andWaitForSave,
  closeDevices,
  freshDayOffset,
  futureDay,
  openDevice,
  putServerUsers,
  seededServerState,
  serverState,
  startSelecting,
} from './helpers';

/**
 * Logging several doses together: pick them on the Today's Doses checklist, then confirm one
 * shared injection site, time and notes. Each test pins the browser clock to its own future
 * day so its doses start out pending.
 */

test.afterEach(closeDevices);

const dueCheckboxes = (page: Page) => page.locator('label[data-slot-key] input[type=checkbox]');
const reviewButton = (page: Page) => page.locator('#btn-review-batch');

async function logsWithNote(page: Page, note: string) {
  return (await serverState(page)).users.flatMap((u) => u.logs).filter((l) => l.notes === note);
}

test('Select ticks every due dose; the ticked ones are logged at one site, the rest stay pending', async ({
  browser,
}) => {
  const page = await openDevice(browser, futureDay(freshDayOffset(), 9));
  const note = `same-site-${Date.now()}`;

  await startSelecting(page);
  const due = await dueCheckboxes(page).count();
  expect(due).toBeGreaterThanOrEqual(2);
  await expect(dueCheckboxes(page)).toHaveCount(due);
  for (const box of await dueCheckboxes(page).all()) await expect(box).toBeChecked();
  await expect(reviewButton(page)).toHaveText(`Log ${due} doses`);

  // Untick the last due dose by clicking its row
  const lastRow = page.locator('label[data-slot-key]').last();
  const skippedKey = await lastRow.getAttribute('data-slot-key');
  await lastRow.locator('input[type=checkbox]').uncheck();
  const logged = due - 1;
  await expect(reviewButton(page)).toHaveText(`Log ${logged} ${logged === 1 ? 'dose' : 'doses'}`);

  await reviewButton(page).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.locator('[data-batch-item]')).toHaveCount(logged);
  await sheet.locator('#batch-site').selectOption('glute-r');
  await sheet.locator('#batch-notes').fill(note);
  await andWaitForSave(page, () => sheet.locator('#btn-confirm-batch-log').click());

  await expect(sheet).toBeHidden();
  await expect(page.locator('#btn-select-doses')).toBeVisible();
  await expect(page.locator(`[data-slot-key="${skippedKey}"]`)).toHaveAttribute(
    'data-slot-status',
    'pending'
  );
  const logs = await logsWithNote(page, note);
  expect(logs).toHaveLength(logged);
  expect(new Set(logs.map((l) => l.siteId))).toEqual(new Set(['glute-r']));
});

test('Back keeps the selection; Cancel and Escape leave select mode without logging', async ({
  browser,
}) => {
  const page = await openDevice(browser, futureDay(freshDayOffset(), 9));
  const before = (await serverState(page)).users.flatMap((u) => u.logs).length;

  await startSelecting(page);
  await page.locator('label[data-slot-key]').first().locator('input[type=checkbox]').uncheck();
  const label = await reviewButton(page).innerText();

  await reviewButton(page).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(reviewButton(page)).toHaveText(label);
  await expect(page.locator('label[data-slot-key]').first().locator('input')).not.toBeChecked();

  await page.locator('#btn-cancel-select').click();
  await expect(page.getByRole('region', { name: 'Selected doses' })).toBeHidden();
  await expect(page.locator('#btn-select-doses')).toBeVisible();

  await startSelecting(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Selected doses' })).toBeHidden();

  expect((await serverState(page)).users.flatMap((u) => u.logs)).toHaveLength(before);
});

test('extra doses come from "Add extra dose", are never preticked, and never count as a scheduled dose', async ({
  browser,
}) => {
  const page = await openDevice(browser, futureDay(freshDayOffset(), 9));
  const note = `extra-${Date.now()}`;
  const dueBefore = await page.locator('[data-slot-status="pending"]').evaluateAll((rows) =>
    rows.map((r) => r.getAttribute('data-slot-key'))
  );
  expect(dueBefore.length).toBeGreaterThan(0);
  const completedBefore = (await page.getByText(/^\d+\/\d+ completed$/).innerText()).trim();

  await startSelecting(page);
  await expect(page.locator('[data-extra-protocol]')).toHaveCount(0);
  await page.locator('#btn-select-all').click(); // "Select none"
  await expect(reviewButton(page)).toBeDisabled();

  await page.locator('#btn-add-extra-dose').click();
  const menu = page.getByRole('group', { name: 'Add an unscheduled dose' });
  await menu.getByRole('button').first().click();
  const extraRow = page.locator('[data-extra-protocol]');
  await expect(extraRow).toHaveCount(1);
  await expect(extraRow.locator('input[type=checkbox]')).toBeChecked();
  const protocolId = await extraRow.getAttribute('data-extra-protocol');
  await expect(reviewButton(page)).toHaveText('Log 1 dose');

  await reviewButton(page).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.locator('[data-batch-item]')).toContainText('Extra dose');
  await sheet.locator('#batch-notes').fill(note);
  await andWaitForSave(page, () => sheet.locator('#btn-confirm-batch-log').click());

  const [log] = await logsWithNote(page, note);
  expect(log.protocolId).toBe(protocolId);
  expect(log.slotIndex).toBeUndefined();
  expect(log.unscheduled).toBe(true);

  // Every scheduled dose that was due is still due: the extra didn't fill one of them
  for (const key of dueBefore) {
    await expect(page.locator(`[data-slot-key="${key}"]`)).toHaveAttribute(
      'data-slot-status',
      'pending'
    );
  }

  // The extra dose is listed in Today's Doses as logged, without changing the completed count
  await expect(
    page.locator('[data-slot-status="logged"]', { hasText: 'Extra dose' })
  ).toHaveCount(1);
  await expect(page.getByText(completedBefore, { exact: true })).toBeVisible();
});

test('the confirm sheet takes focus and the checklist behind it is inert until Back', async ({
  browser,
}) => {
  const page = await openDevice(browser, futureDay(freshDayOffset(), 9));
  await startSelecting(page);
  await reviewButton(page).focus();
  await reviewButton(page).press('Enter');

  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))))
    .toBe(true);

  // Background selection controls can't be reached, so the selection can't change underneath
  for (const id of ['#btn-add-extra-dose', '#btn-review-batch', '#btn-select-all']) {
    expect(
      await page.locator(id).evaluate((el) => Boolean(el.closest('[inert]'))),
      `${id} should be inert`
    ).toBe(true);
  }
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+Tab');
  await expect(sheet).toBeVisible();
  await expect(
    page.evaluate(() => document.activeElement?.closest('[inert]') === null)
  ).resolves.toBe(true);

  // Back returns focus to the "Log N doses" button, now interactive again
  await sheet.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(reviewButton(page)).toBeFocused();
  expect(await reviewButton(page).evaluate((el) => Boolean(el.closest('[inert]')))).toBe(false);
});

test('a mixed SubQ + IM batch only allows a site that suits both routes', async ({ browser }) => {
  // Another device adds an IM protocol (its own, so no shared sample protocol is changed)
  const state = await seededServerState(browser);
  const users = structuredClone(state.users);
  const template = users[0].protocols.find((p) => p.active && p.route === 'SubQ');
  expect(template).toBeTruthy();
  const imProtocol = {
    ...template!,
    id: `e2e-im-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    name: `IM Test ${Math.floor(Math.random() * 1e6)}`,
    route: 'IM' as const,
  };
  users[0].protocols.push(imProtocol);
  await putServerUsers(browser, users, state.revision);

  const page = await openDevice(browser, futureDay(freshDayOffset(), 9));

  // One SubQ dose from the checklist plus an extra dose of the IM protocol
  await startSelecting(page);
  await page.locator('#btn-select-all').click(); // "Select none"
  await page
    .locator('label[data-slot-key]')
    .filter({ hasText: 'SubQ' })
    .first()
    .locator('input[type=checkbox]')
    .check();
  await page.locator('#btn-add-extra-dose').click();
  await page
    .getByRole('group', { name: 'Add an unscheduled dose' })
    .getByRole('button', { name: new RegExp(imProtocol.name) })
    .click();
  await reviewButton(page).click();
  const sheet = page.getByRole('dialog');

  // The default recommendation suits both routes, and abdomen sites are unavailable
  await expect(sheet.locator('#batch-site')).not.toHaveValue(/^abd-/);
  await expect(sheet.locator('#batch-site option[value="abd-lu"]')).toBeDisabled();

  // Picking an abdomen zone on the body map blocks logging with an explanation
  await sheet.locator('#btn-batch-site-map').click();
  // The map opens on the side of the current site (glutes are on the back)
  await sheet.getByRole('button', { name: 'Front', exact: true }).click();
  await sheet
    .locator('svg rect', { has: page.locator('title', { hasText: 'Left Upper Abdomen' }) })
    .click();
  await expect(sheet.getByRole('alert')).toContainText(
    "Left Upper Abdomen can't be used for IM doses"
  );
  await expect(sheet.locator('#btn-confirm-batch-log')).toBeDisabled();

  // Going back to the recommendation unblocks it
  await sheet.getByRole('button', { name: /Use recommended/ }).click();
  await expect(sheet.getByRole('alert')).toHaveCount(0);
  await expect(sheet.locator('#btn-confirm-batch-log')).toBeEnabled();
});
