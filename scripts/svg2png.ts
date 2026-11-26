/** Render SVG files to PNG for a quick visual check: node scripts/svg2png.ts out-dir a.svg b.svg ... */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { chromium } from 'playwright-core';

const [outDir, ...files] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1.5 });
  for (const f of files) {
    const svg = await readFile(f, 'utf8');
    await page.setContent(`<html><body style="margin:0;background:#fff">${svg}</body></html>`);
    const el = await page.$('svg');
    if (!el) continue;
    const out = `${outDir}/${basename(f, '.svg')}.png`;
    await el.screenshot({ path: out });
    console.log(out);
  }
} finally {
  await browser.close();
}
