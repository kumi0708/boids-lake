import { Rng } from '../sim/rng.ts';
import { WORLD } from '../sim/params.ts';
import type { Backdrop } from './backdrop.ts';
import type { Camera } from './camera.ts';
import { LAKEBED } from './geometry.ts';
import { makeCanvas, type Ctx } from './util.ts';

const S = WORLD.surfaceY;
const L = WORLD.lakeLeft;
const R = WORLD.lakeRight;
const TAU = Math.PI * 2;

interface Ripple {
  x: number;
  t0: number;
  strength: number;
}

interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alive: boolean;
}

/** Everything that moves on or in the water, except the fish and plants. */
export class WaterFx {
  ripples: Ripple[] = [];
  drops: Drop[] = [];
  private readonly reflect: HTMLCanvasElement;
  private readonly rctx: Ctx;
  private readonly causticBuf: HTMLCanvasElement;
  private readonly cctx: Ctx;
  private pattern: CanvasPattern | null = null;
  private patternSrc: HTMLCanvasElement | null = null;
  private readonly rng = new Rng(808);
  private readonly glints: { x: number; phase: number; len: number; speed: number }[] = [];
  private readonly shafts: { x: number; w: number; phase: number; speed: number; drift: number }[] = [];

  constructor() {
    [this.reflect, this.rctx] = makeCanvas(4, 4);
    [this.causticBuf, this.cctx] = makeCanvas(4, 4);
    const r = this.rng;
    for (let i = 0; i < 40; i++) {
      this.glints.push({ x: 286 + r.next() * 108, phase: r.next() * TAU, len: 0.6 + r.next() * 2.4, speed: 1.2 + r.next() * 3 });
    }
    for (let i = 0; i < 8; i++) {
      this.shafts.push({ x: 166 + i * 34 + r.next() * 18, w: 6 + r.next() * 12, phase: r.next() * TAU, speed: 0.3 + r.next() * 0.5, drift: r.next() * TAU });
    }
  }

  /** Surface height at x: a few travelling sines plus ripple wave packets. */
  surfaceAt(x: number, t: number): number {
    let y = S + 0.2 * Math.sin(x * 0.21 + t * 1.6) + 0.13 * Math.sin(x * 0.47 - t * 2.3) + 0.05 * Math.sin(x * 1.3 + t * 3.7);
    for (const r of this.ripples) {
      const age = t - r.t0;
      if (age < 0) continue;
      const d = Math.abs(x - r.x);
      if (d > 3 + 26 * age) continue;
      y += r.strength * 0.8 * Math.exp(-age * 1.5) * Math.exp(-d * 0.045) * Math.sin(d * 1.25 - age * 9);
    }
    return y;
  }

  addRipple(x: number, t: number, strength = 1): void {
    this.ripples.push({ x, t0: t, strength });
    if (this.ripples.length > 48) this.ripples.shift();
  }

  splash(x: number, dir: number): void {
    const r = this.rng;
    const n = 2 + Math.floor(r.next() * 3);
    for (let i = 0; i < n; i++) {
      this.drops.push({
        x: x + (r.next() - 0.5) * 2,
        y: S - 0.3,
        vx: dir * (12 + r.next() * 30) + (r.next() - 0.5) * 10,
        vy: -(18 + r.next() * 32),
        r: 0.16 + r.next() * 0.22,
        alive: true,
      });
    }
    if (this.drops.length > 120) this.drops.splice(0, this.drops.length - 120);
  }

