import { expect, test } from '@playwright/test';

/** The one-page report: contents, closing, and that it prints on a single A4 page. */

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('the report summarizes the line, losses and scenarios, and prints on one A4 page', async ({ page }) => {
  await page.getByRole('button', { name: 'Line report' }).click();
  const report = page.getByRole('dialog', { name: 'Line report' });
  await expect(report).toBeVisible();
  await expect(report.locator('h1')).toHaveText('Line 2 — Valve Housing Assembly');
  await expect(report.locator('.report-verdict')).toContainText('Assembly limits the line to 300 units per shift');
  await expect(report.locator('.report-figure', { hasText: 'OEE (predicted)' })).toContainText('84%');
  await expect(report.locator('tr.is-constraint')).toContainText('◆ Assembly');
  // Scenarios are ranked by payback: the rebalance first.
  const rows = report.locator('.report-section', { hasText: 'ranked by payback' }).locator('tbody tr');
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText('C — Rebalance work across stations');
  await expect(rows.first()).toContainText('4 days');

  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('header.topbar')).toBeHidden();
  await expect(page.locator('main.content')).toBeHidden();
  await expect(report.locator('h1')).toBeVisible();
  await expect(report.locator('.report-foot')).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Print / Save as PDF' })).toBeHidden();
  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, path: test.info().outputPath('report.pdf') });
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  expect(pages).toBe(1);
  await page.emulateMedia({ media: 'screen' });

  await page.keyboard.press('Escape');
  await expect(report).toBeHidden();
  await expect(page.locator('main.content')).toBeVisible();
});
