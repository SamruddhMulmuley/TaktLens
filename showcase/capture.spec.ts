import { writeFileSync } from 'node:fs';
import { test, type Page } from '@playwright/test';
import gifenc from 'gifenc';
import { PNG } from 'pngjs';

// gifenc ships CommonJS, so take its exports off the default import.
const { applyPalette, GIFEncoder, quantize } = gifenc;

/**
 * Captures docs/images/*: README screenshots (light and dark) and the hero GIF.
 * Run with `npm run showcase`. Every image comes from the seeded demo, so results are reproducible.
 */

const OUT = 'docs/images';

async function open(page: Page, tab: RegExp | null, scheme: 'light' | 'dark' = 'light') {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  if (tab) await page.getByRole('tab', { name: tab }).click();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
}

/** Screenshot from the top of the page down to the bottom of `until`. */
async function shot(page: Page, name: string, until: string, pad = 16) {
  const box = (await page.locator(until).first().boundingBox())!;
  await page.screenshot({ path: `${OUT}/${name}.png`, clip: { x: 0, y: 0, width: 1280, height: Math.ceil(box.y + box.height + pad) } });
}

test('screenshots', async ({ page }) => {
  await open(page, null);
  await shot(page, 'capacity-analysis', 'section.panel:has(.chart)');

  await open(page, null, 'dark');
  await shot(page, 'capacity-analysis-dark', 'section.panel:has(.chart)');

  await open(page, /Scenario Comparison/);
  await page.locator('.path-panel').screenshot({ path: `${OUT}/improvement-path.png` });

  await open(page, /Time Study/);
  await page.locator('.scenario-item', { hasText: 'Assembly' }).click();
  await page.mouse.move(0, 0);
  await shot(page, 'time-study', '.chart');

  await open(page, /Line Balancing/);
  await shot(page, 'line-balancing', '.balance-compare');

  await open(page, /Simulation/);
  await page.getByLabel('Line or scenario to simulate').selectOption({ label: 'Scenario: B — Fixture upgrade + inspection gauge' });
  await page.waitForTimeout(300);
  await shot(page, 'simulation', '.sim-grid', -4);

  await open(page, /Scenario Comparison/);
  await page.locator('.payback-panel').screenshot({ path: `${OUT}/payback.png` });

  await open(page, /OEE/);
  await page.waitForTimeout(400);
  await shot(page, 'oee', '.sim-grid', -4);
});

test('hero gif: fix the bottleneck, watch it move', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await open(page, null);
  // Keep the animation on for the GIF.
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // The hint under the chart isn't part of the story; hide it so the crop ends cleanly.
  await page.addStyleTag({ content: '.chart-hint { visibility: hidden; }' });
  // The crop follows the banner: when the what-if banner grows, the app scrolls to keep the chart
  // under the pointer, so a fixed crop would cut the banner off. Height allows for that growth.
  const bannerTop = async () => (await page.locator('.summary-banner').first().boundingBox())!.y - 12;
  const chart = (await page.locator('.chart').first().boundingBox())!;
  const height = Math.ceil(chart.y + chart.height - (await bannerTop()) + 36);
  const clipNow = async () => ({ x: 0, y: Math.max(0, await bannerTop()), width: 1100, height });

  const gif = GIFEncoder();
  let count = 0;
  const frame = async (delay: number) => {
    const buf = await page.screenshot({ clip: await clipNow() });
    // Long-held frames are the story beats; keep them for review (test-results is gitignored).
    if (delay >= 2000) writeFileSync(`test-results/hero-beat-${++count}.png`, buf);
    const png = PNG.sync.read(buf);
    const palette = quantize(png.data, 256);
    gif.writeFrame(applyPalette(png.data, palette), png.width, png.height, { palette, delay });
  };

  const drag = async (station: string, index: number) => {
    const bar = page.getByRole('slider', { name: `${station} cycle time — drag or use arrow keys` });
    const box = (await bar.boundingBox())!;
    const barTop = (await page.locator('.chart path.bar').nth(index).boundingBox())!.y;
    const takt = (await page.locator('.chart line.takt').first().boundingBox())!.y;
    const x = box.x + box.width / 2;
    await page.mouse.move(x, barTop + 4);
    await page.mouse.down();
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(x, barTop + 4 + ((takt + 1 - barTop - 4) * i) / steps);
      await frame(70);
    }
    await page.mouse.up();
    await page.mouse.move(0, 0);
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(90);
      await frame(90);
    }
  };

  await frame(2200);
  await drag('Assembly', 2);
  await frame(2600);
  await drag('Inspection', 3);
  await frame(3200);
  gif.finish();
  writeFileSync(`${OUT}/hero.gif`, gif.bytes());
});
