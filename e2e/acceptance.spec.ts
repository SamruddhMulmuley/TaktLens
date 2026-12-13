import { expect, test, type Page } from '@playwright/test';

/**
 * End-to-end acceptance tests for the seeded demo.
 * Each test starts from a fresh browser context, so localStorage is empty and the demo loads.
 */

const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name });
const banner = (page: Page) => page.locator('.summary-banner p').first();
const openScenario = (page: Page, name: RegExp) => page.locator('.scenario-item', { hasText: name }).click();

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('baseline: Assembly limits the line to 300 units, 60 short', async ({ page }) => {
  await expect(banner(page)).toHaveText('Assembly limits the line to 300 units per shift. Demand is 360, leaving a shortfall of 60 units.');
  await expect(page.locator('.kpi', { hasText: 'Net production time' })).toContainText('420 min');
  await expect(page.locator('.kpi', { hasText: 'Takt time' })).toContainText('70 s/unit');
  await expect(page.locator('.kpi', { hasText: 'Est. line capacity' })).toContainText('300 units');
  await expect(page.locator('.kpi', { hasText: 'Demand gap' })).toContainText('60 short');
  await expect(page.locator('tr.row-constraint')).toHaveCount(1);
  await expect(page.locator('tr.row-constraint')).toContainText('Assembly');

  // The formula behind the result can be inspected.
  await page.locator('.kpi', { hasText: 'Est. line capacity' }).getByRole('button', { name: 'Show calculation' }).click();
  await expect(page.locator('.trace')).toContainText('300 whole units, set by Assembly');
});

test('scenario A moves the constraint to Inspection; B ties and meets demand; time recovery stays at Assembly', async ({ page }) => {
  await tab(page, /Scenario Comparison/).click();

  await openScenario(page, /^A —/);
  await expect(banner(page)).toContainText('increases by 50 units per shift (300 → 350)');
  await expect(banner(page)).toContainText('The constraint moved from Assembly to Inspection.');
  await expect(banner(page)).toContainText('misses demand by 10 units');

  await openScenario(page, /^B —/);
  await expect(banner(page)).toContainText('now shared by Assembly and Inspection');
  await expect(banner(page)).toContainText('meets demand with no spare capacity');
  await expect(page.locator('.compare-table')).toContainText('360');

  await openScenario(page, /Time recovery/);
  await expect(page.locator('.compare-table tr', { hasText: 'Net production time' })).toContainText('435 min');
  await expect(banner(page)).toContainText('300 → 310');
  await expect(banner(page)).toContainText('The constraint stayed at Assembly.');
});

test('a new scenario can be named, edited, saved, and reopened after a refresh', async ({ page }) => {
  await tab(page, /Scenario Comparison/).click();
  await page.getByRole('button', { name: '+ New from current line' }).click();
  await page.getByLabel('Scenario name').fill('C — Second assembly cell');
  await page.getByPlaceholder(/Quick-change fixture/).fill('Add an identical second assembly fixture with its own operator.');
  await page.getByLabel('Assembly parallel resources').fill('2');

  await expect(banner(page)).toContainText('The constraint moved from Assembly to Inspection.');
  await expect(page.getByText('● Unsaved changes')).toBeVisible();
  await page.getByRole('button', { name: 'Save scenario' }).click();
  await expect(page.locator('.toast')).toContainText('Saved "C — Second assembly cell".');

  await page.reload();
  await tab(page, /Scenario Comparison/).click();
  await openScenario(page, /Second assembly cell/);
  await expect(page.getByLabel('Scenario name')).toHaveValue('C — Second assembly cell');
  await expect(page.getByLabel('Assembly parallel resources')).toHaveValue('2');
  await expect(page.getByText('Assembly parallel resources: 1 → 2')).toBeVisible();
  await expect(page.getByText('✓ Saved')).toBeVisible();
});

test('switching away from unsaved edits asks first', async ({ page }) => {
  await tab(page, /Scenario Comparison/).click();
  await openScenario(page, /^A —/);
  await page.getByLabel('Pack cycle time in seconds').fill('50');

  await openScenario(page, /^B —/);
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Discard unsaved changes?');
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Scenario name')).toHaveValue(/^A —/);

  await openScenario(page, /^B —/);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByLabel('Scenario name')).toHaveValue(/^B —/);
});

test('reset to demo restores the seeded line after edits, and cancel leaves edits alone', async ({ page }) => {
  await tab(page, /Line Setup/).click();
  await page.getByLabel('Demand in units per shift').fill('200');
  await expect(page.locator('.line-status')).toContainText('300 / 200 units');

  await page.getByRole('button', { name: /Reset to demo/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.line-status')).toContainText('300 / 200 units');

  await page.getByRole('button', { name: /Reset to demo/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset to demo' }).click();
  await expect(page.locator('.line-status')).toContainText('300 / 360 units · 60 short');
  await expect(page.getByLabel('Demand in units per shift')).toHaveValue('360');
});

test('invalid inputs pause results with an actionable message', async ({ page }) => {
  await tab(page, /Line Setup/).click();
  await page.getByLabel('Load cycle time in seconds').fill('0');
  await expect(page.getByRole('alert')).toContainText('Load: cycle time must be greater than 0 seconds.');
  await page.getByLabel('Scheduled breaks in minutes').fill('500');
  await expect(page.getByRole('alert')).toContainText('leave no production time');

  await tab(page, /Capacity Analysis/).click();
  await expect(page.getByText('Results are paused.')).toBeVisible();
});

test('CSV import: invalid rows produce line-numbered feedback and nothing is applied', async ({ page }) => {
  await tab(page, /Line Setup/).click();
  await page.getByRole('button', { name: 'Try a file with errors' }).click();
  await expect(page.getByText('5 rows have errors')).toBeVisible();
  const errors = page.locator('.import-preview .alert-error tbody tr');
  await expect(errors).toHaveCount(5);
  await expect(errors.nth(0)).toContainText('name is blank');
  await expect(errors.nth(2)).toContainText('"abc" is not a number');
  await expect(page.getByRole('button', { name: 'Apply import' })).toHaveCount(0);
});

test('CSV import: uploaded file previews add/update/remove counts before applying', async ({ page }) => {
  await tab(page, /Line Setup/).click();
  const csv = 'station_id,name,cycle_time_sec,resources\nst-prep,Prep,55,1\nst-assembly,Assembly,70,1\nst-label,Label,40,1\n';
  await page.getByLabel('Choose station CSV file').setInputFiles({ name: 'my-line.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });

  await expect(page.locator('.impact')).toContainText(
    'add 1, update 1, and remove 3 stations (1 unchanged). The line will have 3 stations.',
  );
  await page.getByLabel(/Merge/).check();
  await expect(page.locator('.impact')).toContainText('The line will have 6 stations.');

  await page.getByLabel(/Replace all/).check();
  await page.getByRole('button', { name: 'Apply import' }).click();
  await expect(page.locator('.toast')).toContainText('Imported my-line.csv: 1 added, 1 updated, 3 removed.');
  await expect(page.getByText('Stations (3)')).toBeVisible();

  await tab(page, /Capacity Analysis/).click();
  await expect(banner(page)).toHaveText('Assembly limits the line to 360 units per shift. This exactly meets demand of 360 units.');
});
