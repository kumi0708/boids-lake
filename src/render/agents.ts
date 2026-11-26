import type { Flock } from '../sim/flock.ts';
import { PITCH_LOOKS } from '../sim/facing.ts';
import { Rng } from '../sim/rng.ts';
import type { Skimmer } from '../sim/skim.ts';
import type { Camera } from './camera.ts';
import { BIRD_FRAMES, BIRD_GLIDE, FISH_FRAMES, type Atlas } from './sprites.ts';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** Fractional part in [0, 1), also for negative or non-finite input. */
function frac(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v - Math.floor(v);
}

/**
 * Purely cosmetic per-agent state (wing beats, tail phase, eased facing/tilt,
 * flash). It never feeds back into the simulation.
 */
export class AgentVisuals {
  phase = new Float64Array(0);
  rate = new Float64Array(0);
  glide = new Uint8Array(0);
  timer = new Float64Array(0);
  flash = new Float64Array(0);
  dispF = new Float64Array(0);
  dispTilt = new Float64Array(0);
  heading = new Float64Array(0);
  lastFacing = new Int8Array(0);
  private n = 0;
  private readonly rng: Rng;

  constructor(seed: number) {
    this.rng = new Rng(seed);
  }

  ensure(flock: Flock): void {
    const n = flock.n;
    if (n > this.phase.length) {
      const cap = Math.max(n, this.phase.length * 2, 32);
      const g = <T extends Float64Array | Uint8Array | Int8Array>(a: T, make: (k: number) => T): T => {
        const b = make(cap);
        b.set(a);
        return b;
      };
      this.phase = g(this.phase, (k) => new Float64Array(k));
      this.rate = g(this.rate, (k) => new Float64Array(k));
      this.glide = g(this.glide, (k) => new Uint8Array(k));
      this.timer = g(this.timer, (k) => new Float64Array(k));
      this.flash = g(this.flash, (k) => new Float64Array(k));
      this.dispF = g(this.dispF, (k) => new Float64Array(k));
      this.dispTilt = g(this.dispTilt, (k) => new Float64Array(k));
      this.heading = g(this.heading, (k) => new Float64Array(k));
      this.lastFacing = g(this.lastFacing, (k) => new Int8Array(k));
    }
    for (let i = this.n; i < n; i++) {
      this.phase[i] = this.rng.next();
      this.rate[i] = 4.6 + this.rng.next() * 2.2;
      this.glide[i] = 0;
      this.timer[i] = this.rng.next();
      this.flash[i] = 0;
      this.dispF[i] = flock.facing[i];
      this.dispTilt[i] = PITCH_LOOKS[flock.pitch[i]];
      this.heading[i] = Math.atan2(flock.vy[i], flock.vx[i]);
      this.lastFacing[i] = flock.facing[i];
    }
    this.n = n;
  }

  /** Ease facing (a quick "turn" squash) and tilt towards the simulation's choices. */
  private ease(flock: Flock, i: number, dt: number): void {
    const f = flock.facing[i];
    this.dispF[i] += (f - this.dispF[i]) * Math.min(1, dt * 16);
    const tilt = PITCH_LOOKS[flock.pitch[i]];
    this.dispTilt[i] += (tilt - this.dispTilt[i]) * Math.min(1, dt * 10);
  }

  updateBirds(flock: Flock, dt: number, skimmer: Skimmer): void {
    this.ensure(flock);
    const r = this.rng;
    for (let i = 0; i < flock.n; i++) {
      const vy = flock.vy[i];
      this.timer[i] -= dt;
      if (this.timer[i] <= 0) {
        // Swallows alternate bursts of flapping with short glides, gliding more when descending.
        const glide = (vy > 20 && r.next() < 0.7) || r.next() < 0.22;
        this.glide[i] = glide ? 1 : 0;
        this.timer[i] = glide ? 0.22 + r.next() * 0.55 : 0.35 + r.next() * 0.9;
      }
      if (vy < -35 || flock.fear[i] > 0.2) this.glide[i] = 0;
      if (!this.glide[i]) this.phase[i] = frac(this.phase[i] + dt * this.rate[i] * (1 + flock.fear[i] * 0.7));
      if (skimmer.active && skimmer.index === i && skimmer.touching) this.glide[i] = 0;
      this.ease(flock, i, dt);
    }
  }

