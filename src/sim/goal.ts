import type { GoalParams } from './params.ts';

/**
 * The flock does not bounce between walls; it follows a moving goal.
 *
 *   x(θ) = cx + A·cos θ
 *   y(θ) = cy + B·sin θ − C·cos² θ
 *
 * - `swing` (the article's fix): θ = ωt. Because x follows a cosine, the goal
 *   behaves like a pendulum: fast through the middle, slowing to a stop at each
 *   end. The −C·cos²θ term lifts both ends, so the flock climbs into each turn
 *   and swoops down through the middle.
 * - `lap` (the pitfall): the same loop traversed at constant speed. The goal
 *   reverses abruptly at the ends and the birds flip direction sharply.
 */
export type GoalMode = 'swing' | 'lap';

export interface GoalSample {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

const TAU = Math.PI * 2;

/** Position and dP/dθ of the loop. */
function shape(g: GoalParams, th: number, out: GoalSample): void {
  const c = Math.cos(th);
  const s = Math.sin(th);
  out.x = g.cx + g.amp * c;
  out.y = g.cy + g.b * s - g.c * c * c;
  out.vx = -g.amp * s;
  out.vy = g.b * c + 2 * g.c * c * s;
}

export class GoalPath {
  mode: GoalMode;
  readonly params: GoalParams;
  private lut: Float64Array | null = null;
  private lutKey = '';
  private length = 0;

  constructor(params: GoalParams, mode: GoalMode = 'swing') {
    this.params = params;
    this.mode = mode;
  }

  /** Goal position and velocity at time `t` (seconds). */
  at(t: number, out: GoalSample): GoalSample {
    const g = this.params;
    if (this.mode === 'swing') {
      const w = TAU / g.period;
      shape(g, w * t, out);
      out.vx *= w;
      out.vy *= w;
      return out;
    }
    return this.lapAt(t, out);
  }

  /** Points along one period, spaced `step` seconds apart (for the dotted path overlay). */
  samples(step: number, t0 = 0): GoalSample[] {
    const out: GoalSample[] = [];
    const n = Math.round(this.params.period / step);
    for (let i = 0; i < n; i++) {
      out.push(this.at(t0 + i * step, { x: 0, y: 0, vx: 0, vy: 0 }));
    }
    return out;
  }

  /** Constant-speed traversal via an arc-length lookup table. */
  private lapAt(t: number, out: GoalSample): GoalSample {
    const g = this.params;
    const lut = this.ensureLut();
    const n = lut.length - 1;
    const u = (((t / g.period) % 1) + 1) % 1;
    const target = u * this.length;
    let lo = 0;
    let hi = n;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (lut[mid] <= target) lo = mid;
      else hi = mid;
    }
    const seg = lut[hi] - lut[lo];
    const f = seg > 0 ? (target - lut[lo]) / seg : 0;
    shape(g, ((lo + f) / n) * TAU, out);
    const tl = Math.sqrt(out.vx * out.vx + out.vy * out.vy) || 1;
    const speed = this.length / g.period;
    out.vx = (out.vx / tl) * speed;
    out.vy = (out.vy / tl) * speed;
    return out;
  }

  private ensureLut(): Float64Array {
    const g = this.params;
    const key = `${g.amp}|${g.b}|${g.c}`;
    if (this.lut && this.lutKey === key) return this.lut;
    const n = 2048;
    const lut = new Float64Array(n + 1);
    const p: GoalSample = { x: 0, y: 0, vx: 0, vy: 0 };
    shape(g, 0, p);
    let px = p.x;
    let py = p.y;
    let acc = 0;
    for (let i = 1; i <= n; i++) {
      shape(g, (i / n) * TAU, p);
      acc += Math.hypot(p.x - px, p.y - py);
      lut[i] = acc;
      px = p.x;
      py = p.y;
    }
    this.lut = lut;
    this.lutKey = key;
    this.length = acc;
    return lut;
  }
}
