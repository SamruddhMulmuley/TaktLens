import { expect, test, type Page } from '@playwright/test';

/** Batch 2: drag-to-edit what-ifs, station targets, improvement path, and share links. */

const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name });
const banner = (page: Page) => page.locator('.summary-banner p').first();
const slider = (page: Page, station: string) => page.getByRole('slider', { name: new RegExp(`^${station} cycle time`) });
const openScenario = (page: Page, name: RegExp) => page.locator('.scenario-item', { hasText: name }).click();

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('what-if: lowering Assembly with the keyboard moves the constraint to Inspection', async ({ page }) => {
  await slider(page, 'Assembly').focus();
  await page.keyboard.press('Shift+ArrowDown'); // 84 → 79
  await page.keyboard.press('Shift+ArrowDown'); // 79 → 74
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown'); // 74 → 70
  await expect(slider(page, 'Assembly')).toHaveAttribute('aria-valuenow', '70');

  await expect(page.locator('.tag-whatif')).toBeVisible();
  await expect(banner(page)).toHaveText(
    'Output capacity increases by 50 units per shift (300 → 350). The constraint moved from Assembly to Inspection. The line still misses demand by 10 units; Inspection is the remaining limiting station.',
  );
  await expect(page.locator('.kpi', { hasText: 'Est. line capacity' })).toContainText('was 300');
  await expect(page.locator('.kpi', { hasText: 'Demand gap' })).toContainText('was 60 short');
  await expect(page.locator('.chart .ghost-label')).toHaveText('was 84');
  await expect(page.locator('tr.row-constraint')).toContainText('Inspection');

  // The live line is untouched until the what-if is saved.
  await expect(page.locator('.line-status')).toContainText('300 / 360 units');
  await page.getByRole('button', { name: 'Clear what-if' }).click();
  await expect(banner(page)).toHaveText('Assembly limits the line to 300 units per shift. Demand is 360, leaving a shortfall of 60 units.');
});

test('what-if: dragging a bar near the takt line snaps to takt', async ({ page }) => {
  const bar = slider(page, 'Assembly');
  await bar.scrollIntoViewIfNeeded();
  const box = (await bar.boundingBox())!;
  const takt = (await page.locator('.chart line.takt').first().boundingBox())!;
  const barTop = (await page.locator('.chart path.bar').nth(2).boundingBox())!.y;

  await page.mouse.move(box.x + box.width / 2, barTop + 4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, takt.y + 1, { steps: 6 });
  await page.mouse.up();

  await expect(bar).toHaveAttribute('aria-valuenow', '70');
  await expect(page.locator('.kpi', { hasText: 'Est. line capacity' })).toContainText('350 units');
});

test('what it would take: per-station cuts, parallel resources, and overtime', async ({ page }) => {
  const panel = page.locator('.what-it-takes');
  await expect(panel.locator('li').nth(0)).toHaveText('Assembly: cut 14 s (84 → 70 s per unit), or run 2 identical resources in parallel.');
  await expect(panel.locator('li').nth(1)).toHaveText(
    'Inspection: cut 2 s (72 → 70 s per unit), or run 2 identical resources in parallel.',
  );
  await expect(panel).toContainText('84 extra minutes');
  await expect(page.locator('tr', { hasText: 'Assembly' }).locator('.need')).toHaveText('−14');
});

test('a what-if can be saved as a scenario and edited by dragging in the comparison chart', async ({ page }) => {
  await slider(page, 'Assembly').focus();
  for (let i = 0; i < 14; i++) await page.keyboard.press('ArrowDown');
  await page.getByRole('button', { name: 'Save as scenario' }).click();

  await expect(page.locator('.toast')).toContainText('Saved "What-if: Assembly" as a scenario.');
  await expect(tab(page, /Scenario Comparison/)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Scenario name')).toHaveValue('What-if: Assembly');
  await expect(page.getByText('Assembly cycle time: 84 → 70 s').first()).toBeVisible();

  // Close the remaining 2 s gap at Inspection directly on the scenario chart.
  await slider(page, 'Inspection').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(banner(page)).toContainText('now shared by Assembly and Inspection');
  await expect(banner(page)).toContainText('meets demand with no spare capacity');
  await expect(page.getByText('● Unsaved changes')).toBeVisible();
});

test('improvement path tells the bottleneck-shift story and follows the chosen steps', async ({ page }) => {
  await tab(page, /Scenario Comparison/).click();
  const story = page.locator('.path-story');
  await expect(story).toHaveText(
    '300 → 350 → 360 units per shift. Constraint: Assembly, then Inspection, then Assembly and Inspection. The last step meets demand.',
  );
  await expect(page.locator('.chart .wf-moved')).toHaveText(['constraint moved', 'constraint shared']);

  await page.getByLabel('Include B — Fixture upgrade + inspection gauge in path').uncheck();
  await expect(story).toHaveText(
    '300 → 350 units per shift. Constraint: Assembly, then Inspection. The last step is still 10 units short.',
  );

  await page.getByLabel('Include Time recovery — SMED changeover in path').check();
  await page.getByRole('button', { name: 'Move Time recovery — SMED changeover earlier' }).click();
  await expect(story).toContainText('300 → 310 → 350 units per shift.');

  // The path selection persists.
  await page.reload();
  await tab(page, /Scenario Comparison/).click();
  await expect(page.locator('.path-story')).toContainText('300 → 310 → 350');
});

test('share link opens the scenario in another browser, unsaved until the recipient saves it', async ({ page, context, browser }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await tab(page, /Scenario Comparison/).click();
  await openScenario(page, /^A —/);
  await page.getByRole('button', { name: /Copy link/ }).click();
  await expect(page.locator('.toast')).toContainText('Share link copied');
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toMatch(/#s=[A-Za-z0-9_-]+$/);

  // A fresh context has empty storage, like a colleague's browser.
  const other = await browser.newContext();
  const page2 = await other.newPage();
  await page2.goto(url);
  await expect(page2.getByText('Opened from a shared link')).toBeVisible();
  await expect(page2.getByLabel('Scenario name')).toHaveValue('A — Assembly fixture upgrade');
  await expect(banner(page2)).toContainText('The constraint moved from Assembly to Inspection.');
  await expect(page2).toHaveURL(/\/$/); // fragment cleared

  await page2.getByLabel('Scenario name').fill('A — from a colleague');
  await page2.getByRole('button', { name: 'Save scenario' }).click();
  await expect(page2.getByText('Opened from a shared link')).toHaveCount(0);
  await expect(page2.locator('.scenario-item', { hasText: 'A — from a colleague' })).toBeVisible();
  await other.close();
});

test('a damaged share link shows a readable error and loads the normal app', async ({ page }) => {
  await page.goto('/#s=not_a_real_scenario');
  await expect(page.locator('.toast-error')).toContainText('This shared link is damaged or incomplete.');
  await expect(banner(page)).toContainText('Assembly limits the line to 300 units');
});
