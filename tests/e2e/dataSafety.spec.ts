import { expect, test, type Page } from '@playwright/test';
import {
  addProtocol,
  andWaitForSave,
  closeDevices,
  dailyProtocol,
  doseRow,
  freshDayOffset,
  futureDay,
  isStateCall,
  mine,
  openDevice,
  protocolCard,
  rid,
  shiftKey,
} from './helpers';

/** Data stays right when several devices, reloads, restores or sample data are involved. */

test.afterEach(closeDevices);

const refocus = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const submitDose = (page: Page) =>
  page.locator('form', { has: page.locator('#log-timestamp') }).locator('button[type=submit]').click();
const skipDose = async (page: Page, name: string) => {
  await doseRow(page, name).getByRole('button', { name: /Skip or defer/ }).click();
  await page.locator('#btn-choose-skip').click();
  await andWaitForSave(page, () => page.locator('[role=dialog] button[type=submit]').click());
};
const stateOf = async (page: Page) => (await page.request.get('./api/state')).json();

test('new vials of different sizes on two devices leave a draw that matches the kept vial', async ({
  browser,
}) => {
  const [id, name] = [rid('p'), rid('TwoVials')];
  await addProtocol(browser, (u) =>
    u.protocols.unshift(dailyProtocol(id, name, { activeVialId: 'v0', reconstitutedDate: '2026-01-01' }))
  );
  const day = futureDay(freshDayOffset(), 10);
  const phone = await openDevice(browser, day);
  const tablet = await openDevice(browser, day);

  await protocolCard(tablet, name).getByRole('button', { name: 'New Vial' }).click();
  await tablet.locator('#recon-vial-mg').fill('10');
  await andWaitForSave(tablet, () => tablet.locator('#btn-confirm-reconstitute').click());

  // The phone hasn't refreshed: it records its own 5 mg vial, which is the one that's kept
  await protocolCard(phone, name).getByRole('button', { name: 'New Vial' }).click();
  await andWaitForSave(phone, () => phone.locator('#btn-confirm-reconstitute').click());

  const { protocol, vials } = await mine(phone, id);
  const kept = vials.find((v) => v.id === protocol.activeVialId);
  expect(kept).toMatchObject({ vialQuantityMg: 5, bacWaterMl: 2 });
  expect(protocol).toMatchObject({ vialQuantityMg: 5, bacWaterMl: 2, syringeUnits: 10, volumeMl: 0.1 });
  await expect(protocolCard(phone, name)).toContainText('10 IU (0.1 mL)');
});

test('Clear Sample Data keeps what the user added', async ({ browser }) => {
  // A browser without the add-on: a first-time user looking at the sample data
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, body: 'none' }));
  await page.goto('./');
  await page.locator('#btn-new-protocol').click();
  await page.locator('#proto-name').fill('My own protocol');
  await page.locator('#btn-submit-protocol').click();
  await expect(protocolCard(page, 'BPC-157')).toBeVisible();

  await page.locator('#btn-clear-sample-data').click();
  await expect(page.locator('#btn-clear-sample-data')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['My own protocol']);
  await context.close();
});

test('a skip undone on another device stays undone after a reload', async ({ browser }) => {
  const [id, name] = [rid('p'), rid('UndoSkip')];
  await addProtocol(browser, (u) => u.protocols.unshift(dailyProtocol(id, name, { reconstitutedDate: '2026-01-01' })));
  const day = futureDay(freshDayOffset(), 10);
  const phone = await openDevice(browser, day);
  await skipDose(phone, name);

  const tablet = await openDevice(browser, day);
  await andWaitForSave(tablet, () =>
    doseRow(tablet, name).getByRole('button', { name: /Undo skip/ }).click()
  );

  const reloaded = phone.waitForResponse(isStateCall('GET', 200));
  await phone.reload();
  await reloaded;
  await expect(doseRow(phone, name)).toHaveAttribute('data-slot-status', 'pending');
  await phone.waitForTimeout(500); // longer than the save delay
  expect((await mine(phone, id)).adjustments).toEqual([]);
});

