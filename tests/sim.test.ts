import { describe, expect, it } from 'vitest';
import { Flock, type FlockSettings } from '../src/sim/flock.ts';
import { FACING_HOLD_TICKS, nextFacing, nextPitch } from '../src/sim/facing.ts';
import { GoalPath, type GoalSample } from '../src/sim/goal.ts';
import { SWALLOWS, WORLD, cloneSpecies } from '../src/sim/params.ts';
import { LakeWorld } from '../src/sim/world.ts';
import { SKIM } from '../src/sim/skim.ts';

const DT = 1 / 60;
const sample = (): GoalSample => ({ x: 0, y: 0, vx: 0, vy: 0 });

function settings(over: Partial<FlockSettings> = {}): FlockSettings {
  return { individuality: true, goalMode: 'swing', edgeWalls: null, useGrid: true, facingHold: true, ...over };
}

/** Two identical swallows started 4 px apart, flown for 12 s. */
function flyPair(rulesOn: boolean): { min: number; max: number; final: number } {
  const p = cloneSpecies(SWALLOWS);
  p.count = 0;
  if (!rulesOn) {
    p.separation = 0;
    p.alignment = 0;
    p.cohesion = 0;
  }
  const f = new Flock(p, settings({ individuality: false }), 1);
  f.setCount(2, 0);
  const g = f.spotOf(0, 0, sample());
  f.x[0] = g.x - 2;
  f.x[1] = g.x + 2;
  f.y[0] = f.y[1] = g.y;
  f.vx[0] = f.vx[1] = g.vx;
  f.vy[0] = f.vy[1] = g.vy;
  let t = 0;
  let min = Infinity;
  let max = 0;
  let d = 0;
  for (let k = 0; k < 12 * 60; k++) {
    f.step(DT, t, []);
    t += DT;
    d = Math.hypot(f.x[0] - f.x[1], f.y[0] - f.y[1]);
    if (t > 1) {
      min = Math.min(min, d);
      max = Math.max(max, d);
    }
  }
  return { min, max, final: d };
}

describe('the three rules (article checks)', () => {
  it('two birds stay a few px apart over 12 s', () => {
    const r = flyPair(true);
    expect(r.min).toBeGreaterThan(3);
    expect(r.max).toBeLessThan(25);
  });

  it('off switch: with all three rule weights at 0 they pile up within 0.1 px', () => {
    const r = flyPair(false);
    expect(r.final).toBeLessThan(0.1);
  });
});

describe('goal', () => {
  it('swing slows down at the ends; lap keeps a constant speed', () => {
    const g = cloneSpecies(SWALLOWS).goal;
    const swing = new GoalPath(g, 'swing');
    const lap = new GoalPath(g, 'lap');
    const s = sample();
    const swingSpeeds: number[] = [];
    const lapSpeeds: number[] = [];
    for (let t = 0; t < g.period; t += 0.01) {
      swing.at(t, s);
      swingSpeeds.push(Math.hypot(s.vx, s.vy));
      lap.at(t, s);
      lapSpeeds.push(Math.hypot(s.vx, s.vy));
    }
    expect(Math.min(...swingSpeeds)).toBeLessThan(0.25 * Math.max(...swingSpeeds));
    expect(Math.max(...lapSpeeds) - Math.min(...lapSpeeds)).toBeLessThan(1e-6);
  });

  it('the ends of the loop sit higher than the middle', () => {
    const g = cloneSpecies(SWALLOWS).goal;
    const path = new GoalPath(g, 'swing');
    const end = path.at(0, sample());
    const middle = path.at(g.period / 4, sample());
    // Screen y points down: "higher" means a smaller y than the middle of the lower arc.
    expect(end.y).toBeLessThan(middle.y);
  });

  it('per-agent lag never exceeds 0.8·L and top speeds vary ±20 %', () => {
    const w = new LakeWorld({ seed: 11, warmUp: 0 });
    for (let i = 0; i < w.birds.n; i++) {
      expect(w.birds.lag[i]).toBeLessThanOrEqual(0.8 * SWALLOWS.goal.lag + 1e-9);
      expect(w.birds.topSpeed[i]).toBeGreaterThanOrEqual(0.8 * SWALLOWS.maxSpeed);
      expect(w.birds.topSpeed[i]).toBeLessThanOrEqual(1.2 * SWALLOWS.maxSpeed);
    }
  });
});

