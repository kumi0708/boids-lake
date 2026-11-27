/**
 * Captures every README image and GIF from the running app (headless Chrome).
 *
 *   node scripts/capture.ts            # everything
 *   node scripts/capture.ts hero rules # only some
 *
 * GIFs need ffmpeg on PATH (or FFMPEG_PATH=/path/to/ffmpeg).
 */
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import type { Page } from 'playwright-core';
import { openScene, play, startHarness, type Harness } from './lib/harness.ts';

const OUT = 'docs/images';
const TMP = 'tmp-capture';
const FFMPEG = process.env.FFMPEG_PATH ?? 'ffmpeg';
const only = new Set(process.argv.slice(2));
type Lang = 'ja' | 'en';
const LANGS: Lang[] = ['ja', 'en'];

const want = (name: string): boolean => only.size === 0 || only.has(name);

async function sizeOf(path: string): Promise<string> {
  const s = await stat(path);
  return `${(s.size / 1024).toFixed(0)} KB`;
}

/** Focus the bird/fish that best shows the three rules: ~6 neighbours, one inside personal space. */
async function focusTeacher(page: Page, kind: 'bird' | 'fish'): Promise<void> {
  await page.evaluate((k) => {
    const b = (window as any).__boids;
    const f = k === 'bird' ? b.world.birds : b.world.fish;
    let best = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < f.n; i++) {
      if (f.scripted[i]) continue;
      let c = 0;
      let close = 0;
      for (let j = 0; j < f.n; j++) {
        if (i === j) continue;
        const d = Math.hypot(f.x[i] - f.x[j], f.y[i] - f.y[j]);
        if (d < f.params.neighborRadius) c++;
        if (d < f.personal[i]) close++;
      }
      const score = (close >= 1 ? 10 : 0) - Math.abs(c - 6);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    b.setView({ focusKind: k, focus: best });
  }, kind);
}

async function startSkim(page: Page, fps = 30): Promise<void> {
  for (let k = 0; k < 900; k++) {
    if (await page.evaluate(() => (window as any).__boids.skim())) return;
    await play(page, 1 / fps, fps);
  }
  throw new Error('no swallow was ever in a position to skim');
}

async function still(h: Harness, file: string, query: string, opts: { size?: [number, number]; lang?: Lang; seconds?: number; before?: (p: Page) => Promise<void>; after?: (p: Page) => Promise<void> } = {}): Promise<void> {
  const [w, hgt] = opts.size ?? [1600, 900];
  const page = await openScene(h, { width: w, height: hgt, query: `${query}&lang=${opts.lang ?? 'ja'}` });
  if (opts.before) await opts.before(page);
  await play(page, opts.seconds ?? 2);
  if (opts.after) await opts.after(page);
  const jpeg = file.endsWith('.jpg');
  await page.screenshot({ path: file, type: jpeg ? 'jpeg' : 'png', ...(jpeg ? { quality: 88 } : {}) });
  await page.close();
  console.log('  ', file, await sizeOf(file));
}

async function gif(h: Harness, file: string, query: string, opts: { size: [number, number]; seconds: number; fps: number; lang?: Lang; before?: (p: Page) => Promise<void> }): Promise<void> {
  const page = await openScene(h, { width: opts.size[0], height: opts.size[1], query: `${query}&lang=${opts.lang ?? 'ja'}` });
  if (opts.before) await opts.before(page);
  const dir = `${TMP}/${file.replace(/[^a-z0-9-]/gi, '_')}`;
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const n = Math.round(opts.seconds * opts.fps);
  for (let i = 0; i < n; i++) {
    await play(page, 1 / opts.fps, opts.fps);
    await page.screenshot({ path: `${dir}/${String(i).padStart(4, '0')}.png` });
  }
  await page.close();
  const r = spawnSync(
    FFMPEG,
    [
      '-y',
      '-v',
      'error',
      '-framerate',
      String(opts.fps),
      '-i',
      `${dir}/%04d.png`,
      '-vf',
      'split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=3',
      '-loop',
      '0',
      file,
    ],
    { stdio: 'inherit' },
  );
  if (r.status !== 0) throw new Error(`ffmpeg failed for ${file}`);
  console.log('  ', file, await sizeOf(file));
}

