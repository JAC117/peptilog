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

/** Data checks: protocol form, single Log Dose dialog, profile switching, and Pull to Fridge. */

test.afterEach(closeDevices);

const uniqueName = (prefix: string) => `${prefix} ${Math.floor(Math.random() * 1e9)}`;

/** Adds a protocol (and optionally a second profile) to the server before a device opens. */
async function addToServer(
  browser: Parameters<typeof seededServerState>[0],
  edit: (users: Awaited<ReturnType<typeof seededServerState>>['users']) => void
) {
  const state = await seededServerState(browser);
  const users = structuredClone(state.users);
  edit(users);
  await putServerUsers(browser, users, state.revision);
}

test('the protocol form explains what is missing and refuses to save until it is fixed', async ({
  browser,
}) => {
  const page = await openDevice(browser, futureDay(freshDayOffset(), 9));
  const name = uniqueName('Form Test');
  await page.locator('#btn-new-protocol').click();
  await page.locator('#proto-name').fill(name);
  await page.locator('#proto-dose').fill('0');
  await page.locator('#proto-freq').selectOption('specific_days');
  const tickedDays = page.locator('form button[aria-pressed="true"]');
  while ((await tickedDays.count()) > 0) await tickedDays.first().click();
  await expect(page.getByText('Pick at least one day, or this protocol will never be scheduled.')).toBeVisible();

  await page.locator('#btn-submit-protocol').click();
  const errors = page.locator('#protocol-form-errors');
  await expect(errors).toContainText('Enter a dose above zero.');
  await expect(errors).toContainText('Pick at least one day of the week.');
  await expect(page.locator('#proto-name')).toBeVisible(); // still open, nothing saved

  await page.locator('#proto-dose').fill('250');
  await page.getByRole('button', { name: 'Wed', exact: true }).click();
  await expect(errors).toBeHidden();
  await andWaitForSave(page, () => page.locator('#btn-submit-protocol').click());
  const saved = (await serverState(page)).users.flatMap((u) => u.protocols).find((p) => p.name === name);
  expect(saved).toMatchObject({ frequencyType: 'specific_days', specificDays: [3], doseAmount: 250 });
});

test('Log Dose blocks a site that does not suit the route, and an invalid time', async ({ browser }) => {
  const imName = uniqueName('IM Daily');
  await addToServer(browser, (users) => {
    const template = users[0].protocols.find((p) => p.active)!;
    users[0].protocols.push({
      ...template,
      id: `e2e-im-${Math.floor(Math.random() * 1e9)}`,
      name: imName,
      route: 'IM',
      frequencyType: 'daily',
      startDate: '2026-01-01', // explicit: the template may be another test's future-dated protocol
      active: true,
    });
  });
  const page = await openDevice(browser, futureDay(freshDayOffset(), 9));

  await page.locator('[data-slot-key]', { hasText: imName }).getByRole('button', { name: 'Log Dose' }).click();
  const dialog = page.locator('form', { has: page.locator('#log-timestamp') });
  await expect(page.locator('#log-site')).not.toHaveValue(/^abd-/);
  await expect(page.locator('#log-site option[value="abd-lu"]')).toBeDisabled();

  // An abdomen zone picked on the body map is blocked with a way back
  await page.locator('#btn-site-mode-map').click();
  await page.getByRole('button', { name: 'Front', exact: true }).click();
  await page.locator('svg rect', { has: page.locator('title', { hasText: 'Left Upper Abdomen' }) }).click();
  await expect(page.getByRole('alert')).toContainText("Left Upper Abdomen can't be used for IM injections.");
  const submit = dialog.locator('button[type=submit]');
  await expect(submit).toBeDisabled();
  await page.getByRole('button', { name: /Use recommended/ }).click();
  await expect(submit).toBeEnabled();

  // A typo'd 5-digit year is accepted by the field but isn't a real time: it is rejected
  // instead of crashing on submit
  await page.locator('#log-timestamp').fill('20266-12-19T08:00');
  await expect(page.getByText('Enter a valid date and time.')).toBeVisible();
  await expect(submit).toBeDisabled();
  await page.locator('#log-timestamp').fill('2030-01-01T08:00');
  await expect(submit).toBeEnabled();
});

async function switchProfile(page: Page, name: string, { behindDialog = false } = {}) {
  if (behindDialog) {
    // A keyboard user can reach the header behind a dialog; click it the same way
    await page.locator('#btn-user-switcher').evaluate((el: HTMLElement) => el.click());
    await page.getByRole('button', { name: new RegExp(name) }).evaluate((el: HTMLElement) => el.click());
  } else {
    await page.locator('#btn-user-switcher').click();
    await page.getByRole('button', { name: new RegExp(name) }).click();
  }
}

