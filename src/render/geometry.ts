import { LAKEBED_POINTS } from '../sim/lake.ts';
import { WORLD } from '../sim/params.ts';

export interface Pt {
  x: number;
  y: number;
}

/** Uniform Catmull–Rom spline through `points`, `seg` samples per span. */
export function spline(points: readonly Pt[], seg = 8): Pt[] {
  const out: Pt[] = [];
  const n = points.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[Math.max(i - 1, 0)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(i + 2, n - 1)];
    for (let s = 0; s < seg; s++) {
      const t = s / seg;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push({ ...points[n - 1] });
  return out;
}

const S = WORLD.surfaceY;
const p = (x: number, y: number): Pt => ({ x, y });

/** Ground line of the left bank, from far off-screen down to the shore. */
export const LEFT_BANK = spline(
  [p(-400, 145), p(-120, 147), p(-30, 149), p(30, 151), p(88, 154.5), p(112, 159.5), p(124, 164.5), p(130, 169.2), p(WORLD.lakeLeft, S + 0.4)],
  10,
);

/** Ground line of the right bank, from the shore to far off-screen. */
export const RIGHT_BANK = spline(
  [p(WORLD.lakeRight, S + 0.4), p(436, 169.8), p(444, 166), p(458, 162), p(480, 158.5), p(520, 155), p(610, 151.5), p(880, 148)],
  10,
);

/** The lake bed (shared with the simulation), smoothed. */
export const LAKEBED = spline(
  LAKEBED_POINTS.map(([x, y]) => p(x, y)),
  6,
);

/** y of a polyline that is monotonic in x (banks). */
export function yAt(line: readonly Pt[], x: number): number {
  if (x <= line[0].x) return line[0].y;
  for (let i = 1; i < line.length; i++) {
    if (x <= line[i].x) {
      const a = line[i - 1];
      const b = line[i];
      const f = (x - a.x) / (b.x - a.x || 1);
      return a.y + (b.y - a.y) * f;
    }
  }
  return line[line.length - 1].y;
}

/** Bank surface height (only meaningful outside the lake). */
export function bankY(x: number): number {
  return x < WORLD.lakeLeft ? yAt(LEFT_BANK, x) : yAt(RIGHT_BANK, x);
}

/** Bottom of the lake at x (the deepest crossing of the bed polyline). */
export function bedY(x: number): number {
  let best: number = S;
  for (let i = 1; i < LAKEBED.length; i++) {
    const a = LAKEBED[i - 1];
    const b = LAKEBED[i];
    if ((x - a.x) * (x - b.x) <= 0 && a.x !== b.x) {
      const y = a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
      if (y > best) best = y;
    }
  }
  return best;
}

export function tracePolyline(ctx: CanvasRenderingContext2D, pts: readonly Pt[], move = true): void {
  for (let i = 0; i < pts.length; i++) {
    if (i === 0 && move) ctx.moveTo(pts[i].x, pts[i].y);
    else ctx.lineTo(pts[i].x, pts[i].y);
  }
}

/** Smooth path through points using quadratic midpoints. */
export function traceSmooth(ctx: CanvasRenderingContext2D, pts: readonly Pt[], move = true): void {
  if (pts.length < 2) return;
  if (move) ctx.moveTo(pts[0].x, pts[0].y);
  else ctx.lineTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}
