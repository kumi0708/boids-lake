/**
 * Runs the simulation headlessly in Node and writes the README charts
 * (docs/images/chart-*-{ja,en}.svg) plus docs/images/metrics.json.
 *
 *   node scripts/charts.ts
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { LakeWorld } from '../src/sim/world.ts';
import { SKIM } from '../src/sim/skim.ts';
import { SWALLOWS, WORLD } from '../src/sim/params.ts';
import { Rng } from '../src/sim/rng.ts';
import { SpatialGrid } from '../src/sim/grid.ts';
import { INK, SERIES, renderChart, type Chart } from './lib/svgchart.ts';

const OUT = 'docs/images';
const DT = 1 / 60;
type Lang = 'ja' | 'en';
const LANGS: Lang[] = ['ja', 'en'];
const r1 = (v: number): number => Math.round(v * 10) / 10;

// ---------------------------------------------------------------------------
// 1. Goal speed profile: constant-speed lap vs pendulum swing
function speedRun(mode: 'swing' | 'lap'): { flock: [number, number][]; goal: [number, number][]; mean: number; min: number; max: number } {
  const w = new LakeWorld({ seed: 1, autoSkim: false, goalMode: mode });
  const flock: [number, number][] = [];
  const goal: [number, number][] = [];
  const g = { x: 0, y: 0, vx: 0, vy: 0 };
  let sum = 0;
  let min = Infinity;
  let max = 0;
  for (let k = 0; k < 12 * 60; k++) {
    w.step();
    const b = w.birds;
    let vx = 0;
    let sp = 0;
    for (let i = 0; i < b.n; i++) {
      vx += b.vx[i];
      sp += Math.hypot(b.vx[i], b.vy[i]);
    }
    vx /= b.n;
    sp /= b.n;
    sum += sp;
    min = Math.min(min, sp);
    max = Math.max(max, sp);
    b.path.at(w.t, g);
    if (k % 2 === 0) {
      flock.push([k * DT, vx]);
      goal.push([k * DT, g.vx]);
    }
  }
  return { flock, goal, mean: sum / (12 * 60), min, max };
}

// ---------------------------------------------------------------------------
// 2. Scaring the fish (the article's skim test)
function skimRun(withThreat: boolean): { depth: number[]; scared: number } {
  const w = new LakeWorld({ seed: 3, autoSkim: false, skyScare: false });
  const th = { x: 150, y: WORLD.surfaceY - 2 };
  if (withThreat) w.extraFishThreats.push(th);
  const depth: number[] = [];
  for (let k = 0; k < 8 * 60; k++) {
    const u = (k * DT) / SKIM.duration;
    th.x = u <= 1 ? 150 + (420 - 150) * u : 1e6;
    w.step();
    let s = 0;
    for (let i = 0; i < w.fish.n; i++) s += w.fish.y[i];
    depth.push(s / w.fish.n - WORLD.surfaceY);
  }
  let scared = 0;
  for (let i = 0; i < w.fish.n; i++) scared += w.fish.scaredEver[i];
  return { depth, scared };
}

// ---------------------------------------------------------------------------
// 3. Neighbour search: spatial grid vs brute force
function gridRun(n: number, useGrid: boolean): { checks: number; ms: number } {
  const w = new LakeWorld({ seed: 5, birds: n, fish: 2, autoSkim: false, useGrid });
  let checks = 0;
  let ms = 0;
  const ticks = 120;
  for (let k = 0; k < ticks; k++) {
    w.step();
    checks += w.birds.stats.checks;
    ms += w.birds.stats.ms;
  }
  return { checks: checks / ticks, ms: ms / ticks };
}

/**
 * The same grid, but with agents spread at a constant density (≈ 8 neighbours
 * inside 30 px), as in a big open world: here the grid turns O(n²) into O(n).
 */
function uniformGridChecks(n: number): number {
  const R = 30;
  const density = 8 / (Math.PI * R * R);
  const side = Math.sqrt(n / density);
  const rng = new Rng(n);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = rng.next() * side;
    y[i] = rng.next() * side;
  }
  const g = new SpatialGrid();
  g.build(x, y, n, R, null);
  let checks = 0;
  for (let i = 0; i < n; i++) {
    const gx = g.cellX(x[i]);
    const gy = g.cellY(y[i]);
    for (let cy = Math.max(0, gy - 1); cy <= Math.min(g.rows - 1, gy + 1); cy++) {
      for (let cx = Math.max(0, gx - 1); cx <= Math.min(g.cols - 1, gx + 1); cx++) checks += g.cellCount[cy * g.cols + cx];
    }
    checks -= 1;
  }
  return checks;
}