test('switching profile closes open dose dialogs and resets select mode', async ({ browser }) => {
  const other = uniqueName('Second');
  await addToServer(browser, (users) => {
    users.push({ ...structuredClone(users[0]), id: `e2e-user-${Math.floor(Math.random() * 1e9)}`, name: other, logs: [], doseAdjustments: [] } as never);
  });
  const page = await openDevice(browser, futureDay(freshDayOffset(), 9));
  const firstName = (await serverState(page)).users[0].name;

  // Log Dose open, then the profile changes behind it: the dialog closes, nothing is logged
  const before = (await serverState(page)).users.find((u) => u.name === other)!.logs.length;
  await page.locator('[data-slot-status="pending"]').first().getByRole('button', { name: 'Log Dose' }).click();
  await expect(page.locator('#log-site')).toBeVisible();
  await switchProfile(page, other, { behindDialog: true });
  await expect(page.locator('#log-site')).toBeHidden();
  expect((await serverState(page)).users.find((u) => u.name === other)!.logs.length).toBe(before);

  // Select mode doesn't carry over to another profile
  await startSelecting(page);
  await switchProfile(page, firstName.slice(0, 12));
  await expect(page.getByRole('region', { name: 'Selected doses' })).toBeHidden();
  await expect(page.locator('#btn-select-doses')).toBeVisible();
});