/** Lay out PNG tiles with captions on a dark card (drawn in the browser so CJK text renders). */
async function compose(h: Harness, tiles: { file: string; caption: string }[], cols: number, tileW: number, tileH: number, out: string, title?: string): Promise<void> {
  const page = await h.browser.newPage({ viewport: { width: 400, height: 300 } });
  const data = await Promise.all(tiles.map(async (t) => ({ src: `data:image/png;base64,${(await readFile(t.file)).toString('base64')}`, caption: t.caption })));
  const url = await page.evaluate(
    async ({ data, cols, tileW, tileH, title }) => {
      const pad = 18;
      const capH = 40;
      const titleH = title ? 54 : 0;
      const rows = Math.ceil(data.length / cols);
      const W = cols * tileW + (cols + 1) * pad;
      const H = titleH + rows * (tileH + capH) + (rows + 1) * pad;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#14112a';
      ctx.beginPath();
      ctx.roundRect(0, 0, W, H, 22);
      ctx.fill();
      const font = 'system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';
      if (title) {
        ctx.fillStyle = '#f0efec';
        ctx.font = `600 26px ${font}`;
        ctx.fillText(title, pad + 4, pad + 30);
      }
      for (let i = 0; i < data.length; i++) {
        const img = new Image();
        img.src = data[i].src;
        await img.decode();
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = pad + col * (tileW + pad);
        const y = titleH + pad + row * (tileH + capH + pad);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x, y, tileW, tileH, 12);
        ctx.clip();
        ctx.drawImage(img, x, y, tileW, tileH);
        ctx.restore();
        ctx.fillStyle = '#e9e4f5';
        ctx.font = `600 19px ${font}`;
        ctx.fillText(data[i].caption, x + 4, y + tileH + 28);
      }
      return c.toDataURL('image/jpeg', 0.9);
    },
    { data, cols, tileW, tileH, title },
  );
  await writeFile(out, Buffer.from(url.split(',')[1], 'base64'));
  await page.close();
  console.log('  ', out, await sizeOf(out));
}

const T = {
  ja: {
    layers: [
      '① 空：グラデーション・星・太陽',
      '② 雲と3層の山並み（空気遠近法）',
      '③ 地層の断面と岸',
      '④ ツバメ（コードで描くスプライト）',
      '⑤ 水のベース（水深のグラデーション）',
      '⑥ 水面下の反射（1px 行ずつ揺らす）',
      '⑦ コースティクス・光の筋・魚・水草',
      '⑧ 水面・前景・ホタル・ビネット',
    ],
    layersTitle: '描画レイヤーの重ね順（静的レイヤーはリサイズ時に1回だけ描いてキャッシュ）',
    pitfalls: ['OK：個体差あり＋振り子のゴール', '個体差なし → 格子状の列になる', '画面端の壁 → 壁際に押し付けられる', '結合が強すぎる → 団子になる'],
    pitfallsTitle: 'よくある失敗（パネルのスイッチでそのまま再現できます）',
    sprites: {
      title: 'すべてコードで描いたスプライト（画像ファイルなし）',
      bird: 'ツバメ：羽ばたき 8 コマ ＋ 滑空 1 コマ（上げた手前の翼は裏側の明るい色）',
      glide: '滑空',
      pitch: '向き（左右反転）× ピッチ 3 種（−15° / 0° / +15°）',
      fish: '魚：尾びれ 8 コマ（横から見た尾の振りは「幅の伸び縮み」に見える）',
      flash: 'ターン中は銀色の体側が光る（白いシルエットを加算合成）',
    },
  },
  en: {
    layers: [
      '① Sky: gradient, stars, sun',
      '② Clouds, three mountain ranges',
      '③ Earth cross-section and banks',
      '④ Swallows (procedural sprites)',
      '⑤ Water base (depth gradient)',
      '⑥ Reflection (wavy 1-px rows)',
      '⑦ Caustics, light shafts, fish, weeds',
      '⑧ Surface, foreground, fireflies, vignette',
    ],
    layersTitle: 'Render layers in drawing order (static layers are painted once per resize and cached)',
    pitfalls: ['OK: per-agent traits + swinging goal', 'Identical agents → rows (a lattice)', 'Walls at the edges → pressed along them', 'Too much cohesion → a tight ball'],
    pitfallsTitle: 'Common pitfalls (each one is a switch in the panel)',
    sprites: {
      title: 'Every sprite is drawn in code (no image files)',
      bird: 'Swallow: 8 flap frames + 1 glide frame (the raised near wing shows its pale underside)',
      glide: 'glide',
      pitch: 'Facing (mirrored) × three pitch looks (−15° / 0° / +15°)',
      fish: 'Fish: 8 tail frames (seen from the side, the tail sweep shows as the fin narrowing)',
      flash: 'Turning fish flash: a white silhouette added on top',
    },
  },
};