// ---------------------------------------------------------------------------
// 4. Facing: sign of x speed vs hysteresis
function facingRun(): { vx: [number, number][]; naive: number[]; hyst: number[]; naivePerBird: number; hystPerBird: number; agent: number } {
  const w = new LakeWorld({ seed: 2, autoSkim: false });
  const b = w.birds;
  const n = b.n;
  const lastSign = Array.from({ length: n }, (_, i) => Math.sign(b.vx[i]) || 1);
  const lastFacing = Array.from({ length: n }, (_, i) => b.facing[i]);
  const naiveCount = new Array<number>(n).fill(0);
  const hystCount = new Array<number>(n).fill(0);
  const series: { vx: [number, number][]; naive: number[]; hyst: number[] }[] = Array.from({ length: n }, () => ({ vx: [], naive: [], hyst: [] }));
  for (let k = 0; k < 12 * 60; k++) {
    w.step();
    const t = (k + 1) * DT;
    for (let i = 0; i < n; i++) {
      const s = Math.sign(b.vx[i]) || lastSign[i];
      if (s !== lastSign[i]) {
        naiveCount[i]++;
        series[i].naive.push(t);
        lastSign[i] = s;
      }
      if (b.facing[i] !== lastFacing[i]) {
        hystCount[i]++;
        series[i].hyst.push(t);
        lastFacing[i] = b.facing[i];
      }
      series[i].vx.push([t, b.vx[i]]);
    }
  }
  // Show the bird whose naive facing flickers the most.
  let agent = 0;
  for (let i = 1; i < n; i++) if (naiveCount[i] - hystCount[i] > naiveCount[agent] - hystCount[agent]) agent = i;
  const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
  return {
    vx: series[agent].vx,
    naive: series[agent].naive,
    hyst: series[agent].hyst,
    naivePerBird: sum(naiveCount) / n,
    hystPerBird: sum(hystCount) / n,
    agent,
  };
}

// ---------------------------------------------------------------------------
// 5. Per-agent lag distribution: lag = min(r^1.6, 0.8) · L
function lagHistogram(): { bins: { x0: number; x1: number; y: number }[]; capShare: number } {
  const L = SWALLOWS.goal.lag;
  const rng = new Rng(42);
  const N = 20000;
  const binsN = 22;
  const counts = new Array<number>(binsN).fill(0);
  let atCap = 0;
  for (let i = 0; i < N; i++) {
    const p = Math.pow(rng.next(), 1.6);
    if (p >= 0.8) atCap++;
    const lag = Math.min(p, 0.8) * L;
    counts[Math.min(binsN - 1, Math.floor((lag / (0.8 * L)) * (binsN - 1)))]++;
  }
  const w = (0.8 * L) / (binsN - 1);
  return { bins: counts.map((c, i) => ({ x0: i * w, x1: (i + 1) * w, y: (100 * c) / N })), capShare: atCap / N };
}

