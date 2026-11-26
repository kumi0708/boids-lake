import { Rng } from '../sim/rng.ts';

export type Ctx = CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  return [c, ctx];
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** "#rrggbb" → [r, g, b] */
export function hex(c: string): [number, number, number] {
  const v = parseInt(c.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function mix(a: string, b: string, t: number, alpha = 1): string {
  const ca = hex(a);
  const cb = hex(b);
  const r = Math.round(lerp(ca[0], cb[0], t));
  const g = Math.round(lerp(ca[1], cb[1], t));
  const bl = Math.round(lerp(ca[2], cb[2], t));
  return alpha >= 1 ? `rgb(${r},${g},${bl})` : `rgba(${r},${g},${bl},${alpha})`;
}

export function rgba(c: string, a: number): string {
  const [r, g, b] = hex(c);
  return `rgba(${r},${g},${b},${a})`;
}

/** Seeded 1-D value noise in [−1, 1]. */
export function noise1D(seed: number): (x: number) => number {
  const rng = new Rng(seed);
  const vals = new Float64Array(256);
  for (let i = 0; i < 256; i++) vals[i] = rng.next() * 2 - 1;
  return (x: number): number => {
    const i = Math.floor(x);
    const f = x - i;
    const a = vals[i & 255];
    const b = vals[(i + 1) & 255];
    const u = f * f * (3 - 2 * f);
    return a + (b - a) * u;
  };
}

export function fbm(n: (x: number) => number, x: number, octaves = 5, gain = 0.5): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * n(x * freq + o * 17.3);
    norm += amp;
    amp *= gain;
    freq *= 2.03;
  }
  return sum / norm;
}

/** Soft round sprite used for glows, motes and fireflies. */
export function glowSprite(size: number, inner: string, outer: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.25, outer);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

/**
 * Rim light by silhouette subtraction: keep only the pixels of `src` whose
 * neighbour towards the light is empty, tint them, and draw them back on top.
 */
export function rimLight(
  target: Ctx,
  src: HTMLCanvasElement,
  dx: number,
  dy: number,
  color: string,
  alpha: number,
  mask?: (ctx: Ctx) => void,
): void {
  const [c, ctx] = makeCanvas(src.width, src.height);
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(src, -dx, -dy);
  if (mask) {
    ctx.globalCompositeOperation = 'destination-in';
    mask(ctx);
  }
  target.save();
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.globalAlpha = alpha;
  target.globalCompositeOperation = 'source-atop';
  target.drawImage(c, 0, 0);
  target.restore();
}