  update(dt: number, t: number): void {
    if (this.ripples.length) this.ripples = this.ripples.filter((r) => t - r.t0 < 2.6 && t >= r.t0 - 0.5);
    for (const d of this.drops) {
      d.vy += 150 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.vy > 0 && d.y >= S) {
        d.alive = false;
        this.addRipple(d.x, t, 0.22);
      }
    }
    if (this.drops.length) this.drops = this.drops.filter((d) => d.alive);
  }

  /** The water region: the lake bed plus the live, wavy surface. */
  basinPath(t: number): Path2D {
    const p = new Path2D();
    p.moveTo(LAKEBED[0].x, LAKEBED[0].y);
    for (const q of LAKEBED) p.lineTo(q.x, q.y);
    for (let x = R; x >= L; x -= 1.5) p.lineTo(x, this.surfaceAt(x, t));
    p.closePath();
    return p;
  }

  /**
   * Reflection: copy the strip of the frame just above the water, then draw
   * it back upside-down below the surface, one thin slice at a time, each
   * slice shifted by a wave and fading with depth.
   */
  drawReflection(ctx: Ctx, cam: Camera, src: HTMLCanvasElement, t: number): void {
    const H = 64;
    const sx0 = Math.max(0, Math.floor(cam.toScreenX(L - 2)));
    const sx1 = Math.min(cam.pxW, Math.ceil(cam.toScreenX(R + 2)));
    const sTop = Math.max(0, Math.floor(cam.toScreenY(S - H)));
    const sSurf = Math.min(cam.pxH, Math.round(cam.toScreenY(S)));
    const w = sx1 - sx0;
    const h = sSurf - sTop;
    if (w <= 0 || h <= 0) return;
    if (this.reflect.width !== w || this.reflect.height !== h) {
      this.reflect.width = w;
      this.reflect.height = h;
    }
    this.rctx.globalCompositeOperation = 'copy';
    this.rctx.drawImage(src, sx0, sTop, w, h, 0, 0, w, h);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // One device-pixel row per draw: rows never overlap, so there is no banding.
    const squash = 0.72;
    const rows = Math.floor(h * squash);
    for (let dy = 0; dy < rows; dy++) {
      const depth = dy / rows;
      const a = 0.5 * Math.pow(1 - depth, 1.7);
      if (a < 0.012) break;
      const srcRow = h - 1 - Math.floor(dy / squash);
      if (srcRow < 0) break;
      const k = dy / cam.scale;
      const wob = (Math.sin(k * 1.4 + t * 2.2) * 0.9 + Math.sin(k * 3.7 - t * 3.1) * 0.4) * (0.25 + depth * 2.4) * cam.scale * 0.3;
      ctx.globalAlpha = a;
      ctx.drawImage(this.reflect, 0, srcRow, w, 1, sx0 + wob, sSurf + dy, w, 1);
    }
    ctx.restore();
  }

  /**
   * Caustics: the same Worley tile, scrolled at two scales in two directions
   * and added together ('lighter'), then masked to a band along the lake bed.
   */
  drawCaustics(ctx: Ctx, cam: Camera, bd: Backdrop, t: number): void {
    const bs = cam.baseScale;
    const bx = Math.floor((L - 4 - cam.baseX0) * bs);
    const by = Math.floor((S - 4 - cam.baseY0) * bs);
    const bw = Math.ceil((R - L + 8) * bs);
    const bh = Math.ceil((256 - S + 4) * bs);
    if (this.causticBuf.width !== bw || this.causticBuf.height !== bh) {
      this.causticBuf.width = bw;
      this.causticBuf.height = bh;
      this.pattern = null;
    }
    const c = this.cctx;
    if (!this.pattern || this.patternSrc !== bd.caustic) {
      this.pattern = c.createPattern(bd.caustic, 'repeat');
      this.patternSrc = bd.caustic;
    }
    if (!this.pattern) return;
    const tile = bd.caustic.width;
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'copy';
    const sA = (30 * bs) / tile;
    this.pattern.setTransform(new DOMMatrix().translateSelf(t * 5.5 * bs, t * 2 * bs).scaleSelf(sA, sA));
    c.fillStyle = this.pattern;
    c.fillRect(0, 0, bw, bh);
    c.globalCompositeOperation = 'lighter';
    const sB = (44 * bs) / tile;
    this.pattern.setTransform(new DOMMatrix().translateSelf(-t * 4.2 * bs + 37, t * 3 * bs).rotateSelf(23).scaleSelf(sB, sB));
    c.fillRect(0, 0, bw, bh);
    c.globalCompositeOperation = 'destination-in';
    c.drawImage(bd.causticMask, bx, by, bw, bh, 0, 0, bw, bh);
    ctx.save();
    cam.worldTransform(ctx);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.6;
    ctx.drawImage(this.causticBuf, 0, 0, bw, bh, cam.baseX0 + bx / bs, cam.baseY0 + by / bs, bw / bs, bh / bs);
    ctx.restore();
  }

  /** Slanted shafts of sunlight entering the water (additive). */
  drawShafts(ctx: Ctx, t: number): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const bottom = 252;
    const slant = -0.42 * (bottom - S);
    for (const s of this.shafts) {
      const x = s.x + Math.sin(t * 0.12 + s.drift) * 6;
      const near = Math.exp(-(((x - 330) / 120) ** 2));
      const a = 0.12 * (0.55 + 0.45 * Math.sin(t * s.speed + s.phase)) * (0.45 + 0.55 * near);
      const g = ctx.createLinearGradient(0, S, 0, bottom);
      g.addColorStop(0, `rgba(255,232,196,${a.toFixed(3)})`);
      g.addColorStop(0.45, `rgba(255,232,196,${(a * 0.35).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,232,196,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x, S);
      ctx.lineTo(x + s.w, S);
      ctx.lineTo(x + s.w * 1.6 + slant, bottom);
      ctx.lineTo(x - s.w * 0.25 + slant, bottom);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /** Surface line, meniscus glow, sun glitter, ripple rings and splash drops. */
  drawSurface(ctx: Ctx, t: number): void {
    ctx.save();
    const pts: number[] = [];
    for (let x = L; x <= R; x += 1) pts.push(x, this.surfaceAt(x, t));
    const g = ctx.createLinearGradient(0, S - 0.5, 0, S + 3.8);
    g.addColorStop(0, 'rgba(255,222,176,0.36)');
    g.addColorStop(1, 'rgba(255,222,176,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) {
      if (i === 0) ctx.moveTo(pts[i], pts[i + 1]);
      else ctx.lineTo(pts[i], pts[i + 1]);
    }
    ctx.lineTo(R, S + 3.8);
    ctx.lineTo(L, S + 3.8);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) {
      if (i === 0) ctx.moveTo(pts[i], pts[i + 1]);
      else ctx.lineTo(pts[i], pts[i + 1]);
    }
    ctx.strokeStyle = 'rgba(255,236,204,0.85)';
    ctx.lineWidth = 0.4;
    ctx.stroke();

    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const gl of this.glints) {
      const a = Math.pow(Math.max(0, Math.sin(t * gl.speed + gl.phase)), 3);
      if (a < 0.05) continue;
      const y = this.surfaceAt(gl.x, t) - 0.12;
      ctx.strokeStyle = `rgba(255,246,220,${a.toFixed(3)})`;
      ctx.lineWidth = 0.32;
      ctx.beginPath();
      ctx.moveTo(gl.x - gl.len / 2, y);
      ctx.lineTo(gl.x + gl.len / 2, y);
      ctx.stroke();
    }
    for (const r of this.ripples) {
      const age = t - r.t0;
      if (age < 0) continue;
      const rad = 1.4 + 19 * age;
      const a = Math.max(0, 1 - age / 2.6) * 0.55 * Math.min(1, r.strength * 1.6);
      ctx.strokeStyle = `rgba(255,240,215,${a.toFixed(3)})`;
      ctx.lineWidth = 0.24;
      for (const k of [1, 0.6]) {
        ctx.beginPath();
        ctx.ellipse(r.x, S + 0.25, rad * k, rad * k * 0.16, 0, 0, TAU);
        ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(235,250,255,0.9)';
    for (const d of this.drops) {
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
}
