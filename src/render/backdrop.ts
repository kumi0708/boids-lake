import { Rng } from '../sim/rng.ts';
import { WORLD } from '../sim/params.ts';
import type { Camera } from './camera.ts';
import { LAKEBED, LEFT_BANK, RIGHT_BANK, bankY, bedY, tracePolyline, type Pt } from './geometry.ts';
import { PALETTE } from './palette.ts';
import { clamp, fbm, makeCanvas, noise1D, rgba, rimLight, smoothstep, type Ctx } from './util.ts';

const S = WORLD.surfaceY;
const TAU = Math.PI * 2;
const SUN = PALETTE.sun;

export interface Cloud {
  canvas: HTMLCanvasElement;
  /** Sprite rectangle in scene units at t = 0 (padding included). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Drift speed (px/s). */
  speed: number;
}

interface Bounds {
  L: number;
  R: number;
  T: number;
  B: number;
}

/**
 * Static layers, rendered once per resize with the base camera:
 * sky → (clouds) → mountains → earth → water base → fog → trees → vignette.
 * Clouds are separate sprites because they drift.
 */
export class Backdrop {
  sky!: HTMLCanvasElement;
  mountains!: HTMLCanvasElement;
  earth!: HTMLCanvasElement;
  water!: HTMLCanvasElement;
  fog!: HTMLCanvasElement;
  trees!: HTMLCanvasElement;
  vignette!: HTMLCanvasElement;
  causticMask!: HTMLCanvasElement;
  caustic: HTMLCanvasElement = makeCausticTile(256, 5, 77);
  clouds: Cloud[] = [];
  private b: Bounds = { L: 0, R: 0, T: 0, B: 0 };

  build(cam: Camera): void {
    this.b = {
      L: cam.baseX0 - 4,
      R: cam.baseX0 + cam.pxW / cam.baseScale + 4,
      T: cam.baseY0 - 4,
      B: cam.baseY0 + cam.pxH / cam.baseScale + 4,
    };
    this.sky = this.buildSky(cam);
    this.clouds = this.buildClouds(cam);
    this.mountains = this.buildMountains(cam);
    this.earth = this.buildEarth(cam);
    this.water = this.buildWater(cam);
    this.fog = this.buildFog(cam);
    this.causticMask = this.buildCausticMask(cam);
    this.trees = this.buildTrees(cam);
    this.vignette = this.buildVignette(cam);
  }

  /** A full-screen canvas whose transform draws in scene units. */
  private layer(cam: Camera): [HTMLCanvasElement, Ctx] {
    const [c, ctx] = makeCanvas(cam.pxW, cam.pxH);
    ctx.setTransform(cam.baseScale, 0, 0, cam.baseScale, -cam.baseX0 * cam.baseScale, -cam.baseY0 * cam.baseScale);
    return [c, ctx];
  }

  private sunMask(cam: Camera, reach: number, floor: number): (m: Ctx) => void {
    const { L, R } = this.b;
    return (m: Ctx): void => {
      m.setTransform(cam.baseScale, 0, 0, cam.baseScale, -cam.baseX0 * cam.baseScale, -cam.baseY0 * cam.baseScale);
      const rg = m.createRadialGradient(SUN.x, SUN.y, 0, SUN.x, SUN.y, reach);
      rg.addColorStop(0, 'rgba(0,0,0,1)');
      rg.addColorStop(1, `rgba(0,0,0,${floor})`);
      m.fillStyle = rg;
      m.fillRect(L - 10, -400, R - L + 20, 800);
    };
  }

