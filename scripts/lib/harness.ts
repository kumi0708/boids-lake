/**
 * Headless capture harness: Vite's dev server + the locally installed Google
 * Chrome driven by playwright-core (no browser download needed).
 *
 * The app runs in `capture=1` mode, where nothing moves on its own; scripts
 * advance the simulation and render frames explicitly, so every image is
 * reproducible from its seed.
 */
import type { AddressInfo } from 'node:net';
import { createServer, type ViteDevServer } from 'vite';
import { chromium, type Browser, type Page } from 'playwright-core';

export interface Harness {
  server: ViteDevServer;
  browser: Browser;
  base: string;
  close(): Promise<void>;
}

export async function startHarness(): Promise<Harness> {
  const server = await createServer({
    root: process.cwd(),
    logLevel: 'warn',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
  });
  await server.listen();
  const addr = server.httpServer?.address() as AddressInfo;
  const base = `http://127.0.0.1:${addr.port}/`;
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL ?? 'chrome',
    headless: true,
    args: ['--force-color-profile=srgb', '--disable-gpu-vsync'],
  });
  return {
    server,
    browser,
    base,
    async close() {
      await browser.close();
      await server.close();
    },
  };
}

export interface PageOptions {
  width: number;
  height: number;
  dpr?: number;
  query?: string;
}

/** Open the app in capture mode and wait until it is ready. */
export async function openScene(h: Harness, o: PageOptions): Promise<Page> {
  const page = await h.browser.newPage({ viewport: { width: o.width, height: o.height }, deviceScaleFactor: o.dpr ?? 1 });
  page.on('pageerror', (e) => console.error('[page error]', e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.error('[console]', m.text());
  });
  const q = new URLSearchParams(o.query ?? '');
  if (!q.has('capture')) q.set('capture', '1');
  if (!q.has('seed')) q.set('seed', '7');
  if (!q.has('ui')) q.set('ui', '0');
  if (!q.has('lang')) q.set('lang', 'ja');
  await page.goto(`${h.base}?${q.toString()}`);
  await page.waitForFunction(() => (window as unknown as { __boids?: { ready: boolean } }).__boids?.ready === true);
  return page;
}

/** Advance and render at `fps` for `seconds` (keeps wing beats, ripples etc. in sync). */
export async function play(page: Page, seconds: number, fps = 30): Promise<void> {
  await page.evaluate(
    ([s, f]) => {
      const b = (window as unknown as { __boids: { advance(x: number): void; render(dt: number): void } }).__boids;
      const n = Math.round(s * f);
      for (let i = 0; i < n; i++) {
        b.advance(1 / f);
        b.render(1 / f);
      }
    },
    [seconds, fps] as const,
  );
}

export async function evalApi(page: Page, fn: string): Promise<unknown> {
  return page.evaluate(`(() => { const b = window.__boids; ${fn} })()`);
}
