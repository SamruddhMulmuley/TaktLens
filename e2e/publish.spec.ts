import { expect, test } from '@playwright/test';

/** What a shared link needs: preview tags with an absolute image URL, and the image itself in the build. */

test('link preview tags point at a 1200×630 image that ships with the site', async ({ page, request }) => {
  await page.goto('/');
  const meta = (property: string) => page.locator(`meta[property="${property}"], meta[name="${property}"]`).getAttribute('content');
  expect(await meta('og:title')).toContain('TaktLens');
  expect(await meta('og:description')).toBeTruthy();
  expect(await meta('twitter:card')).toBe('summary_large_image');
  const image = (await meta('og:image'))!;
  expect(image).toMatch(/^https:\/\/.+\/og-image\.png$/);
  expect(await meta('og:image:width')).toBe('1200');
  expect(await meta('og:image:height')).toBe('630');

  const res = await request.get('/og-image.png');
  expect(res.status()).toBe(200);
  const png = await res.body();
  expect(png.readUInt32BE(16)).toBe(1200);
  expect(png.readUInt32BE(20)).toBe(630);
});