test('a deferred dose that is then skipped stays listed after a reload, and undo restores the deferral', async ({
  browser,
}) => {
  const day = futureDay(freshDayOffset(), 10);
  const [id, name] = [rid('p'), rid('DeferSkip')];
  const yesterday = shiftKey(day, -1);
  await addProtocol(browser, (u) => {
    // Scheduled only on yesterday's weekday, and deferred from then to this morning
    u.protocols.unshift(
      dailyProtocol(id, name, {
        reconstitutedDate: '2026-01-01',
        frequencyType: 'specific_days',
        specificDays: [new Date(`${yesterday}T12:00`).getDay()],
      })
    );
    u.doseAdjustments.push({
      id: `${id}|${yesterday}|0`,
      protocolId: id,
      dateKey: yesterday,
      slotIndex: 0,
      kind: 'deferred',
      deferredUntil: day.toISOString(),
      createdAt: day.toISOString(),
    });
  });
  const page = await openDevice(browser, day);
  await skipDose(page, name);

  const reloaded = page.waitForResponse(isStateCall('GET', 200));
  await page.reload();
  await reloaded;
  await expect(doseRow(page, name)).toHaveAttribute('data-slot-status', 'skipped');
  await andWaitForSave(page, () =>
    doseRow(page, name).getByRole('button', { name: /Undo skip/ }).click()
  );
  await expect(doseRow(page, name)).toHaveAttribute('data-slot-status', 'deferred');
});

test('saving an edit form keeps a dose another device logged while it was open', async ({ browser }) => {
  const [id, name] = [rid('p'), rid('OpenForm')];
  await addProtocol(browser, (u) => u.protocols.unshift(dailyProtocol(id, name, { reconstitutedDate: '2026-01-01' })));
  const day = futureDay(freshDayOffset(), 10);
  const tablet = await openDevice(browser, day);
  const phone = await openDevice(browser, day);
  await protocolCard(tablet, name).locator('button[title="Edit protocol"]').click();

  await doseRow(phone, name).getByRole('button', { name: 'Log Dose' }).click();
  await andWaitForSave(phone, () => submitDose(phone));

  await refocus(tablet); // picks up the dose behind the open form
  await expect(doseRow(tablet, name)).toHaveAttribute('data-slot-status', 'logged');
  await tablet.locator('#proto-notes').fill('Changed only the notes');
  await andWaitForSave(tablet, () => tablet.locator('#btn-submit-protocol').click());

  expect((await mine(tablet, id)).protocol).toMatchObject({
    remainingMg: 4.75,
    notes: 'Changed only the notes',
  });
});

test('changing the protocol in New Vial drops the stock matched to the previous one', async ({
  browser,
}) => {
  const day = futureDay(freshDayOffset(), 10);
  const [alphaId, betaId, stockId] = [rid('p'), rid('p'), rid('inv')];
  const [alpha, beta] = [rid('Alpha'), rid('Beta')];
  await addProtocol(browser, (u) => {
    u.protocols.unshift(
      dailyProtocol(alphaId, alpha, { reconstitutedDate: '2026-01-01' }),
      dailyProtocol(betaId, beta, { reconstitutedDate: '2026-01-01' })
    );
    u.inventory.unshift({
      id: stockId,
      name: alpha,
      form: 'lyophilized',
      location: 'freezer',
      quantity: 3,
      strengthAmount: 10,
      strengthUnit: 'mg',
      batchNumber: 'LOT-ALPHA',
      updatedAt: day.toISOString(),
    });
  });
  const page = await openDevice(browser, day);
  await protocolCard(page, alpha).getByRole('button', { name: 'New Vial' }).click();
  await expect(page.locator('#recon-source-item')).toHaveValue(stockId);

  await page.locator('#recon-protocol').selectOption(betaId);
  await expect(page.locator('#recon-source-item')).toHaveValue('');
  await expect(page.locator('#recon-vial-mg')).toHaveValue('5');
  await andWaitForSave(page, () => page.locator('#btn-confirm-reconstitute').click());

  const { protocol, inventory } = await mine(page, betaId);
  expect(protocol.activeBatchNumber).toBeUndefined();
  expect(inventory.find((i) => i.id === stockId)?.quantity).toBe(3);
});

