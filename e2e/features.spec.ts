import { expect, test, type Page } from '@playwright/test';

/** Batches 7 and 9: variability simulation, cost and payback, live stopwatch, breakdowns, scrap and OEE. */

const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('simulation shows what variation does to a line that meets demand on paper', async ({ page }) => {
  await tab(page, /Simulation/).click();
  const summary = page.locator('.sim-summary');
  // The baseline is far from balanced, so variation barely matters.
  await expect(summary).toContainText('Current line: on paper it makes 300 units per shift');

  await page.getByLabel('Line or scenario to simulate').selectOption({ label: 'Scenario: B — Fixture upgrade + inspection gauge' });
  await expect(summary).toContainText('on paper it makes 360 units per shift');
  // Breakdowns and scrap are included by default; take them out to see variation alone.
  await expect(summary).toContainText('With cycle-time variation, breakdowns and scrap it averages 299');
  await page.getByLabel('Include breakdowns and scrap').uncheck();
  await expect(summary).toContainText('meets demand of 360 on 18% of shifts');

  // No buffers: blocking between stations costs real output.
  await page.getByLabel('Buffer places between stations').fill('0');
  await expect(summary).toContainText('averages 338');
  await expect(summary).toContainText('meets demand of 360 on 0% of shifts');

  // A default of 0 still leaves Pack's own time-study variation in place.
  await page.getByLabel('Default coefficient of variation in percent').fill('0');
  await expect(page.locator('.sim-view tr', { hasText: 'Pack' }).locator('.tag')).toHaveText('time study');
  await expect(summary).not.toContainText('on 100% of shifts');

  // Overriding Pack to 0 removes all variation: the line makes exactly its paper capacity.
  await page.getByLabel('Pack variation in percent').fill('0');
  await expect(page.locator('.sim-view .tag', { hasText: 'custom' })).toHaveCount(1);
  await expect(summary).toContainText('averages 360');
  await expect(summary).toContainText('on 100% of shifts');
});

test('scenarios are ranked by payback and costs can be edited', async ({ page }) => {
  await tab(page, /Scenario Comparison/).click();
  const rows = page.locator('.payback-table tbody tr');
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText('C — Rebalance work across stations');
  await expect(rows.first()).toContainText('4 days');

  const panel = page.locator('.value-panel');
  await expect(panel.getByTestId('payback')).toHaveText('3.3 months');
  await panel.getByLabel('One-time cost in dollars').fill('80000');
  await expect(panel.getByTestId('payback')).toHaveText('6.7 months');

  // An added operator costing more than the gain means it never pays back.
  await panel.getByLabel('Extra running cost per shift in dollars').fill('400');
  await expect(panel.getByTestId('payback')).toHaveText('Never');
  await page.getByRole('button', { name: 'Revert' }).click();
  await expect(panel.getByTestId('payback')).toHaveText('3.3 months');

  // Margin applies to every scenario and is undoable.
  await panel.getByLabel('Margin per extra unit in dollars').fill('3');
  await expect(panel.getByTestId('payback')).toHaveText('6.7 months');
  await page.getByRole('button', { name: 'Undo: Change unit economics' }).click();
  await expect(panel.getByTestId('payback')).toHaveText('3.3 months');
});

test('the stopwatch adds one reading per lap', async ({ page }) => {
  await page.clock.install({ time: new Date('2030-01-01T08:00:00') });
  await page.goto('/');
  await tab(page, /Time Study/).click();
  await page.getByRole('button', { name: /Pack/ }).first().click();
  const readings = page.locator('.readings-table tbody tr');
  const before = await readings.count();

  // Freeze time so laps are exact; only runFor moves the clock.
  await page.clock.pauseAt(new Date('2030-01-01T09:00:00'));
  await page.getByRole('button', { name: 'Start stopwatch' }).click();
  await page.clock.runFor(61_000);
  await page.getByRole('button', { name: /Lap/ }).click();
  await page.clock.runFor(58_400);
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');

  await expect(readings).toHaveCount(before + 2);
  await expect(page.locator('.stopwatch-help')).toHaveText('Recorded 2 laps: 58.4 s, 61 s.');
  await expect(readings.last().locator('input[type=number]')).toHaveValue('58.4');
  await expect(page.getByRole('button', { name: 'Start stopwatch' })).toBeVisible();
});

test('OEE splits the gap between ideal and good output, and responds to better maintenance', async ({ page }) => {
  await tab(page, /OEE/).click();
  const summary = page.locator('.oee-summary');
  await expect(summary).toContainText('Line OEE is 84%: of 300 ideal units per shift, the line makes 251 good ones.');
  await expect(summary).toContainText('The biggest loss is breakdowns');
  await expect(page.locator('.oee-table tr', { hasText: 'Assembly' })).toContainText('Most downtime');

  // Preventive maintenance on the Assembly fixture: failures every 8 hours instead of every 2.
  const mtbf = page.getByLabel('Assembly mean time between failures in minutes');
  await mtbf.fill('480');
  await expect(summary).toContainText('Line OEE is 92%');
  await page.getByRole('button', { name: 'Undo: Edit breakdowns and scrap' }).click();
  await expect(mtbf).toHaveValue('120');
  await expect(summary).toContainText('Line OEE is 84%');

  // No scrap anywhere: quality is 100%.
  for (const name of ['Assembly', 'Inspection']) await page.getByLabel(`${name} scrap in percent`).fill('0');
  await expect(
    page
      .locator('.kpi')
      .filter({ has: page.locator('.kpi-label', { hasText: /^Quality$/ }) })
      .locator('.kpi-value'),
  ).toHaveText('100.0%');
});

test('breakdown data survives a reload', async ({ page }) => {
  await tab(page, /OEE/).click();
  await page.getByLabel('Pack mean time to repair in minutes').fill('9');
  await page.waitForTimeout(400);
  await page.reload();
  await tab(page, /OEE/).click();
  await expect(page.getByLabel('Pack mean time to repair in minutes')).toHaveValue('9');
});