async function spriteSheet(h: Harness, lang: Lang, out: string): Promise<void> {
  const page = await openScene(h, { width: 800, height: 450, query: `lang=${lang}` });
  const S = T[lang].sprites;
  const url = await page.evaluate(async (S) => {
    const modulePath = '/src/render/sprites.ts';
    const m = await import(/* @vite-ignore */ modulePath);
    const kb = 9;
    const kf = 11;
    const bird = m.buildBirdAtlas(kb);
    const fish = m.buildFishAtlas(kf);
    const W = 1700;
    const H = 950;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#2a2350');
    bg.addColorStop(0.55, '#3b2d5f');
    bg.addColorStop(1, '#174a63');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(0, 0, W, H, 22);
    ctx.fill();
    const font = 'system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';
    const text = (s: string, x: number, y: number, size = 20, color = '#f0efec', weight = 600): void => {
      ctx.fillStyle = color;
      ctx.font = `${weight} ${size}px ${font}`;
      ctx.fillText(s, x, y);
    };
    text(S.title, 28, 46, 27);
    // Bird flap row.
    text(S.bird, 28, 98, 19, '#e9e4f5');
    for (let f = 0; f < bird.frames.length; f++) {
      const fr = bird.frames[f];
      const x = 28 + f * 184;
      ctx.drawImage(bird.canvas, fr.sx, fr.sy, fr.sw, fr.sh, x, 112, fr.sw, fr.sh);
      text(f < 8 ? String(f) : S.glide, x + fr.sw / 2 - 8, 112 + fr.sh + 18, 15, '#c3c2b7', 500);
    }
    // Facing × pitch.
    text(S.pitch, 28, 330, 19, '#e9e4f5');
    const fr = bird.frames[1];
    let px = 60;
    for (const face of [1, -1]) {
      for (const tilt of [-15, 0, 15]) {
        ctx.save();
        ctx.translate(px + fr.ox, 350 + fr.oy);
        const a = (-tilt * Math.PI) / 180 * face;
        ctx.rotate(a);
        ctx.scale(face, 1);
        ctx.drawImage(bird.canvas, fr.sx, fr.sy, fr.sw, fr.sh, -fr.ox, -fr.oy, fr.sw, fr.sh);
        ctx.restore();
        text(`${face > 0 ? '→' : '←'} ${tilt > 0 ? '+' : tilt < 0 ? '−' : ''}${Math.abs(tilt)}°`, px + fr.ox - 26, 350 + fr.sh + 16, 15, '#c3c2b7', 500);
        px += 260;
      }
    }
    // Fish rows.
    text(S.fish, 28, 598, 19, '#e9e4f5');
    for (let f = 0; f < 8; f++) {
      const ff = fish.frames[f];
      const x = 28 + f * 206;
      ctx.drawImage(fish.canvas, ff.sx, ff.sy, ff.sw, ff.sh, x, 620, ff.sw, ff.sh);
      text(String(f), x + ff.sw / 2 - 4, 620 + ff.sh + 20, 15, '#c3c2b7', 500);
    }
    text(S.flash, 28, 800, 19, '#e9e4f5');
    for (let f = 0; f < 8; f++) {
      const ff = fish.frames[f];
      const fl = fish.frames[f + 8];
      const x = 28 + f * 206;
      ctx.drawImage(fish.canvas, ff.sx, ff.sy, ff.sw, ff.sh, x, 822, ff.sw, ff.sh);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.25 + (0.6 * f) / 7;
      ctx.drawImage(fish.canvas, fl.sx, fl.sy, fl.sw, fl.sh, x, 822, fl.sw, fl.sh);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      text(`${Math.round((0.25 + (0.6 * f) / 7) * 100)}%`, x + ff.sw / 2 - 14, 822 + ff.sh + 20, 15, '#c3c2b7', 500);
    }
    return c.toDataURL('image/jpeg', 0.92);
  }, S);
  await writeFile(out, Buffer.from(url.split(',')[1], 'base64'));
  await page.close();
  console.log('  ', out, await sizeOf(out));
}

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  await mkdir(TMP, { recursive: true });
  const h = await startHarness();
  try {
    if (want('hero')) await still(h, `${OUT}/hero.jpg`, 'seed=7');
    // Link-preview card (og:image) served by GitHub Pages.
    if (want('og')) await still(h, 'public/og.jpg', 'seed=7', { size: [1200, 630] });
    if (want('walls')) await still(h, `${OUT}/walls.jpg`, 'seed=7&walls=1');
    for (const lang of LANGS) {
      if (want('rules')) {
        await still(h, `${OUT}/rules-${lang}.jpg`, 'seed=7&debug=1&follow=1', {
          lang,
          before: (p) => focusTeacher(p, 'bird'),
          seconds: 1,
        });
      }
      if (want('goal')) await still(h, `${OUT}/goal-${lang}.jpg`, 'seed=7&goalPath=1&spots=1', { lang });
      if (want('grid')) {
        await still(h, `${OUT}/grid-${lang}.jpg`, 'seed=7&grid=1&debug=1&birds=150', { lang, before: (p) => focusTeacher(p, 'bird'), seconds: 1.5 });
      }
      if (want('scare')) {
        await still(h, `${OUT}/scare-${lang}.jpg`, 'seed=7&debug=1&kind=fish', {
          lang,
          seconds: 0.3,
          before: async (p) => {
            await play(p, 1);
            await p.evaluate(() => {
              const b = (window as any).__boids;
              const f = b.world.fish;
              let cx = 0;
              let cy = 0;
              for (let i = 0; i < f.n; i++) {
                cx += f.x[i];
                cy += f.y[i];
              }
              cx /= f.n;
              cy /= f.n;
              const px = cx - 6;
              const py = Math.max(178, cy - 14);
              b.pointer(px, py, true);
              b.setCamera(2.1, cx, cy - 2);
              let best = 0;
              let bd = Infinity;
              for (let i = 0; i < f.n; i++) {
                const d = Math.hypot(f.x[i] - px, f.y[i] - py);
                if (d < bd && d > 8) {
                  bd = d;
                  best = i;
                }
              }
              b.setView({ focusKind: 'fish', focus: best });
            });
          },
        });
      }
      if (want('ui')) {
        await still(h, `${OUT}/ui-${lang}.jpg`, 'seed=7&ui=1&panel=1&debug=1', { lang, before: (p) => focusTeacher(p, 'bird') });
      }
      if (want('layers')) {
        const stages = [1, 3, 4, 5, 6, 7, 9, 0];
        const tiles: { file: string; caption: string }[] = [];
        for (let i = 0; i < stages.length; i++) {
          const file = `${TMP}/layer-${i}.png`;
          await still(h, file, `seed=7&layers=${stages[i]}`, { size: [640, 360] });
          tiles.push({ file, caption: T[lang].layers[i] });
        }
        await compose(h, tiles, 4, 640, 360, `${OUT}/layers-${lang}.jpg`, T[lang].layersTitle);
      }
      if (want('pitfalls')) {
        const cases: [string, number][] = [
          ['', 4],
          ['&pitfall=identical', 4],
          ['&pitfall=edgeWalls', 6],
          ['&pitfall=cohesion', 5],
        ];
        const tiles: { file: string; caption: string }[] = [];
        for (let i = 0; i < cases.length; i++) {
          const file = `${TMP}/pitfall-${i}.png`;
          await still(h, file, `seed=7${cases[i][0]}`, { size: [800, 450], seconds: cases[i][1] });
          tiles.push({ file, caption: T[lang].pitfalls[i] });
        }
        await compose(h, tiles, 2, 800, 450, `${OUT}/pitfalls-${lang}.jpg`, T[lang].pitfallsTitle);
      }
      if (want('sprites')) await spriteSheet(h, lang, `${OUT}/sprites-${lang}.jpg`);
      if (want('debuggif')) {
        await gif(h, `${OUT}/debug-${lang}.gif`, 'seed=7&debug=1&follow=1', {
          lang,
          size: [560, 315],
          seconds: 3.5,
          fps: 12,
          before: async (p) => {
            await focusTeacher(p, 'bird');
            await play(p, 0.5);
          },
        });
      }
    }
    if (want('herogif')) {
      await gif(h, `${OUT}/hero.gif`, 'seed=7', {
        size: [720, 405],
        seconds: 6,
        fps: 15,
        before: async (p) => {
          await play(p, 1.2);
          await startSkim(p);
          await play(p, 0.2);
        },
      });
    }
    if (want('skimgif')) {
      await gif(h, `${OUT}/skim.gif`, 'seed=11&cam=1.7,285,192', {
        size: [640, 360],
        seconds: 4,
        fps: 15,
        before: async (p) => {
          await play(p, 0.5);
          await startSkim(p);
        },
      });
    }
  } finally {
    await h.close();
  }
}

await main();