test('a storage vial pulled from Storage is kept when the protocol changes', async ({ browser }) => {
  const day = futureDay(freshDayOffset(), 10);
  const [betaId, stockId] = [rid('p'), rid('inv')];
  const stock = rid('Loose');
  await addProtocol(browser, (u) => {
    u.protocols.unshift(dailyProtocol(betaId, rid('Beta'), { reconstitutedDate: '2026-01-01' }));
    u.inventory.unshift({ id: stockId, name: stock, form: 'lyophilized', location: 'freezer', quantity: 2, strengthAmount: 10, strengthUnit: 'mg', updatedAt: day.toISOString() });
  });
  const page = await openDevice(browser, day);
  await page.locator('#nav-inventory').click();
  await page.getByPlaceholder('Search compound, lot, vendor...').fill(stock);
  await page.getByRole('button', { name: 'Pull 1 → Fridge' }).click();
  await page.locator('#recon-protocol').selectOption(betaId);
  await expect(page.locator('#recon-source-item')).toHaveValue(stockId);
  await expect(page.locator('#recon-vial-mg')).toHaveValue('10');
});

test('a dose the add-on lost to a damaged file is sent back when the next save conflicts', async ({
  browser,
}) => {
  const day = futureDay(freshDayOffset(), 10);
  const [id, name] = [rid('p'), rid('Recovered')];
  const lostId = rid('lost');
  await addProtocol(browser, (u) => {
    u.protocols.unshift(dailyProtocol(id, name, { reconstitutedDate: '2026-01-01' }));
    u.logs.unshift({ id: lostId, protocolId: id, protocolName: name, doseAmount: 250, doseUnit: 'mcg', syringeUnits: 10, volumeMl: 0.1, route: 'SubQ', siteId: 'abd-lu', timestamp: new Date(`${shiftKey(day, -1)}T08:00`).toISOString() });
  });
  const page = await openDevice(browser, day);
  const live = await stateOf(page);

  // The add-on fell back to its backup file, from before that dose was saved
  let saves = 0;
  await page.route('**/api/state', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    saves += 1;
    if (saves > 1) return route.fulfill({ json: { ok: true, revision: live.revision } });
    const users = structuredClone(live.users);
    users[0].logs = users[0].logs.filter((l: { id: string }) => l.id !== lostId);
    return route.fulfill({
      status: 409,
      json: {
        state: {
          ...live,
          users,
          revision: live.revision - 1,
          recoveredAt: new Date(Date.now() + 60_000).toISOString(),
          recoveredRevision: live.revision - 1,
        },
      },
    });
  });
  const resent = page.waitForRequest((r) => r.method() === 'PUT' && r.postDataJSON().baseRevision === live.revision - 1);
  await doseRow(page, name).getByRole('button', { name: 'Log Dose' }).click();
  await submitDose(page);
  const { users, clearRecovery } = (await resent).postDataJSON() as {
    users: Array<{ logs: Array<{ id: string; protocolId: string }> }>;
    clearRecovery?: boolean;
  };
  expect(clearRecovery).toBe(true);
  expect(users[0].logs.filter((l) => l.protocolId === id)).toHaveLength(2);
  expect(users[0].logs.map((l) => l.id)).toContain(lostId);
});

test('an open device notices different data that has the same revision number', async ({ browser }) => {
  const page = await openDevice(browser, futureDay(freshDayOffset(), 10));
  const live = await stateOf(page);
  const otherName = rid('SameNumber');

  // A backup was restored and other devices saved until the revision matched again
  await page.route('**/api/state', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const users = structuredClone(live.users);
    users[0].name = otherName;
    await route.fulfill({ json: { ...live, users, updatedAt: new Date(Date.now() + 60_000).toISOString() } });
  });
  await refocus(page);
  await expect(page.getByText(otherName).first()).toBeVisible();
});
