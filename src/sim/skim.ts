import type { Flock, Threat } from './flock.ts';
import type { GoalSample } from './goal.ts';
import { WORLD } from './params.ts';

/**
 * The skimming swallow: a scripted manoeuvre that takes one bird out of the
 * flock, skims it across the lake (it drinks on the wing, as swallows do),
 * then climbs back to its own goal copy. While it is near the surface it is a
 * threat to the fish, exactly like the "swallow skims the lake" test in the
 * article.
 */
export const SKIM = {
  /** Seconds spent gliding along the water. */
  duration: 1.5,
  /** Glide height above the surface, and how far the dip goes. */
  height: 2.6,
  dip: 1.7,
  /** The bird is a threat while it is closer than this to the surface. */
  threatAbove: 24,
  approachSpeed: 150,
  climbTime: 1.15,
  /** The skim line along the lake. */
  left: 176,
  right: 394,
  minLength: 140,
} as const;

interface Segment {
  kind: 'curve' | 'skim';
  t0: number;
  dur: number;
  p0x: number;
  p0y: number;
  v0x: number;
  v0y: number;
  p1x: number;
  p1y: number;
  v1x: number;
  v1y: number;
}

export interface SkimChoice {
  index: number;
  dir: 1 | -1;
  xStart: number;
  xEnd: number;
}

/** Prefer a bird with a clear heading and a long stretch of lake ahead of it. */
export function pickSkimmer(birds: Flock): SkimChoice | null {
  let best: SkimChoice | null = null;
  let bestCost = Infinity;
  for (let i = 0; i < birds.n; i++) {
    if (birds.scripted[i]) continue;
    const vx = birds.vx[i];
    if (Math.abs(vx) < 25) continue;
    const dir: 1 | -1 = vx > 0 ? 1 : -1;
    const x = birds.x[i];
    const xStart = dir > 0 ? Math.max(SKIM.left, x + 45) : Math.min(SKIM.right, x - 45);
    const xEnd = dir > 0 ? SKIM.right : SKIM.left;
    const length = (xEnd - xStart) * dir;
    if (length < SKIM.minLength) continue;
    const cost = -length + 0.35 * Math.abs(birds.y[i] - 128);
    if (cost < bestCost) {
      bestCost = cost;
      best = { index: i, dir, xStart, xEnd };
    }
  }
  return best;
}

function hermite(s: Segment, u: number, o: GoalSample): void {
  const T = s.dur;
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  o.x = h00 * s.p0x + h10 * T * s.v0x + h01 * s.p1x + h11 * T * s.v1x;
  o.y = h00 * s.p0y + h10 * T * s.v0y + h01 * s.p1y + h11 * T * s.v1y;
  const d00 = 6 * u2 - 6 * u;
  const d10 = 3 * u2 - 4 * u + 1;
  const d01 = -6 * u2 + 6 * u;
  const d11 = 3 * u2 - 2 * u;
  o.vx = (d00 * s.p0x + d10 * T * s.v0x + d01 * s.p1x + d11 * T * s.v1x) / T;
  o.vy = (d00 * s.p0y + d10 * T * s.v0y + d01 * s.p1y + d11 * T * s.v1y) / T;
}

export class Skimmer {
  index = -1;
  active = false;
  /** True while the bird's beak is in the water (ripples, splashes). */
  touching = false;
  x = 0;
  y = 0;
  dir: 1 | -1 = 1;
  skimStart = 0;
  skimEnd = 0;
  private segs: Segment[] = [];
  private readonly s: GoalSample = { x: 0, y: 0, vx: 0, vy: 0 };
  private readonly threatPoint: Threat = { x: 0, y: 0 };

  start(birds: Flock, now: number, choice: SkimChoice | null = pickSkimmer(birds)): boolean {
    if (this.active || !choice) return false;
    const { index: i, dir, xStart, xEnd } = choice;
    const sy = WORLD.surfaceY - SKIM.height;
    const vSkim = Math.abs(xEnd - xStart) / SKIM.duration;
    const p0x = birds.x[i];
    const p0y = birds.y[i];
    const dist = Math.hypot(xStart - p0x, sy - p0y);
    const t1 = Math.min(Math.max(dist / SKIM.approachSpeed, 0.7), 1.6);
    const tSkim = now + t1;
    const tEnd = tSkim + SKIM.duration;
    const target = birds.spotOf(i, tEnd + SKIM.climbTime, { x: 0, y: 0, vx: 0, vy: 0 });
    this.segs = [
      { kind: 'curve', t0: now, dur: t1, p0x, p0y, v0x: birds.vx[i], v0y: birds.vy[i], p1x: xStart, p1y: sy, v1x: dir * vSkim, v1y: 0 },
      { kind: 'skim', t0: tSkim, dur: SKIM.duration, p0x: xStart, p0y: sy, v0x: dir * vSkim, v0y: 0, p1x: xEnd, p1y: sy, v1x: dir * vSkim, v1y: 0 },
      { kind: 'curve', t0: tEnd, dur: SKIM.climbTime, p0x: xEnd, p0y: sy, v0x: dir * vSkim, v0y: 0, p1x: target.x, p1y: target.y, v1x: target.vx, v1y: target.vy },
    ];
    birds.scripted[i] = 1;
    this.index = i;
    this.active = true;
    this.dir = dir;
    this.skimStart = tSkim;
    this.skimEnd = tEnd;
    this.x = p0x;
    this.y = p0y;
    return true;
  }

  /** Move the bird to where the script says it is at time `now`. */
  update(birds: Flock, now: number): void {
    if (!this.active) return;
    const i = this.index;
    if (i < 0 || i >= birds.n) {
      this.cancel(birds);
      return;
    }
    let seg: Segment | null = null;
    for (const s of this.segs) {
      if (now < s.t0 + s.dur) {
        seg = s;
        break;
      }
    }
    if (!seg) {
      this.cancel(birds);
      return;
    }
    const u = Math.min(Math.max((now - seg.t0) / seg.dur, 0), 1);
    const o = this.s;
    if (seg.kind === 'skim') {
      o.x = seg.p0x + (seg.p1x - seg.p0x) * u;
      o.y = seg.p0y + SKIM.dip * Math.sin(Math.PI * u);
      o.vx = (seg.p1x - seg.p0x) / seg.dur;
      o.vy = (SKIM.dip * Math.PI * Math.cos(Math.PI * u)) / seg.dur;
      this.touching = u > 0.16 && u < 0.84;
    } else {
      hermite(seg, u, o);
      // Never let the swoop dip under the water.
      const floor = WORLD.surfaceY - 1.2;
      if (o.y > floor) {
        o.y = floor;
        if (o.vy > 0) o.vy = 0;
      }
      this.touching = false;
    }
    birds.x[i] = o.x;
    birds.y[i] = o.y;
    birds.vx[i] = o.vx;
    birds.vy[i] = o.vy;
    birds.updateLook(i);
    this.x = o.x;
    this.y = o.y;
  }

  /** The bird is dangerous to fish only while it is close to the water. */
  threat(): Threat | null {
    if (!this.active || this.y < WORLD.surfaceY - SKIM.threatAbove) return null;
    this.threatPoint.x = this.x;
    this.threatPoint.y = this.y;
    return this.threatPoint;
  }

  cancel(birds: Flock): void {
    if (this.index >= 0 && this.index < birds.n) birds.scripted[this.index] = 0;
    this.active = false;
    this.touching = false;
    this.index = -1;
  }
}