describe('facing and pitch hysteresis', () => {
  it('flips only past 6 px/s the other way, then holds for 12 ticks', () => {
    expect(nextFacing(1, 99, -5)).toBe(1);
    expect(nextFacing(1, 99, -6)).toBe(-1);
    // Just flipped: hold the new facing even if the bird reverses again at once.
    expect(nextFacing(-1, 3, 40)).toBe(-1);
    expect(nextFacing(-1, FACING_HOLD_TICKS, 40)).toBe(1);
  });

  it('changes pitch look 4° past the halfway point', () => {
    expect(nextPitch(1, 11)).toBe(1);
    expect(nextPitch(1, 12)).toBe(2);
    expect(nextPitch(2, 5)).toBe(2);
    expect(nextPitch(2, 3)).toBe(1);
    expect(nextPitch(1, -12)).toBe(0);
    expect(nextPitch(0, -4)).toBe(0);
    expect(nextPitch(0, -3)).toBe(1);
  });
});

describe('neighbour search', () => {
  it('the spatial grid gives the same result as brute force', () => {
    // Same warmed-up state, one tick each way. (Over many ticks the two would
    // drift apart: summing neighbours in a different order changes the last
    // bits, and a flock is chaotic.)
    const w = new LakeWorld({ seed: 4, birds: 160 });
    const f = w.birds;
    const keys = ['x', 'y', 'vx', 'vy', 'fear'] as const;
    const saved = keys.map((k) => f[k].slice());
    const facing = f.facing.slice();
    const hold = f.hold.slice();
    const pitch = f.pitch.slice();

    f.settings.useGrid = true;
    f.step(DT, w.t, []);
    const gx = f.x.slice();
    const gy = f.y.slice();
    const gridChecks = f.stats.checks;

    keys.forEach((k, i) => f[k].set(saved[i]));
    f.facing.set(facing);
    f.hold.set(hold);
    f.pitch.set(pitch);
    f.settings.useGrid = false;
    f.step(DT, w.t, []);

    let maxDiff = 0;
    for (let i = 0; i < f.n; i++) {
      maxDiff = Math.max(maxDiff, Math.abs(gx[i] - f.x[i]), Math.abs(gy[i] - f.y[i]));
    }
    expect(maxDiff).toBeLessThan(1e-9);
    // ...while checking fewer pairs (the saving grows with the flock; see the README chart).
    expect(gridChecks).toBeLessThan(f.stats.checks * 0.8);
  });

  it('is deterministic for a given seed', () => {
    const a = new LakeWorld({ seed: 9 });
    const b = new LakeWorld({ seed: 9 });
    a.advance(5);
    b.advance(5);
    expect(Array.from(a.birds.x.subarray(0, a.birds.n))).toEqual(Array.from(b.birds.x.subarray(0, b.birds.n)));
    expect(Array.from(a.fish.y.subarray(0, a.fish.n))).toEqual(Array.from(b.fish.y.subarray(0, b.fish.n)));
  });
});

/** Mean depth of the school, sampled every tick, with or without a threat skimming the lake. */
function skimRun(withThreat: boolean): { depth: number[]; scared: number } {
  const w = new LakeWorld({ seed: 3, autoSkim: false, skyScare: false });
  const th = { x: 150, y: WORLD.surfaceY - 2 };
  if (withThreat) w.extraFishThreats.push(th);
  const depth: number[] = [];
  for (let k = 0; k < 8 * 60; k++) {
    const u = (k * DT) / SKIM.duration;
    th.x = u <= 1 ? 150 + (420 - 150) * u : 1e6;
    w.step();
    let sum = 0;
    for (let i = 0; i < w.fish.n; i++) sum += w.fish.y[i];
    depth.push(sum / w.fish.n);
  }
  let scared = 0;
  for (let i = 0; i < w.fish.n; i++) scared += w.fish.scaredEver[i];
  return { depth, scared };
}

