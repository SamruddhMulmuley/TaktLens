import { expect, test, type Page } from '@playwright/test';

/** Batch 6: undo/redo, drag-and-drop work elements, keyboard shortcuts, stable layout, guided tour. */

const status = (page: Page) => page.locator('.line-status');
const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('undo and redo from the header buttons and the keyboard', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await tab(page, /Line Balancing/).click();
  await page.getByRole('button', { name: 'Apply proposal to line' }).click();
  await expect(status(page)).toContainText('360 / 360 units · meets demand');

  await page.getByRole('button', { name: 'Undo: Apply balance' }).click();
  await expect(status(page)).toContainText('300 / 360 units · 60 short');
  await expect(page.locator('.toast').last()).toContainText('Undid: Apply balance');

  await page.locator('body').press('ControlOrMeta+Shift+z');
  await expect(status(page)).toContainText('360 / 360 units · meets demand');
  await page.locator('body').press('ControlOrMeta+z');
  await expect(status(page)).toContainText('300 / 360 units · 60 short');
});

test('typing a number is one undo step, not one per keystroke', async ({ page }) => {
  await tab(page, /Line Setup/).click();
  const demand = page.getByLabel('Demand in units per shift');
  await demand.fill('');
  await demand.pressSequentially('250');
  await expect(status(page)).toContainText('300 / 250 units');
  await page.getByRole('button', { name: 'Undo: Edit line' }).click();
  await expect(demand).toHaveValue('360');
});

test('deleting a scenario is instant and can be undone', async ({ page }) => {
  await tab(page, /Scenario Comparison/).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('.toast')).toContainText('Deleted "A — Assembly fixture upgrade".');
  await expect(tab(page, /Scenario Comparison/)).toContainText('2');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(tab(page, /Scenario Comparison/)).toContainText('3');
  await expect(page.locator('.scenario-item', { hasText: 'A — Assembly fixture upgrade' })).toBeVisible();
});

/** Drag a Yamazumi block onto another station's column, in small steps like a person would. */
async function dragBlock(page: Page, elementId: string, ontoElementId: string) {
  const from = (await page.locator(`.chart [data-element="${elementId}"] rect`).first().boundingBox())!;
  const onto = (await page.locator(`.chart [data-element="${ontoElementId}"] rect`).first().boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(onto.x + onto.width / 2, onto.y - 20, { steps: 12 });
  await page.mouse.up();
}

test('drag a work element to another station on the Yamazumi chart', async ({ page }) => {
  await tab(page, /Line Balancing/).click();
  await dragBlock(page, 'E9', 'E6'); // Assembly → Load
  await expect(page.locator('.toast')).toContainText('Moved E9 (Pre-fit O-ring on stem) to Load. Line capacity: 318 units per shift.');
  await expect(page.getByLabel('E9 station')).toHaveValue('st-load');
  await expect(status(page)).toContainText('318 / 360 units · 42 short');
  await expect(page.locator('.balance-summary')).toContainText('Load carries 79 s of work');

  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByLabel('E9 station')).toHaveValue('st-assembly');
});

test('a drop that breaks precedence is refused with the reason', async ({ page }) => {
  await tab(page, /Line Balancing/).click();
  await dragBlock(page, 'E10', 'E1'); // Assembly → Prep, but E10 needs E7 (Load) first
  await expect(page.locator('.toast-error')).toContainText(
    "Can't move there: E10 (Prep) needs E7 first, but E7 is at a later station (Load).",
  );
  await expect(page.getByLabel('E10 station')).toHaveValue('st-assembly');
  await expect(status(page)).toContainText('300 / 360 units');
});

test('number keys switch tabs, ? lists shortcuts, and typing is never hijacked', async ({ page }) => {
  await page.locator('body').press('3');
  await expect(tab(page, /Line Balancing/)).toHaveAttribute('aria-selected', 'true');
  await page.locator('body').press('2');
  await expect(tab(page, /Time Study/)).toHaveAttribute('aria-selected', 'true');

  await page.locator('body').press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.locator('body').press('1');
  await page.getByLabel('Demand in units per shift').fill('');
  await page.getByLabel('Demand in units per shift').press('4');
  await expect(tab(page, /Line Setup/)).toHaveAttribute('aria-selected', 'true');
});

test('starting a what-if does not shift the chart', async ({ page }) => {
  const chart = page.locator('.analysis-main .chart svg');
  // Let the tab's entry animation (a 4 px slide) finish before measuring.
  await page.waitForFunction(() => document.getAnimations().length === 0);
  const before = (await chart.boundingBox())!.y;
  await page.getByRole('slider', { name: /Assembly cycle time/ }).press('ArrowDown');
  await expect(page.locator('.whatif-banner')).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().length === 0);
  // Before Batch 6 the banner grew and pushed the chart down 29 px; allow 2 px for font rounding.
  expect(Math.abs((await chart.boundingBox())!.y - before)).toBeLessThanOrEqual(2);
});

test('the guided tour walks through four steps and is remembered', async ({ page }) => {
  // Automated browsers never get the tour unless asked for.
  await expect(page.locator('.tour-card')).toHaveCount(0);
  await page.goto('/?tour');
  const card = page.locator('.tour-card');
  await expect(card).toContainText('1 of 4');
  await expect(card).toContainText('The gap');
  for (const title of ['Find the bottleneck', 'Or rebalance the work', 'Experiment freely']) {
    await card.getByRole('button', { name: 'Next' }).click();
    await expect(card).toContainText(title);
  }
  await card.getByRole('button', { name: 'Got it' }).click();
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('taktlens.tour.v1'))).toBe('seen');
});
