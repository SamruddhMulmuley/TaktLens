import { expect, test, type Page } from '@playwright/test';

/** Phone layout (iPhone-sized viewport): the same app, rearranged for a narrow screen. */

const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name });

/** Elements wider than the screen that aren't inside something that scrolls them. */
const overflowing = (page: Page) =>
  page.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const scrolls = (e: Element | null): boolean => {
      for (let p = e?.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if ((o === 'auto' || o === 'scroll') && p.clientWidth <= W) return true;
      }
      return false;
    };
    return {
      pageScrollsSideways: document.documentElement.scrollWidth > W,
      offenders: Array.from(document.querySelectorAll('body *'))
        .filter((e) => e.getBoundingClientRect().right > W + 1 && !scrolls(e))
        .map((e) => `${e.tagName.toLowerCase()}.${typeof e.className === 'string' ? e.className : ''}`)
        .slice(0, 5),
    };
  });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('every tab fits the phone screen; wide tables and charts scroll inside their own box', async ({ page }) => {
  const tabs = page.getByRole('tab');
  const count = await tabs.count();
  expect(count).toBe(7);
  for (let i = 0; i < count; i++) {
    await tabs.nth(i).click();
    await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true');
    // The active tab is scrolled into view in the sideways tab row.
    await expect(tabs.nth(i)).toBeInViewport({ ratio: 0.6 });
    await page.waitForTimeout(400);
    expect(await overflowing(page), await tabs.nth(i).innerText()).toEqual({ pageScrollsSideways: false, offenders: [] });
  }
});

test('the header stays compact and shows line status on its own row', async ({ page }) => {
  const header = page.locator('header.topbar');
  const box = (await header.boundingBox())!;
  expect(box.height).toBeLessThan(90);
  await expect(page.locator('.line-status')).toContainText('300 / 360 units · 60 short');
  // No keyboard on a phone: the shortcuts button is hidden; undo, redo and reset stay.
  await expect(page.getByRole('button', { name: 'Keyboard shortcuts' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Reset to demo' })).toBeVisible();
});

test('editing works on a phone: change demand, see the result, undo', async ({ page }) => {
  await tab(page, /Line Setup/).click();
  const demand = page.getByLabel('Demand in units per shift');
  await demand.fill('280');
  await expect(page.locator('.line-status')).toContainText('300 / 280 units · 20 spare');
  await page.getByRole('button', { name: 'Undo: Edit line' }).click();
  await expect(demand).toHaveValue('360');
});

test('the report opens on a phone and fits the screen', async ({ page }) => {
  await page.getByRole('button', { name: 'Line report' }).click();
  await expect(page.getByRole('dialog', { name: 'Line report' }).locator('h1')).toBeVisible();
  const fit = await page.evaluate(() => {
    const page = document.querySelector('.report-page')!.getBoundingClientRect();
    return page.left >= 0 && page.right <= document.documentElement.clientWidth;
  });
  expect(fit).toBe(true);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog', { name: 'Line report' })).toBeHidden();
});