  // -------------------------------------------------------------------------
  private buildSky(cam: Camera): HTMLCanvasElement {
    const [c, ctx] = this.layer(cam);
    const { L, R, T, B } = this.b;
    const stops = PALETTE.sky;
    const y0 = stops[0][0];
    const y1 = stops[stops.length - 1][0];
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    for (const [y, col] of stops) g.addColorStop((y - y0) / (y1 - y0), col);
    ctx.fillStyle = g;
    ctx.fillRect(L, T, R - L, B - T);

    // Stars, fading out towards the horizon.
    const rng = new Rng(101);
    for (let i = 0; i < 340; i++) {
      const x = L + rng.next() * (R - L);
      const y = T + rng.next() * Math.max(0, 118 - T);
      const fade = Math.pow(clamp((118 - y) / 120, 0, 1), 1.7);
      const a = fade * (0.2 + 0.8 * rng.next());
      const r = 0.1 + Math.pow(rng.next(), 4) * 0.48;
      ctx.fillStyle = `rgba(255,${230 + Math.floor(rng.next() * 25)},${205 + Math.floor(rng.next() * 50)},${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
      if (r > 0.4 && fade > 0.55) {
        ctx.strokeStyle = `rgba(255,245,230,${(a * 0.45).toFixed(3)})`;
        ctx.lineWidth = 0.07;
        ctx.beginPath();
        ctx.moveTo(x - 1.5, y);
        ctx.lineTo(x + 1.5, y);
        ctx.moveTo(x, y - 1.5);
        ctx.lineTo(x, y + 1.5);
        ctx.stroke();
      }
    }

    // Sun glow and faint crepuscular rays (additive).
    ctx.globalCompositeOperation = 'lighter';
    for (const [r, a] of [
      [210, 0.3],
      [86, 0.3],
      [30, 0.42],
    ] as const) {
      const rg = ctx.createRadialGradient(SUN.x, SUN.y, 0, SUN.x, SUN.y, r);
      rg.addColorStop(0, `${SUN.glow}${a})`);
      rg.addColorStop(0.4, `${SUN.glow}${a * 0.32})`);
      rg.addColorStop(1, `${SUN.glow}0)`);
      ctx.fillStyle = rg;
      ctx.fillRect(SUN.x - r, SUN.y - r, r * 2, r * 2);
    }
    const rays = new Rng(55);
    for (let k = 0; k < 11; k++) {
      const a = -Math.PI * (0.07 + (0.86 * k) / 10) + (rays.next() - 0.5) * 0.1;
      const spread = 0.012 + rays.next() * 0.022;
      const len = 200 + rays.next() * 100;
      const rg = ctx.createRadialGradient(SUN.x, SUN.y, 10, SUN.x, SUN.y, len);
      rg.addColorStop(0, 'rgba(255,214,160,0.07)');
      rg.addColorStop(0.5, 'rgba(255,214,160,0.025)');
      rg.addColorStop(1, 'rgba(255,214,160,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(SUN.x, SUN.y);
      ctx.lineTo(SUN.x + Math.cos(a - spread) * len, SUN.y + Math.sin(a - spread) * len);
      ctx.lineTo(SUN.x + Math.cos(a + spread) * len, SUN.y + Math.sin(a + spread) * len);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // The sun disc, slightly squashed by the atmosphere near the horizon.
    ctx.save();
    ctx.translate(SUN.x, SUN.y);
    ctx.scale(1, 0.93);
    const dg = ctx.createRadialGradient(0, 0, 0, 0, 0, SUN.r);
    dg.addColorStop(0, SUN.core);
    dg.addColorStop(0.75, '#fff0c4');
    dg.addColorStop(1, SUN.edge);
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(0, 0, SUN.r, 0, TAU);
    ctx.fill();
    ctx.restore();
    return c;
  }

  // -------------------------------------------------------------------------
  private buildClouds(cam: Camera): Cloud[] {
    const k = cam.baseScale;
    const rng = new Rng(202);
    const specs: { kind: 'cumulus' | 'cirrus'; x: number; y: number; w: number; h: number; speed: number }[] = [
      { kind: 'cirrus', x: 40, y: 36, w: 170, h: 8, speed: 2.1 },
      { kind: 'cirrus', x: 250, y: 54, w: 140, h: 6, speed: 1.7 },
      { kind: 'cirrus', x: 430, y: 28, w: 190, h: 9, speed: 2.4 },
      { kind: 'cumulus', x: 70, y: 74, w: 120, h: 22, speed: 1.15 },
      { kind: 'cumulus', x: 290, y: 100, w: 140, h: 17, speed: 0.85 },
      { kind: 'cumulus', x: 520, y: 66, w: 110, h: 20, speed: 1.35 },
      { kind: 'cumulus', x: -90, y: 114, w: 96, h: 13, speed: 0.95 },
    ];
    return specs.map((s) => {
      // Pad the sprite so soft puffs never get clipped into hard edges.
      const pad = s.kind === 'cumulus' ? s.h * 0.9 : s.h * 1.2;
      const W = s.w + pad * 2;
      const H = s.h + pad * 2;
      const [c, ctx] = makeCanvas(W * k, H * k);
      ctx.scale(k, k);
      ctx.translate(pad, pad);
      if (s.kind === 'cumulus') {
        const base = s.h * 0.85;
        const puffs = Math.round(s.w / 2.6);
        for (let i = 0; i < puffs; i++) {
          const u = 0.04 + rng.next() * 0.92;
          const bulge = Math.max(0, 1 - Math.abs(u - 0.5) * 1.6);
          const r = s.h * (0.14 + 0.3 * rng.next()) * (0.4 + bulge);
          const cx = u * s.w;
          const cy = base - r * (0.25 + 0.6 * rng.next());
          const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
          rg.addColorStop(0, 'rgba(255,255,255,0.85)');
          rg.addColorStop(0.55, 'rgba(255,255,255,0.5)');
          rg.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = rg;
          ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        }
        // Colour the density: purple tops in shadow, undersides lit by the low sun.
        ctx.globalCompositeOperation = 'source-in';
        const g = ctx.createLinearGradient(0, -pad * 0.4, 0, s.h + pad * 0.2);
        g.addColorStop(0, PALETTE.cloudTop);
        g.addColorStop(0.5, PALETTE.cloudMid);
        g.addColorStop(0.82, PALETTE.cloudLit);
        g.addColorStop(1, PALETTE.cloudRim);
        ctx.fillStyle = g;
        ctx.fillRect(-pad, -pad, W, H);
      } else {
        for (let i = 0; i < 10; i++) {
          const cx = s.w * (0.12 + 0.76 * rng.next());
          const cy = s.h * (0.3 + 0.4 * rng.next());
          const rx = s.w * (0.1 + 0.18 * rng.next());
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(1, (s.h * 0.45) / rx);
          const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
          rg.addColorStop(0, rgba(PALETTE.cirrus, 0.38));
          rg.addColorStop(1, rgba(PALETTE.cirrus, 0));
          ctx.fillStyle = rg;
          ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
          ctx.restore();
        }
      }
      return { canvas: c, x: s.x - pad, y: s.y - pad, w: W, h: H, speed: s.speed };
    });
  }

  // -------------------------------------------------------------------------
  private buildMountains(cam: Camera): HTMLCanvasElement {
    const [c, ctx] = this.layer(cam);
    const { L, R } = this.b;
    const blit = (src: HTMLCanvasElement): void => {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(src, 0, 0);
      ctx.restore();
    };
    const range = (seed: number, base: number, height: number, scale: number, top: string, bottom: string, haze: number, rim: number): void => {
      const [rc, r] = this.layer(cam);
      const n1 = noise1D(seed);
      const n2 = noise1D(seed + 1);
      const pts: Pt[] = [];
      for (let x = L - 10; x <= R + 10; x += 1) {
        const ridge = 1 - Math.abs(fbm(n1, x / scale, 3, 0.45));
        let h = height * (0.55 * Math.pow(ridge, 1.25) + 0.45 * (fbm(n2, x / (scale * 0.45), 4) * 0.5 + 0.5));
        h *= 1 - 0.55 * Math.exp(-(((x - SUN.x) / 44) ** 2));
        pts.push({ x, y: base - h });
      }
      r.beginPath();
      tracePolyline(r, pts);
      r.lineTo(R + 10, S + 4);
      r.lineTo(L - 10, S + 4);
      r.closePath();
      const g = r.createLinearGradient(0, base - height, 0, S);
      g.addColorStop(0, top);
      g.addColorStop(1, bottom);
      r.fillStyle = g;
      r.fill();
      if (haze > 0) {
        r.globalCompositeOperation = 'source-atop';
        const hz = r.createLinearGradient(0, base - height * 0.4, 0, S);
        hz.addColorStop(0, rgba(PALETTE.haze, 0));
        hz.addColorStop(1, rgba(PALETTE.haze, haze));
        r.fillStyle = hz;
        r.fillRect(L - 10, base - height, R - L + 20, S - base + height + 6);
        r.globalCompositeOperation = 'source-over';
      }
      rimLight(r, rc, 0, -0.6 * cam.baseScale, PALETTE.rim, rim, this.sunMask(cam, 230, 0.12));
      blit(rc);
    };

    // Three ranges, each nearer one darker and less hazy (aerial perspective).
    range(311, 140, 36, 70, '#a58ab8', '#e9a3a4', 0.55, 0.55);
    range(303, 150, 34, 52, PALETTE.farMountainTop, PALETTE.farMountainBase, 0.5, 0.8);

    // Mid hills with a tree line.
    const nMid = noise1D(306);
    {
      const [hc, h] = this.layer(cam);
      const rng = new Rng(307);
      h.beginPath();
      let first = true;
      for (let x = L - 10; x <= R + 10; x += 1.1) {
        const base = 160 - 8 * (fbm(nMid, x / 38 + 3, 4) * 0.5 + 0.5) - 5 * Math.exp(-(((x - 120) / 70) ** 2));
        const tree = rng.next() < 0.55 ? 1.4 + rng.next() * 3 : 0;
        if (first) {
          h.moveTo(x, base);
          first = false;
        } else h.lineTo(x - 0.55, base);
        if (tree > 0) {
          h.lineTo(x - 0.1, base - tree);
          h.lineTo(x + 0.35, base);
        } else h.lineTo(x, base);
      }
      h.lineTo(R + 10, S + 4);
      h.lineTo(L - 10, S + 4);
      h.closePath();
      const g = h.createLinearGradient(0, 140, 0, 172);
      g.addColorStop(0, PALETTE.midHillTop);
      g.addColorStop(1, PALETTE.midHillBase);
      h.fillStyle = g;
      h.fill();
      rimLight(h, hc, 0, -0.45 * cam.baseScale, PALETTE.rim, 0.75, this.sunMask(cam, 220, 0.15));
      blit(hc);
    }

    // Far shore just above the water, with a few warm cottage lights.
    {
      const rng = new Rng(308);
      ctx.beginPath();
      ctx.moveTo(L - 10, 167);
      for (let x = L - 10; x <= R + 10; x += 1.4) {
        const top = 166.4 + Math.sin(x * 0.07) * 0.8 - (rng.next() < 0.4 ? 1 + rng.next() * 2.2 : 0);
        ctx.lineTo(x, top);
      }
      ctx.lineTo(R + 10, S + 2);
      ctx.lineTo(L - 10, S + 2);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, 163, 0, S);
      g.addColorStop(0, PALETTE.shoreHaze);
      g.addColorStop(1, PALETTE.shore);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      for (const lx of [198, 216, 372]) {
        const rg = ctx.createRadialGradient(lx, 169.8, 0, lx, 169.8, 3.2);
        rg.addColorStop(0, 'rgba(255,200,120,0.9)');
        rg.addColorStop(0.2, 'rgba(255,170,90,0.35)');
        rg.addColorStop(1, 'rgba(255,170,90,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(lx - 3.2, 166.6, 6.4, 6.4);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    return c;
  }

  // -------------------------------------------------------------------------
  private groundPath(): { path: Path2D; line: Pt[] } {
    const { L, R, B } = this.b;
    const line: Pt[] = [{ x: L - 30, y: bankY(L - 30) }];
    for (const p of LEFT_BANK) if (p.x >= L - 30) line.push(p);
    for (const p of LAKEBED) line.push(p);
    for (const p of RIGHT_BANK) if (p.x <= R + 30) line.push(p);
    line.push({ x: R + 30, y: bankY(R + 30) });
    const path = new Path2D();
    path.moveTo(line[0].x, line[0].y);
    for (const p of line) path.lineTo(p.x, p.y);
    path.lineTo(R + 30, B + 40);
    path.lineTo(L - 30, B + 40);
    path.closePath();
    return { path, line };
  }

  private buildEarth(cam: Camera): HTMLCanvasElement {
    const [c, ctx] = this.layer(cam);
    const { L, R, B } = this.b;
    const { path: ground, line } = this.groundPath();

    const g = ctx.createLinearGradient(0, 148, 0, Math.max(B, 262));
    g.addColorStop(0, '#2a1d1f');
    g.addColorStop(1, PALETTE.soilDeep);
    ctx.fillStyle = g;
    ctx.fill(ground);

    ctx.save();
    ctx.clip(ground);
    ctx.lineJoin = 'round';
    // Soil horizons that follow the surface (and the lake bed): topsoil, clay, rock.
    for (const [off, w, col] of [
      [34, 26, '#1d1419'],
      [18, 16, '#2c1f22'],
      [9, 9, '#3b2a24'],
      [3.2, 5, '#4b3424'],
    ] as const) {
      ctx.beginPath();
      tracePolyline(
        ctx,
        line.map((p) => ({ x: p.x, y: p.y + off })),
      );
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.stroke();
    }
    const rng = new Rng(404);
    const n = noise1D(405);
    for (let k = 0; k < 16; k++) {
      const y0 = 164 + k * 6.5;
      ctx.beginPath();
      for (let x = L - 30; x <= R + 30; x += 3) {
        const y = y0 + n(x / 26 + k * 3.1) * 2.6;
        if (x === L - 30) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(PALETTE.strata, 0.14 + 0.12 * rng.next());
      ctx.lineWidth = 0.3 + rng.next() * 0.5;
      ctx.stroke();
    }
    // Stones with a lit upper edge.
    for (let i = 0; i < 190; i++) {
      const x = L + rng.next() * (R - L);
      const top = x > WORLD.lakeLeft && x < WORLD.lakeRight ? bedY(x) : bankY(x);
      const y = top + 4 + rng.next() * Math.max(10, B + 10 - top);
      const r = 0.4 + Math.pow(rng.next(), 2.6) * 2.1;
      const shade = 34 + Math.floor(rng.next() * 30);
      const rot = rng.next() * Math.PI;
      ctx.fillStyle = `rgba(${shade + 10},${shade},${shade + 6},${(0.5 + rng.next() * 0.35).toFixed(2)})`;
      ctx.beginPath();
      // Angular little stones: a jittered hexagon.
      for (let k = 0; k < 6; k++) {
        const a = rot + (k / 6) * TAU;
        const rr = r * (0.75 + rng.next() * 0.4);
        const px = x + Math.cos(a) * rr * 1.3;
        const py = y + Math.sin(a) * rr;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }
    // Roots under the pine.
    ctx.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      let x = 84 + rng.next() * 10;
      let y = bankY(x) + 1;
      let a = Math.PI / 2 + (rng.next() - 0.5) * 2.4;
      let w = 1.3 + rng.next() * 0.7;
      for (let s = 0; s < 10; s++) {
        a += (rng.next() - 0.5) * 0.6;
        const nx = x + Math.cos(a) * 2.8;
        const ny = y + Math.abs(Math.sin(a)) * 2.4 + 0.6;
        ctx.strokeStyle = 'rgba(28,17,14,0.85)';
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        x = nx;
        y = ny;
        w *= 0.84;
      }
    }
    ctx.restore();

    // Grass sod along both banks, lit on top.
    const { L: l, R: r } = this.b;
    const left = LEFT_BANK.filter((p) => p.x >= l - 30);
    const right = RIGHT_BANK.filter((p) => p.x <= r + 30);
    ctx.lineCap = 'round';
    for (const bank of [left, right]) {
      for (const [dy, w, col] of [
        [0.2, 3.6, PALETTE.grass],
        [-1.0, 1.4, PALETTE.grassMid],
        [-1.7, 0.4, rgba(PALETTE.grassLit, 0.45)],
      ] as const) {
        ctx.beginPath();
        tracePolyline(
          ctx,
          bank.map((p) => ({ x: p.x, y: p.y + dy })),
        );
        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        ctx.stroke();
      }
    }
    return c;
  }

  // -------------------------------------------------------------------------
  private basinPath(): Path2D {
    const p = new Path2D();
    p.moveTo(LAKEBED[0].x, LAKEBED[0].y);
    for (const q of LAKEBED) p.lineTo(q.x, q.y);
    p.lineTo(WORLD.lakeRight + 2, S - 4);
    p.lineTo(WORLD.lakeLeft - 2, S - 4);
    p.closePath();
    return p;
  }

  private buildWater(cam: Camera): HTMLCanvasElement {
    const [c, ctx] = this.layer(cam);
    const basin = this.basinPath();
    const x0 = WORLD.lakeLeft - 4;
    const w = WORLD.lakeRight - WORLD.lakeLeft + 8;
    ctx.save();
    ctx.clip(basin);
    const g = ctx.createLinearGradient(0, S - 4, 0, 254);
    g.addColorStop(0, PALETTE.waterTop);
    g.addColorStop(0.12, PALETTE.waterShallow);
    g.addColorStop(0.35, PALETTE.waterMid);
    g.addColorStop(0.65, PALETTE.waterDeep);
    g.addColorStop(1, PALETTE.waterBottom);
    ctx.fillStyle = g;
    ctx.fillRect(x0, S - 4, w, 90);

    const rng = new Rng(505);
    // Distant, hazy silhouettes far behind the school.
    ctx.fillStyle = 'rgba(8,40,52,0.32)';
    for (let i = 0; i < 10; i++) {
      const x = 165 + rng.next() * 250;
      const y = bedY(x);
      ctx.beginPath();
      ctx.ellipse(x, y - 1, 5 + rng.next() * 10, 3 + rng.next() * 5, 0, Math.PI, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(20,70,70,0.26)';
    ctx.lineCap = 'round';
    for (let i = 0; i < 30; i++) {
      const x = 150 + rng.next() * 270;
      const y = bedY(x);
      const h = 10 + rng.next() * 30;
      ctx.lineWidth = 0.5 + rng.next() * 0.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + (rng.next() - 0.5) * 8, y - h * 0.6, x + (rng.next() - 0.5) * 10, y - h);
      ctx.stroke();
    }

    // Sand along the bed, with a lit upper edge.
    ctx.lineJoin = 'round';
    for (const [dy, lw, col] of [
      [0, 10, PALETTE.sandDark],
      [0, 4.6, PALETTE.sand],
      [-2.2, 0.45, 'rgba(255,236,190,0.3)'],
    ] as const) {
      ctx.beginPath();
      tracePolyline(
        ctx,
        LAKEBED.map((q) => ({ x: q.x, y: q.y + dy })),
      );
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    // Pebbles.
    for (let i = 0; i < 110; i++) {
      const x = WORLD.lakeLeft + 6 + rng.next() * (WORLD.lakeRight - WORLD.lakeLeft - 12);
      const y = bedY(x) - 1.3 - rng.next() * 1.3;
      const r = 0.35 + Math.pow(rng.next(), 2) * 1.1;
      const shade = Math.floor(90 + rng.next() * 90);
      ctx.fillStyle = `rgb(${shade + 20},${shade + 8},${shade - 10})`;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.4, r, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,245,220,0.25)';
      ctx.beginPath();
      ctx.ellipse(x - r * 0.3, y - r * 0.35, r * 0.6, r * 0.3, 0, 0, TAU);
      ctx.fill();
    }
    // Mossy rocks and a sunken branch.
    for (const [x, rx, ry] of [
      [205, 8, 4.6],
      [356, 10, 5.2],
      [168, 5, 3.4],
    ] as const) {
      const y = bedY(x) - 0.6;
      const rg = ctx.createLinearGradient(0, y - ry, 0, y + 1);
      rg.addColorStop(0, '#62805a');
      rg.addColorStop(0.35, '#5a5852');
      rg.addColorStop(1, '#2c2a2e');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, -0.05, Math.PI, TAU);
      ctx.lineTo(x + rx, y + 1);
      ctx.lineTo(x - rx, y + 1);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(298, bedY(298) - 2.1);
    ctx.rotate(-0.08);
    const lg = ctx.createLinearGradient(0, -1.6, 0, 1.6);
    lg.addColorStop(0, '#6e5440');
    lg.addColorStop(1, '#2e2219');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.roundRect(-16, -1.5, 32, 3, 1.5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,28,20,0.85)';
    ctx.lineWidth = 0.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(8, -1);
    ctx.lineTo(12, -6);
    ctx.lineTo(14, -8.5);
    ctx.stroke();
    ctx.restore();
    ctx.restore();
    return c;
  }

  private buildFog(cam: Camera): HTMLCanvasElement {
    const [c, ctx] = this.layer(cam);
    ctx.clip(this.basinPath());
    const g = ctx.createLinearGradient(0, S, 0, 254);
    g.addColorStop(0, 'rgba(18,70,84,0.10)');
    g.addColorStop(0.35, 'rgba(10,46,66,0.2)');
    g.addColorStop(1, 'rgba(5,22,42,0.5)');
    ctx.fillStyle = g;
    ctx.fillRect(WORLD.lakeLeft - 4, S - 4, WORLD.lakeRight - WORLD.lakeLeft + 8, 90);
    return c;
  }

  /** Where caustics may land: a soft band along the bed, barely anywhere else. */
  private buildCausticMask(cam: Camera): HTMLCanvasElement {
    const [c, ctx] = this.layer(cam);
    ctx.clip(this.basinPath());
    ctx.fillStyle = 'rgba(0,0,0,0.04)';
    ctx.fillRect(WORLD.lakeLeft - 4, S - 4, WORLD.lakeRight - WORLD.lakeLeft + 8, 90);
    ctx.lineJoin = 'round';
    for (const [w, a] of [
      [24, 0.16],
      [15, 0.3],
      [8, 0.6],
    ] as const) {
      ctx.beginPath();
      tracePolyline(ctx, LAKEBED);
      ctx.strokeStyle = `rgba(0,0,0,${a})`;
      ctx.lineWidth = w;
      ctx.stroke();
    }
    return c;
  }

  // -------------------------------------------------------------------------
  private buildTrees(cam: Camera): HTMLCanvasElement {
    const [c, ctx] = this.layer(cam);
    const rng = new Rng(606);
    drawBlackPine(ctx, 88, bankY(88) + 1.5, 1, rng);
    drawBlackPine(ctx, -18, bankY(-18) + 1, 0.62, rng);
    drawBush(ctx, 470, bankY(470) + 1, 13, rng);
    drawBush(ctx, 496, bankY(496) + 1, 18, rng);
    drawBlackPine(ctx, 540, bankY(540) + 1, 0.7, rng);
    // Warm rim on the sun side, then a soft wash of sunlight.
    rimLight(ctx, c, 0.7 * cam.baseScale, 0.1 * cam.baseScale, '#ffb46a', 0.85);
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    const rg = ctx.createRadialGradient(SUN.x, SUN.y, 0, SUN.x, SUN.y, 320);
    rg.addColorStop(0, 'rgba(255,150,80,0.2)');
    rg.addColorStop(1, 'rgba(255,150,80,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(this.b.L, this.b.T, this.b.R - this.b.L, this.b.B - this.b.T);
    ctx.restore();
    return c;
  }

  private buildVignette(cam: Camera): HTMLCanvasElement {
    const [c, ctx] = makeCanvas(cam.pxW, cam.pxH);
    const w = cam.pxW;
    const h = cam.pxH;
    const r = Math.hypot(w, h) / 2;
    const g = ctx.createRadialGradient(w / 2, h * 0.45, r * 0.45, w / 2, h * 0.45, r * 1.05);
    g.addColorStop(0, 'rgba(10,4,20,0)');
    g.addColorStop(1, 'rgba(10,4,20,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return c;
  }
}

/**
 * Japanese black pine (kuromatsu): a twisted trunk, a few long branches and
 * flat, cloud-like pads of needles. `s` scales the whole tree.
 */
function drawBlackPine(ctx: Ctx, x0: number, yBase: number, s: number, rng: Rng): void {
  const P = (dx: number, dy: number): Pt => ({ x: x0 + dx * s, y: yBase + dy * s });
  const trunk = [P(0, 2), P(4, -18), P(2, -38), P(9, -60), P(16, -80), P(12, -98), P(18, -112)];
  const width = (u: number): number => (7.4 - 5.4 * u) * s;

  // Trunk as a ribbon around its centre line.
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < trunk.length; i++) {
    const a = trunk[Math.max(0, i - 1)];
    const b = trunk[Math.min(trunk.length - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const w = width(i / (trunk.length - 1)) / 2;
    left.push({ x: trunk[i].x + nx * w, y: trunk[i].y + ny * w });
    right.push({ x: trunk[i].x - nx * w, y: trunk[i].y - ny * w });
  }
  ctx.fillStyle = PALETTE.trunk;
  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < left.length - 1; i++) ctx.quadraticCurveTo(left[i].x, left[i].y, (left[i].x + left[i + 1].x) / 2, (left[i].y + left[i + 1].y) / 2);
  ctx.lineTo(left[left.length - 1].x, left[left.length - 1].y);
  ctx.lineTo(right[right.length - 1].x, right[right.length - 1].y);
  for (let i = right.length - 2; i > 0; i--) ctx.quadraticCurveTo(right[i].x, right[i].y, (right[i].x + right[i - 1].x) / 2, (right[i].y + right[i - 1].y) / 2);
  ctx.lineTo(right[0].x, right[0].y);
  ctx.closePath();
  ctx.fill();
  // Bark plates.
  ctx.strokeStyle = 'rgba(70,48,38,0.55)';
  ctx.lineWidth = 0.3 * s;
  for (let i = 0; i < 26; i++) {
    const u = rng.next() * 0.85;
    const k = Math.min(trunk.length - 2, Math.floor(u * (trunk.length - 1)));
    const f = u * (trunk.length - 1) - k;
    const x = trunk[k].x + (trunk[k + 1].x - trunk[k].x) * f;
    const y = trunk[k].y + (trunk[k + 1].y - trunk[k].y) * f;
    const w = width(u) * 0.35;
    ctx.beginPath();
    ctx.moveTo(x - w, y);
    ctx.lineTo(x + w * (0.3 + rng.next() * 0.6), y + 0.4 * s);
    ctx.stroke();
  }

  // Branches → pads.
  const pads: { x: number; y: number; rx: number; ry: number; from: number }[] = [
    { x: 18, y: -117, rx: 16, ry: 5.4, from: 6 },
    { x: 6, y: -109, rx: 11, ry: 4.2, from: 5 },
    { x: 31, y: -107, rx: 10, ry: 3.8, from: 5 },
    { x: 38, y: -93, rx: 17, ry: 5, from: 4 },
    { x: 52, y: -89, rx: 10, ry: 3.6, from: 4 },
    { x: -6, y: -83, rx: 16, ry: 4.8, from: 4 },
    { x: -19, y: -79, rx: 9, ry: 3.4, from: 3 },
    { x: 35, y: -65, rx: 18, ry: 5.3, from: 3 },
    { x: 50, y: -61, rx: 11, ry: 3.8, from: 3 },
    { x: -12, y: -55, rx: 17, ry: 5.1, from: 2 },
    { x: -26, y: -51, rx: 10, ry: 3.4, from: 2 },
    { x: 25, y: -37, rx: 15, ry: 4.8, from: 1 },
    { x: -9, y: -29, rx: 12, ry: 4.1, from: 1 },
  ];
  ctx.strokeStyle = PALETTE.trunk;
  ctx.lineCap = 'round';
  for (const p of pads) {
    const a = trunk[p.from];
    const tx = x0 + p.x * s;
    const ty = yBase + (p.y + 2) * s;
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo((a.x + tx) / 2, Math.min(a.y, ty) - 4 * s, tx, ty);
    ctx.stroke();
  }
  for (const p of pads) {
    drawPad(ctx, x0 + p.x * s, yBase + p.y * s, p.rx * s, p.ry * s, rng);
  }
}

/** A flat, lumpy cloud of needles with short tufts hanging underneath. */
function drawPad(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, rng: Rng): void {
  const n = 110;
  const p1 = rng.next() * TAU;
  const p2 = rng.next() * TAU;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU;
    const below = Math.sin(a) > 0;
    let r = 1 + 0.11 * Math.sin(3 * a + p1) + 0.06 * Math.sin(7 * a + p2) + (rng.next() - 0.5) * 0.05;
    if (below && i % 2 === 0) r += 0.05 + rng.next() * 0.12;
    if (!below) r *= 1 + 0.12 * Math.max(0, -Math.sin(a)) * Math.sin(5 * a + p2);
    const x = cx + Math.cos(a) * rx * r;
    const y = cy + Math.sin(a) * ry * r * (below ? 1.15 : 1.05);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  const g = ctx.createLinearGradient(0, cy - ry, 0, cy + ry * 1.6);
  g.addColorStop(0, '#2a3f33');
  g.addColorStop(0.45, PALETTE.pineMid);
  g.addColorStop(1, PALETTE.pineDark);
  ctx.fillStyle = g;
  ctx.fill();
  // Needle texture on the top surface.
  ctx.strokeStyle = 'rgba(120,160,120,0.18)';
  ctx.lineWidth = 0.18;
  for (let i = 0; i < rx * 1.6; i++) {
    const x = cx + (rng.next() - 0.5) * rx * 1.6;
    const y = cy - ry * 0.5 + rng.next() * ry * 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng.next() - 0.5) * 1.6, y - 0.8 - rng.next() * 0.8);
    ctx.stroke();
  }
}

function drawBush(ctx: Ctx, x0: number, yBase: number, size: number, rng: Rng): void {
  for (let i = 0; i < 16; i++) {
    const a = Math.PI * (1.05 + rng.next() * 0.9);
    const d = size * (0.2 + rng.next() * 0.55);
    const cx = x0 + Math.cos(a) * d * 1.2;
    const cy = yBase - size * 0.35 + Math.sin(a) * d * 0.8;
    const r = size * (0.22 + rng.next() * 0.25);
    const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.4, 0, cx, cy, r);
    g.addColorStop(0, '#2a3a2a');
    g.addColorStop(1, '#141d17');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fill();
  }
}

/**
 * Tileable caustic texture: Worley noise F2 − F1 on a domain-warped torus,
 * giving the bright, interlocking web you see on a sunlit lake bed.
 */
export function makeCausticTile(size: number, cells: number, seed: number): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(size, size);
  const rng = new Rng(seed);
  const pts: number[] = [];
  for (let i = 0; i < cells * cells; i++) pts.push(rng.next(), rng.next());
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let u = px / size;
      let v = py / size;
      u += 0.035 * Math.sin(TAU * 2 * v) + 0.02 * Math.sin(TAU * 3 * (u + v));
      v += 0.035 * Math.sin(TAU * 2 * u);
      const gu = u * cells;
      const gv = v * cells;
      const cx = Math.floor(gu);
      const cy = Math.floor(gv);
      let f1 = 9;
      let f2 = 9;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nx = cx + ox;
          const ny = cy + oy;
          const wx = ((nx % cells) + cells) % cells;
          const wy = ((ny % cells) + cells) % cells;
          const k = (wy * cells + wx) * 2;
          const dx = nx + pts[k] - gu;
          const dy = ny + pts[k + 1] - gv;
          const dd = Math.sqrt(dx * dx + dy * dy);
          if (dd < f1) {
            f2 = f1;
            f1 = dd;
          } else if (dd < f2) f2 = dd;
        }
      }
      const e = f2 - f1;
      const line = 1 - smoothstep(0, 0.07, e);
      const glow = 0.35 * (1 - smoothstep(0, 0.22, e));
      const a = clamp(line + glow, 0, 1);
      const o = (py * size + px) * 4;
      d[o] = 215;
      d[o + 1] = 255;
      d[o + 2] = 235;
      d[o + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