  updateFish(flock: Flock, dt: number): void {
    this.ensure(flock);
    for (let i = 0; i < flock.n; i++) {
      const vx = flock.vx[i];
      const vy = flock.vy[i];
      const sp = Math.sqrt(vx * vx + vy * vy);
      const h = Math.atan2(vy, vx);
      let dh = h - this.heading[i];
      if (dh > Math.PI) dh -= TAU;
      else if (dh < -Math.PI) dh += TAU;
      this.heading[i] = h;
      const turn = dt > 0 ? Math.abs(dh) / dt : 0;
      // A turning fish tilts its silver flank into the light: a flash.
      let fl = Math.max(0, this.flash[i] - dt * 2.4);
      fl = Math.max(fl, Math.min(1, (turn - 1.6) * 0.25));
      if (flock.facing[i] !== this.lastFacing[i]) {
        fl = Math.max(fl, 0.7);
        this.lastFacing[i] = flock.facing[i];
      }
      this.flash[i] = fl;
      this.phase[i] = frac(this.phase[i] + dt * (1.3 + sp * 0.075) * (1 + flock.fear[i] * 1.5));
      this.ease(flock, i, dt);
    }
  }

  birdFrame(i: number, skimmer: Skimmer): number {
    if (skimmer.active && skimmer.index === i && skimmer.touching) return 1;
    return this.glide[i] ? BIRD_GLIDE : Math.min(BIRD_FRAMES - 1, Math.floor(frac(this.phase[i]) * BIRD_FRAMES));
  }

  fishFrame(i: number): number {
    return Math.min(FISH_FRAMES - 1, Math.floor(frac(this.phase[i]) * FISH_FRAMES));
  }
}

function place(ctx: CanvasRenderingContext2D, cam: Camera, x: number, y: number, dispF: number, tiltDeg: number, s: number): void {
  const sign = dispF < 0 ? -1 : 1;
  const fx = sign * Math.max(0.14, Math.abs(dispF));
  const a = -tiltDeg * DEG * sign;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  ctx.setTransform(c * fx * s, sn * fx * s, -sn * s, c * s, cam.toScreenX(x), cam.toScreenY(y));
}

export function drawBirds(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  flock: Flock,
  vis: AgentVisuals,
  atlas: Atlas,
  alpha: number,
  skimmer: Skimmer,
  which: 'flock' | 'skimmer',
): void {
  const base = cam.scale / atlas.k;
  const indiv = flock.settings.individuality;
  for (let i = 0; i < flock.n; i++) {
    const isSkimmer = skimmer.active && skimmer.index === i;
    if ((which === 'skimmer') !== isSkimmer) continue;
    const x = flock.px[i] + (flock.x[i] - flock.px[i]) * alpha;
    const y = flock.py[i] + (flock.y[i] - flock.py[i]) * alpha;
    const size = indiv ? 0.92 + 0.16 * flock.trait(i, 7) : 1;
    const fr = atlas.frames[vis.birdFrame(i, skimmer)];
    place(ctx, cam, x, y, vis.dispF[i], vis.dispTilt[i], base * size);
    ctx.drawImage(atlas.canvas, fr.sx, fr.sy, fr.sw, fr.sh, -fr.ox, -fr.oy, fr.sw, fr.sh);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function drawFishes(ctx: CanvasRenderingContext2D, cam: Camera, flock: Flock, vis: AgentVisuals, atlas: Atlas, alpha: number): void {
  const base = cam.scale / atlas.k;
  const indiv = flock.settings.individuality;
  for (let i = 0; i < flock.n; i++) {
    const x = flock.px[i] + (flock.x[i] - flock.px[i]) * alpha;
    const y = flock.py[i] + (flock.y[i] - flock.py[i]) * alpha;
    const size = indiv ? 0.86 + 0.28 * flock.trait(i, 7) : 1;
    const f = vis.fishFrame(i);
    const fr = atlas.frames[f];
    place(ctx, cam, x, y, vis.dispF[i], vis.dispTilt[i], base * size);
    ctx.drawImage(atlas.canvas, fr.sx, fr.sy, fr.sw, fr.sh, -fr.ox, -fr.oy, fr.sw, fr.sh);
    const fl = vis.flash[i];
    if (fl > 0.04) {
      const ff = atlas.frames[f + FISH_FRAMES];
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fl * 0.55;
      ctx.drawImage(atlas.canvas, ff.sx, ff.sy, ff.sw, ff.sh, -ff.ox, -ff.oy, ff.sw, ff.sh);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
