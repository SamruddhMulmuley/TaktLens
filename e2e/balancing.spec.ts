import { expect, test, type Page } from '@playwright/test';

/** Batch 4: work elements, precedence, ranked-positional-weight balancing, Yamazumi. */

const kpi = (page: Page, label: string) =>
  page.locator('.kpi').filter({ has: page.locator('.kpi-label', { hasText: new RegExp(`^${label}$`) }) });
const metricRow = (page: Page, label: string) => page.locator('.metric-table tr', { hasText: label });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: /Line Balancing/ }).click();
});

test('demo: current balance is 80% efficient; the proposal reaches 360 units without new stations', async ({ page }) => {
  await expect(page.locator('.balance-summary')).toHaveText(
    'The current balance is 80% efficient. Assembly carries 84 s of work against a 70 s takt. 336 s of work needs at least 5 stations.',
  );
  await expect(kpi(page, 'Total work content')).toContainText('336 s');
  await expect(kpi(page, 'Total work content')).toContainText('VA 133 · NNVA 142 · NVA 61 s');
  await expect(kpi(page, 'Theoretical min. stations')).toContainText('5');
  await expect(kpi(page, 'Balance efficiency')).toContainText('80%');
  await expect(kpi(page, 'Smoothness index')).toContainText('43.8');

  await expect(metricRow(page, 'Slowest station')).toContainText('84 s');
  await expect(metricRow(page, 'Slowest station')).toContainText('70 s');
  await expect(metricRow(page, 'Balance efficiency')).toContainText('96%');
  await expect(metricRow(page, 'Line capacity')).toContainText('300');
  await expect(metricRow(page, 'Line capacity')).toContainText('360');

  // Both Yamazumi charts label every element segment.
  await expect(page.locator('.yz-label', { hasText: 'E12 · 30' })).toHaveCount(2);

  await page.getByRole('button', { name: 'Apply proposal to line' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Assembly: 84 s → 70 s');
  await expect(dialog).toContainText('Line capacity: 300 → 360 units per shift');
  await dialog.getByRole('button', { name: 'Apply balance' }).click();

  await expect(page.locator('.toast')).toContainText('Line rebalanced: 360 units per shift across 5 stations.');
  await expect(page.locator('.line-status')).toContainText('360 / 360 units · meets demand');
  await expect(page.getByRole('button', { name: 'Already applied' })).toBeDisabled();
  await expect(page.getByLabel('E9 station')).toHaveValue('st-load');
  await expect(page.getByLabel('E16 station')).toHaveValue('st-inspection');
});

test('assigning work before its predecessors is flagged', async ({ page }) => {
  await page.getByLabel('E10 station').selectOption({ label: '1. Prep' });
  await expect(page.locator('.alert-error').first()).toContainText('E10 (Prep) needs E7 first, but E7 is at a later station (Load).');
  await expect(page.locator('.elements-table tr.row-constraint')).toHaveCount(1);
});

test('a precedence loop blocks the proposal with a clear message', async ({ page }) => {
  await page.getByLabel('E1 must follow').fill('E18');
  await expect(page.locator('.alert-error').first()).toContainText('Precedence loop');
  await expect(page.getByRole('button', { name: 'Apply proposal to line' })).toHaveCount(0);
});

test('a tighter custom limit proposes extra stations; takt can be restored', async ({ page }) => {
  await page.getByLabel('Cycle-time limit in seconds').fill('60');
  await expect(page.locator('.balance-view .note')).toContainText('Adds Station 6');
  await expect(metricRow(page, 'Slowest station')).not.toContainText('70 s');
  await page.getByRole('button', { name: 'Use takt (70 s)' }).click();
  await expect(page.getByLabel('Cycle-time limit in seconds')).toHaveValue('70');
});

test('editing element times flags cycle-time mismatches, which can be synced', async ({ page }) => {
  await page.getByLabel('E12 time in seconds').fill('20');
  await expect(page.locator('.alert-warn')).toContainText('Assembly (84 s vs 74 s of work)');
  await page.getByRole('button', { name: 'Use work content as cycle times' }).click();
  await expect(page.locator('.toast')).toContainText('Cycle times updated to match the assigned work.');
  // Assembly drops to 74 s, so Inspection (72 s) is no longer the slowest; Assembly limits at 340.
  await expect(page.locator('.line-status')).toContainText('340 / 360 units');
});

test('adding and removing elements keeps precedence lists consistent', async ({ page }) => {
  await page.getByRole('button', { name: '+ Add element' }).click();
  await expect(page.getByLabel('E19 name')).toHaveValue('New element');
  await page.getByRole('button', { name: 'Remove E9' }).click();
  await expect(page.getByLabel('E10 must follow')).toHaveValue('E7, E8');
  await expect(page.getByRole('heading', { name: 'Work elements (18)' })).toBeVisible();
});
