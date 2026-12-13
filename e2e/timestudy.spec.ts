import { expect, test, type Page } from '@playwright/test';

/** Batch 3: time study → standard time → station cycle time. */

const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name });
const station = (page: Page, name: string) => page.locator('.scenario-item', { hasText: name });
const kpi = (page: Page, label: string) =>
  page.locator('.kpi').filter({ has: page.locator('.kpi-label', { hasText: new RegExp(`^${label}$`) }) });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await tab(page, /Time Study/).click();
});

test('demo studies: Assembly matches its cycle time; Pack needs more readings', async ({ page }) => {
  await expect(station(page, 'Assembly')).toContainText('ST 84 s · in use');
  await expect(station(page, 'Pack')).toContainText('needs 29 readings');

  await expect(page.locator('.study-banner')).toContainText("Assembly's cycle time (84 s) matches this study's standard time.");
  await expect(kpi(page, 'Mean observed time')).toContainText('75 s');
  await expect(kpi(page, 'Standard time')).toContainText('84 s');
  await expect(kpi(page, 'Sample size')).toContainText('Enough');
  await kpi(page, 'Standard time').getByRole('button', { name: 'Show calculation' }).click();
  await expect(kpi(page, 'Standard time').locator('.trace')).toContainText('75 s × (1 + 12%)');

  // The abnormal 92 s cycle is flagged and excluded, with the analyst's note.
  await expect(page.locator('.readings-table tr', { hasText: '⚑ Abnormal' })).toHaveCount(1);
  await expect(page.getByLabel('Note for reading 7')).toHaveValue('Dropped a fastener and re-picked');

  await station(page, 'Pack').click();
  await expect(kpi(page, 'Sample size')).toContainText('24 more');
  await expect(kpi(page, 'Sample size')).toContainText('5 of 29 needed for ±5% at 95% confidence');
});

test('including the abnormal reading changes the standard time, which can be applied to the line', async ({ page }) => {
  await page.getByLabel('Use reading 7').check();
  await expect(kpi(page, 'Standard time')).toContainText('85.7 s');
  await expect(page.locator('.alert-warn')).toContainText('1 reading looks abnormal');
  await expect(page.locator('.study-banner')).toContainText('Applying it changes line capacity from 300 to 294 units per shift.');

  await page.getByRole('button', { name: 'Use 85.7 s as cycle time' }).click();
  await expect(page.locator('.toast')).toContainText('Assembly cycle time set to 85.7 s. Line capacity: 294 units per shift.');
  await expect(page.locator('.line-status')).toContainText('294 / 360 units');
  await expect(station(page, 'Assembly')).toContainText('ST 85.7 s · in use');

  await tab(page, /Line Setup/).click();
  await expect(page.getByLabel('Assembly cycle time in seconds')).toHaveValue('85.7');
  await expect(page.locator('tr', { has: page.getByLabel('Station 3 name') }).locator('.study-badge')).toHaveText('⏱ from study');
});

test('a new study: pasted readings, rejected text, rating, and persistence', async ({ page }) => {
  await station(page, 'Prep').click();
  await page.getByRole('button', { name: 'Start a time study' }).click();
  await page.getByLabel('New readings in seconds').fill('55, 54\n56 abc 55');
  await page.keyboard.press('Enter');

  await expect(page.locator('.toast-error')).toContainText('Skipped "abc"');
  await expect(page.getByLabel('New readings in seconds')).toHaveValue('abc');
  await expect(page.getByRole('heading', { name: 'Readings (4 used of 4)' })).toBeVisible();
  await expect(kpi(page, 'Standard time')).toContainText('61.6 s'); // 55 × 1.12

  await page.getByLabel('Performance rating percent').fill('110');
  await expect(kpi(page, 'Normal time')).toContainText('60.5 s');
  await expect(kpi(page, 'Standard time')).toContainText('67.8 s'); // 60.5 × 1.12 = 67.76

  await page.getByLabel('Allowance basis').selectOption('shift');
  await expect(kpi(page, 'Standard time')).toContainText('68.8 s'); // 60.5 ÷ 0.88 = 68.75

  await page.reload();
  await tab(page, /Time Study/).click();
  await station(page, 'Prep').click();
  await expect(page.getByRole('heading', { name: 'Readings (4 used of 4)' })).toBeVisible();
  await expect(page.getByLabel('Performance rating percent')).toHaveValue('110');
  await expect(station(page, 'Prep')).toContainText('ST 68.8 s');
});

test('removing a study keeps the cycle time and can be undone', async ({ page }) => {
  await station(page, 'Inspection').click();
  await page.getByRole('button', { name: 'Remove study' }).click();
  await expect(page.locator('.toast')).toContainText("Removed Inspection's time study (10 readings).");
  await expect(page.getByRole('button', { name: 'Start a time study' })).toBeVisible();
  await expect(station(page, 'Inspection')).toContainText('No study');
  await expect(station(page, 'Inspection')).toContainText('Cycle 72 s');

  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(station(page, 'Inspection')).toContainText('ST 72 s');
  await expect(page.locator('.toast')).toContainText('Undid: Remove Inspection time study');
});
