import { expect, test } from '@playwright/test';
import { andWaitForSave, futureDay, openDevice, serverState } from './helpers';

/**
 * Log Multiple puts every selected dose at one shared injection site.
 * Each test pins the browser clock to its own future day so its doses start out pending.
 */

test('Log Multiple logs every selected dose at the one chosen site', async ({ browser }) => {
  const page = await openDevice(browser, futureDay(50, 9));
  const note = `same-site-${Date.now()}`;

  await page.locator('#btn-batch-log').click();
  const selected = await page.locator('form input[type=checkbox]:checked').count();
  expect(selected).toBeGreaterThanOrEqual(2);

  await page.locator('#batch-site').selectOption('glute-r');
  await expect(page.getByText(`Injection Site (all ${selected} doses)`)).toBeVisible();
  await page.locator('#batch-notes').fill(note);
  await andWaitForSave(page, () => page.locator('#btn-confirm-batch-log').click());

  const logs = (await serverState(page)).users.flatMap((u) => u.logs).filter((l) => l.notes === note);
  expect(logs).toHaveLength(selected);
  expect(new Set(logs.map((l) => l.siteId))).toEqual(new Set(['glute-r']));
});

test('a mixed SubQ + IM batch only allows a site that suits both routes', async ({ browser }) => {
  const page = await openDevice(browser, futureDay(60, 9));

  // Switch the last active SubQ protocol to IM on the server, then reload to pick it up
  const original = await serverState(page);
  const users = structuredClone(original.users);
  const subq = users[0].protocols.filter((p) => p.active && p.route === 'SubQ');
  expect(subq.length).toBeGreaterThanOrEqual(2);
  const target = subq[subq.length - 1];
  target.route = 'IM';
  const put = await page.request.put('./api/state', {
    data: { users, baseRevision: original.revision },
  });
  expect(put.ok()).toBe(true);

  try {
    const hydrated = page.waitForResponse((r) => r.url().endsWith('/api/state') && r.ok());
    await page.reload();
    await hydrated;

    await page.locator('#btn-batch-log').click();
    // Make sure the IM protocol is part of the batch alongside the SubQ doses
    const imCheckbox = page
      .locator('form label')
      .filter({ hasText: target.name })
      .first()
      .locator('input[type=checkbox]');
    await imCheckbox.check();
    await expect(
      page.locator('form label').filter({ hasText: 'SubQ' }).locator('input[type=checkbox]:checked')
    ).not.toHaveCount(0);

    // The default recommendation suits both routes, and abdomen sites are unavailable
    await expect(page.locator('#batch-site')).not.toHaveValue(/^abd-/);
    await expect(page.locator('#batch-site option[value="abd-lu"]')).toBeDisabled();

    // Picking an abdomen zone on the body map blocks logging with an explanation
    await page.locator('#btn-batch-site-map').click();
    await page
      .locator('svg rect', { has: page.locator('title', { hasText: 'Left Upper Abdomen' }) })
      .click();
    await expect(page.getByRole('alert')).toContainText(
      "Left Upper Abdomen can't be used for IM doses"
    );
    await expect(page.locator('#btn-confirm-batch-log')).toBeDisabled();

    // Going back to the recommendation unblocks it
    await page.getByRole('button', { name: /Use recommended/ }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.locator('#btn-confirm-batch-log')).toBeEnabled();
  } finally {
    // Restore the protocol's route for other tests sharing this server
    const latest = await serverState(page);
    const restored = structuredClone(latest.users);
    const p = restored[0].protocols.find((x) => x.id === target.id);
    if (p) p.route = 'SubQ';
    await page.request.put('./api/state', {
      data: { users: restored, baseRevision: latest.revision },
    });
  }
});