test('a double tap on Pull 1 → Fridge confirm never pulls more vials than are stored', async ({ browser }) => {
  const name = uniqueName('Single Vial');
  await addToServer(browser, (users) => {
    const inventory = (users[0] as unknown as { inventory: Array<Record<string, unknown>> }).inventory;
    inventory.unshift({
      id: `e2e-inv-${Math.floor(Math.random() * 1e9)}`,
      name,
      form: 'lyophilized',
      location: 'freezer',
      quantity: 1,
      strengthAmount: 5,
      strengthUnit: 'mg',
      updatedAt: new Date().toISOString(),
    });
  });
  const page = await openDevice(browser, futureDay(freshDayOffset(), 9));
  await page.getByRole('button', { name: 'Storage' }).first().click();

  const card = page.locator('div', { hasText: name }).filter({ has: page.getByRole('button', { name: /Pull 1/ }) }).last();
  await card.getByRole('button', { name: /Pull 1/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();

  // Both taps land before React re-renders (a fast double tap)
  await andWaitForSave(page, () =>
    page.locator('#btn-confirm-reconstitute').evaluate((el: HTMLElement) => {
      el.click();
      el.click();
    })
  );

  const state = await serverState(page);
  const inventory = state.users.flatMap(
    (u) => (u as unknown as { inventory: Array<{ name: string; location: string; quantity: number; form: string }> }).inventory
  );
  const mine = inventory.filter((i) => i.name === name);
  expect(mine.filter((i) => i.location === 'fridge')).toHaveLength(1);
  expect(mine.find((i) => i.location === 'freezer')?.quantity).toBe(0);

  // Fresh single reconstituted fridge vial must NOT show "Low Stock (1 left)"
  const fridgeCard = page.locator('div', { hasText: name }).filter({ hasText: 'Reconstituted' }).last();
  await expect(fridgeCard).toBeVisible();
  await expect(fridgeCard).not.toContainText('Low Stock (1 left)');
});

test('reconstituting from a protocol links storage stock and records vial and protocol history', async ({ browser }) => {
  const compound = uniqueName('ReconLink');
  const protoId = `e2e-proto-${Math.floor(Math.random() * 1e9)}`;
  const invId = `e2e-inv-${Math.floor(Math.random() * 1e9)}`;
  const oldVialId = `e2e-vial-${Math.floor(Math.random() * 1e9)}`;
  const day = futureDay(freshDayOffset(), 9);
  const startDate = day.toISOString().slice(0, 10);

  await addToServer(browser, (users) => {
    const u = users[0] as unknown as {
      protocols: Array<Record<string, unknown>>;
      inventory: Array<Record<string, unknown>>;
      vialHistory: Array<Record<string, unknown>>;
    };
    u.protocols.unshift({
      id: protoId,
      name: compound,
      doseAmount: 250,
      doseUnit: 'mcg',
      syringeUnits: 10,
      volumeMl: 0.1,
      syringeSize: 0.5,
      route: 'SubQ',
      frequencyType: 'daily',
      startDate,
      vialQuantityMg: 5,
      remainingMg: 0.25,
      bacWaterMl: 2,
      reconstitutedDate: startDate,
      activeVialId: oldVialId,
      active: true,
      color: '#0d9488',
    });
    u.inventory.unshift({
      id: invId,
      name: `${compound} 5mg`,
      form: 'lyophilized',
      location: 'freezer',
      quantity: 2,
      strengthAmount: 5,
      strengthUnit: 'mg',
      batchNumber: 'LOT-42',
      updatedAt: new Date().toISOString(),
    });
    u.vialHistory = [
      {
        id: oldVialId,
        protocolId: protoId,
        protocolName: compound,
        vialQuantityMg: 5,
        bacWaterMl: 2,
        concentrationMgPerMl: 2.5,
        reconstitutedDate: startDate,
        reconstitutedAt: day.toISOString(),
      },
      ...(u.vialHistory ?? []),
    ];
  });

  const page = await openDevice(browser, day);
  const card = page
    .locator('div', { hasText: compound })
    .filter({ has: page.getByRole('button', { name: 'New Vial' }) })
    .last();
  await expect(card).toContainText('2 backup vials in Storage');
  await card.getByRole('button', { name: 'New Vial' }).click();

  await expect(page.getByRole('dialog')).toBeVisible();
  await page.locator('#recon-bac-ml').fill('2.5');
  await expect(page.getByRole('dialog')).toContainText('12.5 IU');

  await andWaitForSave(page, () => page.locator('#btn-confirm-reconstitute').click());

  const user = (await serverState(page)).users[0] as unknown as {
    protocols: Array<{ id: string; remainingMg: number; bacWaterMl: number; syringeUnits: number; activeVialId: string; activeBatchNumber?: string }>;
    inventory: Array<{ id: string; form: string; quantity: number; protocolId?: string; status?: string }>;
    vialHistory: Array<{ id: string; protocolId?: string; endedAt?: string; endReason?: string; batchNumber?: string }>;
    protocolHistory: Array<{ protocolId: string; type: string }>;
  };
  const updatedProto = user.protocols.find((p) => p.id === protoId)!;
  expect(updatedProto.remainingMg).toBe(5);
  expect(updatedProto.bacWaterMl).toBe(2.5);
  expect(updatedProto.syringeUnits).toBe(12.5);
  expect(updatedProto.activeBatchNumber).toBe('LOT-42');
  expect(updatedProto.activeVialId).not.toBe(oldVialId);

  expect(user.inventory.find((i) => i.id === invId)?.quantity).toBe(1);
  expect(user.inventory.some((i) => i.form === 'reconstituted' && i.protocolId === protoId && i.status === 'active')).toBe(true);

  const oldVial = user.vialHistory.find((v) => v.id === oldVialId)!;
  expect(oldVial.endedAt).toBeTruthy();
  const newVial = user.vialHistory.find((v) => v.id === updatedProto.activeVialId)!;
  expect(newVial.batchNumber).toBe('LOT-42');
  expect(user.protocolHistory.some((e) => e.protocolId === protoId && e.type === 'vial_reconstituted')).toBe(true);
});

test('deleting a protocol supports Undo toast and restoring from History → Protocols', async ({ browser }) => {
  const name = uniqueName('UndoProto');
  const protoId = `e2e-del-${Math.floor(Math.random() * 1e9)}`;
  const day = futureDay(freshDayOffset(), 9);
  const startDate = day.toISOString().slice(0, 10);

  await addToServer(browser, (users) => {
    const u = users[0] as unknown as {
      protocols: Array<Record<string, unknown>>;
    };
    u.protocols.unshift({
      id: protoId,
      name,
      doseAmount: 250,
      doseUnit: 'mcg',
      syringeUnits: 10,
      volumeMl: 0.1,
      syringeSize: 0.5,
      route: 'SubQ',
      frequencyType: 'daily',
      startDate,
      vialQuantityMg: 5,
      remainingMg: 5,
      bacWaterMl: 2,
      reconstitutedDate: startDate,
      active: true,
      color: '#0284c7',
    });
  });

  const page = await openDevice(browser, day);
  const deleteBtn = () =>
    page
      .locator('div', { hasText: name })
      .filter({ has: page.getByTitle('Delete protocol') })
      .last()
      .getByTitle('Delete protocol');

  // 1) Delete and undo via toast (restores active)
  await andWaitForSave(page, () => deleteBtn().click());
  await expect(page.locator('#btn-undo-delete-protocol')).toBeVisible();
  await andWaitForSave(page, () => page.locator('#btn-undo-delete-protocol').click());
  await expect(deleteBtn()).toBeVisible();

  // 2) Delete again and restore from History → Protocols → Recently Deleted
  await andWaitForSave(page, () => deleteBtn().click());
  await page.getByRole('button', { name: 'History' }).first().click();
  await page.locator('#history-tab-protocols').click();
  await expect(page.getByText(name).first()).toBeVisible();
  await andWaitForSave(page, () => page.getByRole('button', { name: 'Restore Active' }).first().click());

  const restored = (await serverState(page)).users[0].protocols.find((p) => p.id === protoId) as {
    active: boolean;
    deletedAt?: string;
  };
  expect(restored.active).toBe(true);
  expect(restored.deletedAt).toBeUndefined();
});
