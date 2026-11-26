/**
 * Quick screenshot for development:
 *   node scripts/shot.ts "debug=1&kind=bird" out.png [width] [height] [seconds]
 */
import { openScene, play, startHarness } from './lib/harness.ts';

const [query = '', out = 'shot.png', w = '1600', h = '900', secs = '2', js = ''] = process.argv.slice(2);
const harness = await startHarness();
try {
  const page = await openScene(harness, { width: Number(w), height: Number(h), query });
  if (js) await page.evaluate(`(() => { const b = window.__boids; ${js} })()`);
  await play(page, Number(secs));
  await page.screenshot({ path: out });
  console.log('saved', out);
} finally {
  await harness.close();
}
