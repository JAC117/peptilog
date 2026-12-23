import { expect, test } from '@playwright/test';
import {
  addProtocol,
  andWaitForSave,
  closeDevices,
  dailyProtocol,
  freshDayOffset,
  futureDay,
  isStateCall,
  mine,
  openDevice,
  rid,
  shiftKey,
  toLocalDateKey,
  type Rec,
  type UserRec,
} from './helpers';

/** Vial tracking: backfilled doses, past-dated vials, calculator apply, edits, and restores. */

test.afterEach(closeDevices);

const vialRec = (id: string, protocolId: string, name: string, extra: Rec = {}): Rec => ({
  id,
  protocolId,
  protocolName: name,
  vialQuantityMg: 5,
  bacWaterMl: 2,
  concentrationMgPerMl: 2.5,
  reconstitutedAt: new Date().toISOString(),
  ...extra,
});

test('a backfilled dose is recorded against the vial open on its date, not the current one', async ({
  browser,
}) => {
  const day = futureDay(freshDayOffset(), 10);
  const [id, name] = [rid('p'), `Backfill ${rid('x')}`];
  await addProtocol(browser, (u) => {
    u.protocols.unshift(
      dailyProtocol(id, name, { activeVialId: 'vB', reconstitutedDate: toLocalDateKey(day), remainingMg: 5 })
    );
    u.vialHistory.unshift(
      vialRec('vB', id, name, { reconstitutedDate: toLocalDateKey(day) }),
      vialRec('vA', id, name, {
        reconstitutedDate: shiftKey(day, -14),
        endedAt: new Date(day.getTime() - 60_000).toISOString(),
        endReason: 'replaced',
      })
    );
  });
  const page = await openDevice(browser, day);

  await page.locator('[data-slot-key]', { hasText: name }).getByRole('button', { name: 'Log Dose' }).click();
  await page.locator('#log-timestamp').fill(`${shiftKey(day, -3)}T08:00`);
  await andWaitForSave(page, () =>
    page.locator('form', { has: page.locator('#log-timestamp') }).locator('button[type=submit]').click()
  );

  const { protocol, logs } = await mine(page, id);
  expect(logs).toHaveLength(1);
  expect(logs[0].vialId).toBe('vA');
  expect(protocol.remainingMg).toBe(5); // the current vial is untouched
});

test('a vial recorded as mixed on an earlier day takes the doses logged after that day', async ({
  browser,
}) => {
  const day = futureDay(freshDayOffset(), 10);
  const [id, name] = [rid('p'), `PastMix ${rid('x')}`];
  await addProtocol(browser, (u) => {
    u.protocols.unshift(
      dailyProtocol(id, name, { activeVialId: 'vOld', reconstitutedDate: shiftKey(day, -20), remainingMg: 0.25 })
    );
    u.vialHistory.unshift(vialRec('vOld', id, name, { reconstitutedDate: shiftKey(day, -20) }));
    u.logs.unshift(
      { id: rid('mixday'), protocolId: id, protocolName: name, doseAmount: 250, doseUnit: 'mcg', syringeUnits: 10, volumeMl: 0.1, route: 'SubQ', siteId: 'abd-lu', timestamp: new Date(`${shiftKey(day, -2)}T08:00`).toISOString(), vialId: 'vOld' },
      { id: rid('after'), protocolId: id, protocolName: name, doseAmount: 250, doseUnit: 'mcg', syringeUnits: 10, volumeMl: 0.1, route: 'SubQ', siteId: 'abd-lu', timestamp: new Date(`${shiftKey(day, -1)}T08:00`).toISOString(), vialId: 'vOld' }
    );
  });
  const page = await openDevice(browser, day);

  const card = page.locator('div', { hasText: name }).filter({ has: page.getByRole('button', { name: 'New Vial' }) }).last();
  await card.getByRole('button', { name: 'New Vial' }).click();
  await page.locator('#recon-date').fill(shiftKey(day, -2));
  await andWaitForSave(page, () => page.locator('#btn-confirm-reconstitute').click());

  const { protocol, logs } = await mine(page, id);
  const newVialId = protocol.activeVialId;
  expect(newVialId).not.toBe('vOld');
  // The dose the day after mixing moves to the new vial; the one on the mixing day stays
  expect(logs.find((l) => String(l.id).startsWith('after'))?.vialId).toBe(newVialId);
  expect(logs.find((l) => String(l.id).startsWith('mixday'))?.vialId).toBe('vOld');
  expect(protocol.remainingMg).toBe(4.75);
});

