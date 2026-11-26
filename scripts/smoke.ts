/**
 * Smoke test of the production build: serves dist/ with `vite preview`, opens
 * it in headless Chrome, lets it run, toggles the debug view and fails on any
 * page error.
 *
 *   npm run smoke                      # builds, then checks dist/
 *   node scripts/smoke.ts <url> [png]  # checks a deployed site instead
 */
import { preview, type PreviewServer } from 'vite';
import { chromium } from 'playwright-core';

const [target, shot] = process.argv.slice(2);
let server: PreviewServer | null = null;
let url = target;
if (!url) {
  server = await preview({ root: process.cwd(), preview: { port: 0, host: '127.0.0.1' }, logLevel: 'warn' });
  url = server.resolvedUrls?.local[0] ?? '';
}
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome', headless: true });
const errors: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(`${url}${url.includes('?') ? '&' : '?'}seed=7&lang=en`);
  await page.waitForFunction(() => (window as unknown as { __boids?: { ready: boolean } }).__boids?.ready === true, null, { timeout: 20000 });
  await page.waitForTimeout(2500);
  await page.keyboard.press('Space');
  await page.waitForTimeout(500);
  const state = await page.evaluate(() => {
    const b = (window as unknown as { __boids: { world: { t: number; birds: { n: number }; fish: { n: number } }; app: { renderer: { frameMs: number } } } }).__boids;
    return { simTime: Number(b.world.t.toFixed(1)), birds: b.world.birds.n, fish: b.world.fish.n, frameMs: Number(b.app.renderer.frameMs.toFixed(1)) };
  });
  if (shot) await page.screenshot({ path: shot });
  console.log(JSON.stringify({ url, state, errors }));
  if (errors.length || state.simTime < 19) process.exitCode = 1;
} finally {
  await browser.close();
  await server?.close();
}