// ---------------------------------------------------------------------------
const TXT = {
  ja: {
    speedTitle: 'ゴールの動かし方で、群れの速度がどう変わるか',
    speedSub: '群れ全体の平均 x 速度（12 秒）。等速のゴールは端で一気に反転し、振り子は滑らかに減速・加速する。',
    lap: '等速の周回（失敗例）',
    swing: '振り子のスイング（記事の方法）',
    flockVx: '群れの平均 x 速度',
    goalVx: 'ゴールの x 速度',
    time: '時間（秒）',
    vxAxis: 'x 速度（px/s）',
    scareTitle: 'ツバメが水面をかすめると、魚の群れが沈んで戻る',
    scareSub: (s: number) => `脅威が 1.5 秒で湖を横切ったとき（20 匹中 ${s} 匹が驚いた）と、何もしないときの群れの平均の深さ`,
    withThreat: 'かすめた場合',
    noThreat: '何もしない場合',
    skimBand: 'かすめている 1.5 秒間',
    depthAxis: '平均の深さ（水面から px）',
    gridTitle: '空間グリッドで距離チェックが何回減るか',
    gridSub: '1 tick の距離チェック回数（両軸とも対数）。セル＝近傍半径 30 px、自分の周囲 3×3 セルだけを見る。',
    brute: '総当たり n(n−1)',
    gridL: 'グリッド：この湖（群れが1本の軌道に集まる）',
    gridU: 'グリッド：一定の密度で広がる場合',
    birdsAxis: 'ツバメの数（対数軸）',
    checksAxis: '距離チェック / tick',
    facingTitle: 'スプライトの向き：符号だけで決めるとチラつく',
    facingSub: (a: number, b: number) => `1 羽の x 速度。12 秒あたりの向きの切り替え（全羽平均）：符号のみ ${a} 回 → ヒステリシス ${b} 回`,
    vx: 'x 速度',
    band: '±6 px/s（反転のしきい値）',
    naive: '符号のみ',
    hyst: 'ヒステリシス',
    lagTitle: '個体ごとの遅れ：lag = min(r^1.6, 0.8) × L',
    lagSub: (c: number) => `ツバメ（L = 1.34 秒）の遅れの分布。多くは小さく、${c}% は上限 0.8L ≈ 1.07 秒に張り付く。`,
    lagAxis: '遅れ（秒）',
    shareAxis: '個体の割合（%）',
    capNote: '上限 0.8·L',
    foot: '出典：このリポジトリのシミュレーションを Node で実行して計測（scripts/charts.ts）',
  },
  en: {
    speedTitle: 'How the goal’s motion shapes the flock’s speed',
    speedSub: 'Mean x speed of the whole flock over 12 s. A constant-speed goal flips at the ends; the pendulum slows down and speeds up smoothly.',
    lap: 'Constant-speed lap (pitfall)',
    swing: 'Pendulum swing (the article’s fix)',
    flockVx: 'Flock mean x speed',
    goalVx: 'Goal x speed',
    time: 'Time (s)',
    vxAxis: 'x speed (px/s)',
    scareTitle: 'A swallow skims the lake: the school sinks, then recovers',
    scareSub: (s: number) => `Mean depth of the school when a threat crosses the lake in 1.5 s (${s} of 20 fish scared), vs. the same run without it`,
    withThreat: 'With the skim',
    noThreat: 'Without',
    skimBand: 'skim (1.5 s)',
    depthAxis: 'Mean depth (px below surface)',
    gridTitle: 'How many distance checks the spatial grid saves',
    gridSub: 'Distance checks per tick (both axes log). Cells are the 30 px neighbour radius; each agent only checks its 3×3 block.',
    brute: 'Brute force n(n−1)',
    gridL: 'Grid: this lake (the flock crowds one path)',
    gridU: 'Grid: agents spread at constant density',
    birdsAxis: 'Number of swallows (log scale)',
    checksAxis: 'Distance checks / tick',
    facingTitle: 'Sprite facing: the sign of x speed alone flickers',
    facingSub: (a: number, b: number) => `x speed of one bird. Facing flips per 12 s (flock average): sign only ${a} → with hysteresis ${b}`,
    vx: 'x speed',
    band: '±6 px/s flip threshold',
    naive: 'Sign only',
    hyst: 'Hysteresis',
    lagTitle: 'Per-agent lag: lag = min(r^1.6, 0.8) × L',
    lagSub: (c: number) => `Distribution of the swallows’ lag (L = 1.34 s). Most lags are small; ${c}% sit at the 0.8·L ≈ 1.07 s cap.`,
    lagAxis: 'Lag (s)',
    shareAxis: 'Share of agents (%)',
    capNote: '0.8·L cap',
    foot: 'Source: this repository’s simulation run in Node (scripts/charts.ts)',
  },
};

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  const lap = speedRun('lap');
  const swing = speedRun('swing');
  const withT = skimRun(true);
  const without = skimRun(false);
  const diff = withT.depth.map((d, k) => d - without.depth[k]);
  const at = (s: number): number => diff[Math.round(s * 60) - 1];
  let peak = 0;
  let peakT = 0;
  diff.forEach((d, k) => {
    if (d > peak) {
      peak = d;
      peakT = (k + 1) * DT;
    }
  });
  const sizes = [24, 48, 96, 192, 384, 768];
  const grid = sizes.map((n) => ({ n, grid: gridRun(n, true), brute: gridRun(n, false), uniform: uniformGridChecks(n) }));
  const facing = facingRun();
  const lag = lagHistogram();

  const metrics = {
    birdSpeed: { mean: r1(swing.mean), turn: r1(swing.min), fastest: r1(swing.max) },
    lapSpeed: { mean: r1(lap.mean), turn: r1(lap.min), fastest: r1(lap.max) },
    scare: { scared: withT.scared, of: 20, peak: r1(peak), peakAt: r1(peakT), offAt5s: r1(at(5)) },
    grid: grid.map((g) => ({
      n: g.n,
      gridChecks: Math.round(g.grid.checks),
      bruteChecks: Math.round(g.brute.checks),
      uniformGridChecks: g.uniform,
      gridMs: Math.round(g.grid.ms * 1000) / 1000,
      bruteMs: Math.round(g.brute.ms * 1000) / 1000,
    })),
    facing: { signFlipsPerBird: r1(facing.naivePerBird), hysteresisFlipsPerBird: r1(facing.hystPerBird) },
    lag: { capShare: Math.round(lag.capShare * 1000) / 10 },
  };
  await writeFile(`${OUT}/metrics.json`, JSON.stringify(metrics, null, 2) + '\n');
  console.log(JSON.stringify(metrics, null, 2));

  for (const lang of LANGS) {
    const T = TXT[lang];
    const speedPanel = (title: string, run: typeof lap): Chart['panels'][number] => ({
      title,
      height: 150,
      x: [0, 12],
      y: [-220, 220],
      xTicks: [0, 2, 4, 6, 8, 10, 12],
      yTicks: [-200, -100, 0, 100, 200],
      yLabel: T.vxAxis,
      lines: [
        { name: T.goalVx, color: INK.muted, points: run.goal, dash: '5 5', width: 1.5, label: T.goalVx },
        { name: T.flockVx, color: SERIES.blue, points: run.flock, label: T.flockVx },
      ],
    });
    const speedChart: Chart = {
      width: 880,
      title: T.speedTitle,
      subtitle: T.speedSub,
      legend: [
        { name: T.flockVx, color: SERIES.blue },
        { name: T.goalVx, color: INK.muted, dash: '5 5' },
      ],
      panels: [speedPanel(T.lap, lap), { ...speedPanel(T.swing, swing), xLabel: T.time }],
      footnote: T.foot,
    };
    await writeFile(`${OUT}/chart-speed-${lang}.svg`, renderChart(speedChart));

    const scareChart: Chart = {
      width: 880,
      title: T.scareTitle,
      subtitle: T.scareSub(withT.scared),
      legend: [
        { name: T.withThreat, color: SERIES.orange },
        { name: T.noThreat, color: SERIES.blue },
      ],
      panels: [
        {
          height: 220,
          x: [0, 8],
          y: [26, 56],
          yInvert: true,
          xTicks: [0, 1, 2, 3, 4, 5, 6, 7, 8],
          yTicks: [30, 35, 40, 45, 50, 55],
          yLabel: T.depthAxis,
          xLabel: T.time,
          bands: [{ x0: 0, x1: SKIM.duration, label: T.skimBand }],
          lines: [
            { name: T.noThreat, color: SERIES.blue, points: without.depth.map((d, k) => [(k + 1) * DT, d]), label: T.noThreat },
            { name: T.withThreat, color: SERIES.orange, points: withT.depth.map((d, k) => [(k + 1) * DT, d]), label: T.withThreat },
          ],
          notes: [
            {
              x: peakT,
              y: withT.depth[Math.round(peakT * 60) - 1],
              text: lang === 'ja' ? `最大 +${r1(peak)} px 深く（${r1(peakT)} 秒）` : `+${r1(peak)} px deeper at ${r1(peakT)} s`,
              dx: 14,
              dy: 18,
              leader: true,
            },
            {
              x: 5,
              y: withT.depth[5 * 60 - 1],
              text: lang === 'ja' ? `5 秒後の差 ${r1(at(5))} px` : `${r1(at(5))} px apart at 5 s`,
              dx: 10,
              dy: -16,
              leader: true,
            },
          ],
        },
      ],
      footnote: T.foot,
    };
    await writeFile(`${OUT}/chart-scare-${lang}.svg`, renderChart(scareChart));

    const maxChecks = Math.max(...grid.map((g) => g.brute.checks));
    const last = grid[grid.length - 1];
    const ratioLake = (last.brute.checks / last.grid.checks).toFixed(1);
    const ratioUni = Math.round(last.brute.checks / last.uniform);
    const gridChart: Chart = {
      width: 920,
      padRight: lang === 'ja' ? 176 : 214,
      title: T.gridTitle,
      subtitle: T.gridSub,
      legend: [
        { name: T.brute, color: SERIES.orange },
        { name: T.gridL, color: SERIES.blue },
        { name: T.gridU, color: SERIES.aqua },
      ],
      panels: [
        {
          height: 260,
          x: [20, 900],
          y: [100, maxChecks * 1.6],
          xLog: true,
          yLog: true,
          xTicks: sizes,
          yTicks: [1e3, 1e4, 1e5, 1e6],
          yFmt: (v) => (v >= 1e6 ? `${v / 1e6}M` : v >= 1e3 ? `${v / 1e3}k` : String(v)),
          yLabel: T.checksAxis,
          xLabel: T.birdsAxis,
          lines: [
            { name: T.brute, color: SERIES.orange, points: grid.map((g) => [g.n, g.brute.checks]), label: T.brute },
            { name: T.gridL, color: SERIES.blue, points: grid.map((g) => [g.n, g.grid.checks]), label: lang === 'ja' ? `この湖（1/${ratioLake}）` : `this lake (${ratioLake}× fewer)` },
            { name: T.gridU, color: SERIES.aqua, points: grid.map((g) => [g.n, g.uniform]), label: lang === 'ja' ? `一定の密度（1/${ratioUni}）` : `constant density (${ratioUni}× fewer)` },
          ],
          markers: [
            ...grid.map((g) => ({ x: g.n, y: g.brute.checks, color: SERIES.orange })),
            ...grid.map((g) => ({ x: g.n, y: g.grid.checks, color: SERIES.blue })),
            ...grid.map((g) => ({ x: g.n, y: g.uniform, color: SERIES.aqua })),
          ],
        },
      ],
      footnote: T.foot,
    };
    await writeFile(`${OUT}/chart-grid-${lang}.svg`, renderChart(gridChart));

    const facingChart: Chart = {
      width: 880,
      title: T.facingTitle,
      subtitle: T.facingSub(r1(facing.naivePerBird), r1(facing.hystPerBird)),
      legend: [
        { name: T.vx, color: SERIES.blue },
        { name: T.naive, color: SERIES.orange, kind: 'bar' },
        { name: T.hyst, color: SERIES.aqua, kind: 'bar' },
      ],
      panels: [
        {
          height: 170,
          x: [0, 12],
          y: [-240, 240],
          xTicks: [0, 2, 4, 6, 8, 10, 12],
          yTicks: [-200, -100, 0, 100, 200],
          yLabel: T.vxAxis,
          xLabel: T.time,
          hbands: [{ y0: -6, y1: 6, label: T.band }],
          lines: [{ name: T.vx, color: SERIES.blue, points: facing.vx.filter((_, k) => k % 2 === 0) }],
          strips: [
            { label: `${T.naive} (${facing.naive.length})`, color: SERIES.orange, xs: facing.naive },
            { label: `${T.hyst} (${facing.hyst.length})`, color: SERIES.aqua, xs: facing.hyst },
          ],
        },
      ],
      footnote: T.foot,
    };
    await writeFile(`${OUT}/chart-facing-${lang}.svg`, renderChart(facingChart));

    const capPct = Math.round(lag.capShare * 1000) / 10;
    const lagChart: Chart = {
      width: 880,
      title: T.lagTitle,
      subtitle: T.lagSub(capPct),
      panels: [
        {
          height: 180,
          x: [0, 0.8 * SWALLOWS.goal.lag * (23 / 21)],
          y: [0, Math.ceil(Math.max(...lag.bins.map((b) => b.y)) / 5) * 5],
          xTicks: [0, 0.2, 0.4, 0.6, 0.8, 1.0],
          yTicks: [0, 5, 10, 15, 20, 25, 30].filter((v) => v <= Math.ceil(Math.max(...lag.bins.map((b) => b.y)) / 5) * 5),
          xFmt: (v) => v.toFixed(1),
          yLabel: T.shareAxis,
          xLabel: T.lagAxis,
          bars: { color: SERIES.blue, bins: lag.bins },
          notes: [{ x: 0.8 * SWALLOWS.goal.lag, y: lag.bins[lag.bins.length - 1].y, text: T.capNote, dx: -8, dy: -8, anchor: 'end' }],
        },
      ],
      footnote: T.foot,
    };
    await writeFile(`${OUT}/chart-lag-${lang}.svg`, renderChart(lagChart));
  }
  console.log('charts written to', OUT);
}

await main();