test('Calculator → Apply to Existing Protocol keeps the calculator values, syringe included', async ({
  browser,
}) => {
  const [id, name] = [rid('p'), `CalcApply ${rid('x')}`];
  await addProtocol(browser, (u) => {
    u.protocols.unshift(dailyProtocol(id, name, { reconstitutedDate: '2026-01-01' }));
  });
  const page = await openDevice(browser, futureDay(freshDayOffset(), 10));

  await page.getByRole('button', { name: 'Calculator' }).first().click();
  await page.getByRole('button', { name: '5mg + 2.5mL → 200mcg' }).click(); // 0.3 mL syringe
  await page.locator('#calc-vial-qty').fill('10');
  await page.locator('#btn-apply-to-protocol').click();
  await page.locator('#recon-protocol').selectOption(id);
  await expect(page.locator('#recon-vial-mg')).toHaveValue('10');
  await expect(page.locator('#recon-bac-ml')).toHaveValue('2.5');
  await andWaitForSave(page, () => page.locator('#btn-confirm-reconstitute').click());

  const { protocol } = await mine(page, id);
  expect(protocol).toMatchObject({ vialQuantityMg: 10, bacWaterMl: 2.5, syringeSize: 0.3, remainingMg: 10 });
});

test('editing BAC water in the protocol form updates the active vial record', async ({ browser }) => {
  const [id, name] = [rid('p'), `EditVial ${rid('x')}`];
  await addProtocol(browser, (u) => {
    u.protocols.unshift(
      dailyProtocol(id, name, { activeVialId: 'vE', reconstitutedDate: '2026-01-01', bacWaterMl: 1, syringeUnits: 5, volumeMl: 0.05 })
    );
    u.vialHistory.unshift(vialRec('vE', id, name, { reconstitutedDate: '2026-01-01', bacWaterMl: 1, concentrationMgPerMl: 5 }));
  });
  const page = await openDevice(browser, futureDay(freshDayOffset(), 10));

  const card = page.locator('div', { hasText: name }).filter({ has: page.getByRole('button', { name: 'New Vial' }) }).last();
  await card.locator('button[title="Edit protocol"]').click();
  await page.locator('#proto-bac-ml').fill('2');
  await andWaitForSave(page, () => page.locator('#btn-submit-protocol').click());

  const { vials } = await mine(page, id);
  expect(vials.find((v) => v.id === 'vE')).toMatchObject({ bacWaterMl: 2, concentrationMgPerMl: 2.5 });
});

test('an older copy restored from a Home Assistant backup is kept, not overwritten', async ({ browser }) => {
  const page = await openDevice(browser, futureDay(freshDayOffset(), 10));
  const live = (await (await page.request.get('./api/state')).json()) as Rec & { revision: number; users: UserRec[] };
  const restoredName = `Restored ${rid('x')}`;

  // The server now answers with an older revision of the same store (as after a restore)
  await page.route('**/api/state', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const users = structuredClone(live.users);
    users[0].name = restoredName;
    await route.fulfill({ json: { ...live, users, revision: Math.max(1, live.revision - 3) } });
  });
  const puts: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'PUT' && new URL(r.url()).pathname.endsWith('/api/state')) puts.push(r.url());
  });

  const refreshed = page.waitForResponse(isStateCall('GET', 200));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await refreshed;
  await expect(page.getByText(restoredName).first()).toBeVisible();
  await page.waitForTimeout(1500);
  expect(puts).toEqual([]);
});

test('a copy the server itself recovered after this device synced gets the newer data pushed back', async ({
  browser,
}) => {
  const page = await openDevice(browser, futureDay(freshDayOffset(), 10));
  const live = (await (await page.request.get('./api/state')).json()) as Rec & { revision: number; users: UserRec[] };

  await page.route('**/api/state', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    // An older copy (missing this device's latest change), restored by the server itself
    const users = structuredClone(live.users);
    users[0].name = `Older copy ${rid('x')}`;
    await route.fulfill({
      json: { ...live, users, revision: Math.max(1, live.revision - 1), recoveredAt: new Date(Date.now() + 60_000).toISOString() },
    });
  });
  const pushed = page.waitForRequest((r) => r.method() === 'PUT' && new URL(r.url()).pathname.endsWith('/api/state'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const put = await pushed;
  expect((put.postDataJSON() as { users: Array<{ name: string }> }).users[0].name).toBe(live.users[0].name);
});