describe('scaring the fish (article scenario)', () => {
  const a = skimRun(true);
  const b = skimRun(false);
  const diff = a.depth.map((d, k) => d - b.depth[k]);
  const at = (s: number): number => diff[Math.round(s * 60) - 1];

  it('a threat skimming across the lake in 1.5 s scares most of the 20 fish', () => {
    expect(a.scared).toBeGreaterThanOrEqual(14);
    expect(b.scared).toBe(0);
  });

  it('the school sinks, then returns to its path', () => {
    expect(Math.max(...diff.slice(0, 4 * 60))).toBeGreaterThan(6);
    expect(Math.abs(at(5))).toBeLessThan(8);
  });
});

describe('the skimming swallow', () => {
  it('leaves the flock, touches the water, scares fish and rejoins', () => {
    const w = new LakeWorld({ seed: 5, autoSkim: false });
    let ok = false;
    for (let k = 0; k < 900 && !ok; k++) {
      ok = w.triggerSkim();
      if (!ok) w.step();
    }
    expect(ok).toBe(true);
    const i = w.skimmer.index;
    let minGap = Infinity;
    let touched = false;
    let guard = 0;
    while (w.skimmer.active && guard++ < 600) {
      w.step();
      minGap = Math.min(minGap, WORLD.surfaceY - w.birds.y[i]);
      touched ||= w.skimmer.touching;
    }
    expect(w.skimmer.active).toBe(false);
    expect(w.birds.scripted[i]).toBe(0);
    expect(touched).toBe(true);
    expect(minGap).toBeGreaterThan(0);
    expect(minGap).toBeLessThan(1.5);
    let scared = 0;
    for (let f = 0; f < w.fish.n; f++) scared += w.fish.scaredEver[f];
    expect(scared).toBeGreaterThan(5);
  });
});

describe('soft walls', () => {
  it('keep the school in its water box and the swallows above the floor', () => {
    const w = new LakeWorld({ seed: 2, autoSkim: true });
    const box = w.fishParams.wall;
    let fishOut = 0;
    let birdLow = 0;
    let samples = 0;
    for (let k = 0; k < 40 * 60; k++) {
      // Poke the water now and then.
      w.pointer.down = k % 300 < 40;
      w.pointer.x = 200 + ((k * 7) % 180);
      w.pointer.y = 200;
      w.step();
      for (let i = 0; i < w.fish.n; i++) {
        const out = w.fish.x[i] < box.minX - 8 || w.fish.x[i] > box.maxX + 8 || w.fish.y[i] > box.maxY + 8;
        if (out) fishOut++;
        expect(w.fish.y[i]).toBeGreaterThan(WORLD.surfaceY);
      }
      for (let i = 0; i < w.birds.n; i++) {
        if (!w.birds.scripted[i] && w.birds.y[i] > 168) birdLow++;
      }
      samples++;
    }
    expect(fishOut / (samples * w.fish.n)).toBeLessThan(0.02);
    expect(birdLow / (samples * w.birds.n)).toBeLessThan(0.01);
  });
});

describe('bird speeds', () => {
  it('slow into the turns and speed through the middle', () => {
    const w = new LakeWorld({ seed: 1, autoSkim: false });
    let sum = 0;
    let n = 0;
    let max = 0;
    let min = Infinity;
    for (let k = 0; k < 12 * 60; k++) {
      w.step();
      let s = 0;
      for (let i = 0; i < w.birds.n; i++) s += Math.hypot(w.birds.vx[i], w.birds.vy[i]);
      const mean = s / w.birds.n;
      sum += mean;
      n++;
      max = Math.max(max, mean);
      min = Math.min(min, mean);
    }
    const mean = sum / n;
    expect(mean).toBeGreaterThan(70);
    expect(mean).toBeLessThan(150);
    expect(min).toBeLessThan(0.75 * mean);
    expect(max).toBeGreaterThan(1.2 * mean);
  });
});
