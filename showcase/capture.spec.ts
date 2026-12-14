import { writeFileSync } from 'node:fs';
import { test, type Page } from '@playwright/test';
import gifenc from 'gifenc';
import { PNG } from 'pngjs';

// gifenc ships CommonJS, so take its exports off the default import.
const { applyPalette, GIFEncoder, quantize } = gifenc;

/**
 * Captures docs/images/*: README screenshots (light and dark) and the hero GIF, plus
 * public/og-image.png, the 1200×630 card shown when the link is shared.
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

test('phone screenshots', async ({ browser }) => {
  // Two tabs at iPhone size, side by side in one image.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const shots: string[] = [];
  for (const tab of [/Capacity Analysis/, /OEE/]) {
    await page.getByRole('tab', { name: tab }).click();
    await page.waitForTimeout(600);
    shots.push(`data:image/png;base64,${(await page.screenshot()).toString('base64')}`);
  }
  await ctx.close();
  const card = await browser.newPage({ viewport: { width: 900, height: 860 } });
  await card.setContent(`<body style="margin:0;background:#f4f5f7;display:flex;gap:40px;justify-content:center;align-items:center;height:860px">
    ${shots.map((src) => `<img src="${src}" style="width:390px;border-radius:28px;border:8px solid #222;box-shadow:0 12px 30px rgba(0,0,0,.18)">`).join('')}
  </body>`);
  await card.waitForTimeout(200);
  await card.screenshot({ path: `${OUT}/phone.png` });
  await card.close();
});

test('link preview card', async ({ page }) => {
  // A crisp chart crop from the live app, placed on a designed card.
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, null);
  const chart = await page.locator('.analysis-main .chart').first().screenshot({ scale: 'device' });
  const img = `data:image/png;base64,${chart.toString('base64')}`;
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`<!doctype html><html><head><style>
    * { box-sizing: border-box; margin: 0; }
    body { width: 1200px; height: 630px; font-family: -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background: #f4f5f7; color: #191919; display: grid; grid-template-columns: 430px 1fr; align-items: center; gap: 28px; padding: 48px; }
    .brand { display: flex; align-items: center; gap: 12px; font-weight: 700; font-size: 30px; color: #257de0; }
    .brand span { color: #191919; }
    h1 { font-size: 46px; line-height: 1.08; margin-top: 36px; letter-spacing: -0.5px; }
    p { font-size: 22px; line-height: 1.4; color: #4a4a4a; margin-top: 20px; }
    .tags { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 30px; }
    .tags b { font-size: 15px; font-weight: 600; padding: 6px 12px; border-radius: 16px; background: #e3effc; color: #1a5fae; }
    .shot { align-self: center; background: #fff; border: 1px solid #dcdcdc; border-radius: 12px; padding: 14px;
      box-shadow: 0 12px 36px rgba(0,0,0,.12); }
    .shot img { width: 100%; display: block; }
  </style></head><body>
    <div>
      <div class="brand">◇ <span>TaktLens</span></div>
      <h1>Find the bottleneck. Watch it move.</h1>
      <p>Line capacity planning in the browser: takt time, time study, line balancing, simulation and OEE.</p>
      <div class="tags"><b>Takt time</b><b>Line balancing</b><b>Monte Carlo</b><b>OEE</b></div>
    </div>
    <div class="shot"><img src="${img}" alt=""></div>
  </body></html>`);
  await page.waitForTimeout(200);
  await page.screenshot({ path: 'public/og-image.png' });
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
