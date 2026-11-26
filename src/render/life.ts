import { Rng } from '../sim/rng.ts';
import { WORLD } from '../sim/params.ts';
import { LAKEBED, bankY, bedY } from './geometry.ts';
import { PALETTE } from './palette.ts';
import { glowSprite, rgba, type Ctx } from './util.ts';
import type { WaterFx } from './water.ts';

const S = WORLD.surfaceY;
const TAU = Math.PI * 2;

interface Blade {
  x: number;
  y: number;
  h: number;
  lean: number;
  phase: number;
}

interface Weed {
  x: number;
  y: number;
  h: number;
  w: number;
  phase: number;
  amp: number;
}

interface Reed {
  x: number;
  base: number;
  top: number;
  phase: number;
  head: boolean;
  w: number;
}

interface Bubble {
  x: number;
  y: number;
  r: number;
  vy: number;
  phase: number;
}

/** Plants and small particles that make the scene feel alive. */
export class Life {
  private readonly grass: Blade[][] = [[], [], []];
  private readonly weedsBack: Weed[] = [];
  private readonly weedsFront: Weed[] = [];
  private readonly reeds: Reed[] = [];
  private readonly lilies: { x: number; r: number; phase: number; flower: boolean }[] = [];
  private bubbles: Bubble[] = [];
  private readonly vents: { x: number; next: number }[] = [];
  private readonly motes: { x: number; y: number; phase: number; r: number }[] = [];
  private readonly fireflies: { x: number; y: number; phase: number; freq: number; fx: number; fy: number }[] = [];
  private readonly rng: Rng;
  private readonly fireGlow = glowSprite(64, 'rgba(250,255,190,1)', 'rgba(210,255,120,0.35)');
  private readonly moteGlow = glowSprite(32, 'rgba(230,255,250,0.9)', 'rgba(200,240,240,0.25)');

  constructor(seed: number) {
    const r = (this.rng = new Rng(seed));
    // Grass along both banks, three height classes.
    const addBlades = (x0: number, x1: number, density: number): void => {
      for (let x = x0; x < x1; x += 1 / density) {
        const cls = r.next() < 0.6 ? 0 : r.next() < 0.7 ? 1 : 2;
        const near = Math.exp(-((Math.min(Math.abs(x - WORLD.lakeLeft), Math.abs(x - WORLD.lakeRight)) / 18) ** 2));
        this.grass[cls].push({
          x: x + r.next() * 0.6,
          y: bankY(x) - 0.6,
          h: [1.4, 2.8, 4.6][cls] * (0.6 + r.next() * 0.8) * (1 + near * 0.8),
          lean: (r.next() - 0.5) * 0.5,
          phase: r.next() * TAU,
        });
      }
    };
    addBlades(-140, WORLD.lakeLeft - 3, 1.7);
    addBlades(WORLD.lakeRight + 3, 640, 1.7);

    // Eelgrass along the bed.
    for (let i = 0; i < 34; i++) {
      const x = 156 + r.next() * 262;
      const w: Weed = { x, y: bedY(x) - 0.5, h: 10 + r.next() * 30, w: 0.7 + r.next() * 0.9, phase: r.next() * TAU, amp: 1.8 + r.next() * 2.6 };
      (i < 24 ? this.weedsBack : this.weedsFront).push(w);
    }
    // Reeds and cattails at the right shore.
    for (const [x, top, head] of [
      [419, 128, true],
      [423, 118, false],
      [426.5, 134, true],
      [430, 112, true],
      [433.5, 129, false],
      [437, 121, true],
      [442, 136, false],
      [446.5, 125, true],
      [451, 140, false],
    ] as const) {
      const base = x < WORLD.lakeRight ? bedY(x) : bankY(x);
      this.reeds.push({ x, base, top, phase: r.next() * TAU, head, w: 0.55 + r.next() * 0.3 });
    }
    this.lilies.push({ x: 352, r: 5.4, phase: 0.3, flower: false }, { x: 367, r: 4.4, phase: 2.1, flower: true }, { x: 382, r: 5.8, phase: 4.0, flower: false });
    this.vents.push({ x: 212, next: 1 }, { x: 300, next: 2.4 }, { x: 352, next: 3.3 });
    for (let i = 0; i < 56; i++) {
      this.motes.push({ x: 160 + r.next() * 252, y: 178 + r.next() * 66, phase: r.next() * TAU, r: 0.6 + r.next() * 1.1 });
    }
    for (let i = 0; i < 18; i++) {
      const left = i < 11;
      const x = left ? -40 + r.next() * 180 : 430 + r.next() * 110;
      this.fireflies.push({ x, y: bankY(x) - 2 - r.next() * 14, phase: r.next() * TAU, freq: 0.6 + r.next() * 0.9, fx: 0.2 + r.next() * 0.3, fy: 0.25 + r.next() * 0.35 });
    }
  }

  update(dt: number, t: number, water: WaterFx): void {
    const r = this.rng;
    for (const v of this.vents) {
      if (t < v.next) continue;
      v.next = t + 1.4 + r.next() * 3.6;
      const n = 2 + Math.floor(r.next() * 4);
      for (let i = 0; i < n; i++) {
        const rad = 0.3 + r.next() * 0.65;
        this.bubbles.push({ x: v.x + (r.next() - 0.5) * 3, y: bedY(v.x) - 2 - i * 2.2, r: rad, vy: -(8 + 10 * rad), phase: r.next() * TAU });
      }
    }
    for (const b of this.bubbles) b.y += b.vy * dt;
    if (this.bubbles.length) {
      this.bubbles = this.bubbles.filter((b) => {
        if (b.y > water.surfaceAt(b.x, t) + b.r) return true;
        water.addRipple(b.x, t, 0.28 * b.r);
        return false;
      });
    }
    if (dt > 0 && this.bubbles.length > 200) this.bubbles.splice(0, this.bubbles.length - 200);
  }

  drawWeeds(ctx: Ctx, t: number, front: boolean): void {
    const list = front ? this.weedsFront : this.weedsBack;
    for (const w of list) {
      const segs = 10;
      const left: number[] = [];
      const right: number[] = [];
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const off = w.amp * Math.pow(u, 1.5) * Math.sin(t * 0.9 + w.phase + u * 2.4) + Math.pow(u, 2) * 2.2;
        const cx = w.x + off;
        const cy = w.y - u * w.h;
        const half = w.w * (1 - u * 0.85) * 0.5;
        left.push(cx - half, cy);
        right.push(cx + half, cy);
      }
      ctx.beginPath();
      ctx.moveTo(left[0], left[1]);
      for (let i = 2; i < left.length; i += 2) ctx.lineTo(left[i], left[i + 1]);
      for (let i = right.length - 2; i >= 0; i -= 2) ctx.lineTo(right[i], right[i + 1]);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, w.y, 0, w.y - w.h);
      if (front) {
        g.addColorStop(0, '#1f5a3e');
        g.addColorStop(0.6, PALETTE.weedFront);
        g.addColorStop(1, PALETTE.weedTip);
      } else {
        g.addColorStop(0, rgba(PALETTE.weedBack, 0.9));
        g.addColorStop(1, rgba('#3c7c62', 0.75));
      }
      ctx.fillStyle = g;
      ctx.fill();
    }
  }

  /** Reeds: the submerged part ('under', drawn inside the water clip) or the part above it. */
  drawReeds(ctx: Ctx, t: number, part: 'under' | 'above'): void {
    ctx.save();
    ctx.lineCap = 'round';
    for (const r of this.reeds) {
      const sway = (u: number): number => 1.6 * u * u * Math.sin(t * 0.8 + r.phase) + 0.6 * u * u * Math.sin(t * 2.1 + r.phase * 2);
      const len = r.base - r.top;
      const stem = part === 'under' ? '#204238' : '#2c3b23';
      ctx.strokeStyle = stem;
      ctx.lineWidth = r.w;
      ctx.beginPath();
      for (let s = 0; s <= 12; s++) {
        const u = s / 12;
        const x = r.x + sway(u);
        const y = r.base - u * len;
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      // Two arching leaves per reed.
      for (const side of [-1, 1]) {
        const u0 = 0.25 + (r.phase % 0.3);
        const bx = r.x + sway(u0);
        const by = r.base - u0 * len;
        const tipU = Math.min(0.95, u0 + 0.45);
        const tx = r.x + sway(tipU) + side * (6 + 3 * Math.sin(r.phase));
        const ty = r.base - tipU * len + 6;
        ctx.strokeStyle = part === 'under' ? '#1d3d34' : '#34482a';
        ctx.lineWidth = r.w * 0.8;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx + side * 1.5, (by + ty) / 2 - 10, tx, ty);
        ctx.stroke();
      }
      if (part === 'above' && r.head) {
        const u = 0.86;
        const hx = r.x + sway(u);
        const hy = r.base - u * len;
        const g = ctx.createLinearGradient(hx - 0.8, 0, hx + 0.8, 0);
        g.addColorStop(0, '#3a2418');
        g.addColorStop(0.7, '#6e4127');
        g.addColorStop(1, '#c0794a');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(hx - 0.85, hy - 4, 1.7, 7.5, 0.85);
        ctx.fill();
        ctx.strokeStyle = '#2c3b23';
        ctx.lineWidth = 0.25;
        ctx.beginPath();
        ctx.moveTo(hx, hy - 4);
        ctx.lineTo(hx + sway(1) - sway(u), r.top);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawLilyStems(ctx: Ctx, t: number): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(40,90,70,0.65)';
    ctx.lineWidth = 0.35;
    for (const l of this.lilies) {
      const bottom = bedY(l.x);
      ctx.beginPath();
      ctx.moveTo(l.x + 1, bottom);
      ctx.bezierCurveTo(l.x - 3, bottom - 25, l.x + 3 + Math.sin(t * 0.7 + l.phase), S + 18, l.x, S + 0.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawLilies(ctx: Ctx, t: number, water: WaterFx): void {
    for (const l of this.lilies) {
      const y = water.surfaceAt(l.x, t) - 0.25;
      const g = ctx.createLinearGradient(0, y - 0.8, 0, y + 0.6);
      g.addColorStop(0, PALETTE.lilyLit);
      g.addColorStop(1, PALETTE.lilyPad);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(l.x, y, l.r, 0.75, Math.sin(t * 0.9 + l.phase) * 0.012, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,220,160,0.35)';
      ctx.lineWidth = 0.2;
      ctx.beginPath();
      ctx.ellipse(l.x, y - 0.1, l.r * 0.96, 0.6, 0, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
      if (l.flower) this.drawFlower(ctx, l.x + 0.6, y - 0.4);
    }
  }

  private drawFlower(ctx: Ctx, x: number, y: number): void {
    const petals = [-62, -40, -18, 0, 18, 40, 62];
    for (let pass = 0; pass < 2; pass++) {
      for (const a of petals) {
        const back = pass === 0;
        ctx.save();
        ctx.translate(x + (back ? a * 0.012 : 0), y);
        ctx.rotate(((a * (back ? 0.75 : 1)) * Math.PI) / 180);
        const g = ctx.createLinearGradient(0, 0, 0, -3.2);
        g.addColorStop(0, back ? '#c56f93' : '#e488aa');
        g.addColorStop(1, back ? '#f2c4d6' : '#fff2f6');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(-0.9, -1.6, 0, -3.2);
        ctx.quadraticCurveTo(0.9, -1.6, 0, 0);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.fillStyle = '#ffd25e';
    ctx.beginPath();
    ctx.ellipse(x, y - 0.6, 0.9, 0.45, 0, 0, TAU);
    ctx.fill();
  }

  drawBubbles(ctx: Ctx, t: number): void {
    ctx.save();
    for (const b of this.bubbles) {
      const x = b.x + Math.sin(t * 5 + b.phase) * 0.35;
      ctx.strokeStyle = 'rgba(220,250,255,0.55)';
      ctx.lineWidth = 0.12;
      ctx.beginPath();
      ctx.arc(x, b.y, b.r, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = 'rgba(220,250,255,0.12)';
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.arc(x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.22, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  drawMotes(ctx: Ctx, t: number): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const m of this.motes) {
      const x = m.x + Math.sin(t * 0.21 + m.phase) * 3;
      const y = m.y + Math.sin(t * 0.33 + m.phase * 1.7) * 2;
      const a = 0.18 + 0.22 * Math.sin(t * 1.3 + m.phase * 3);
      if (a <= 0.02) continue;
      ctx.globalAlpha = a;
      ctx.drawImage(this.moteGlow, x - m.r / 2, y - m.r / 2, m.r, m.r);
    }
    ctx.restore();
  }

  /** Grass blades sway with layered sines plus a slow gust that travels across. */
  drawGrass(ctx: Ctx, t: number): void {
    ctx.save();
    ctx.lineCap = 'round';
    const widths = [0.28, 0.34, 0.42];
    for (let cls = 0; cls < 3; cls++) {
      const blades = this.grass[cls];
      const dark = new Path2D();
      const lit = new Path2D();
      for (const b of blades) {
        const gust = 0.14 * Math.pow(Math.max(0, Math.sin(t * 0.35 - b.x * 0.012)), 4);
        const a = b.lean + 0.1 * Math.sin(t * 1.7 + b.x * 0.09 + b.phase) + 0.05 * Math.sin(t * 3.1 + b.x * 0.31) + gust;
        const tx = b.x + Math.sin(a) * b.h;
        const ty = b.y - Math.cos(a) * b.h;
        const cx = b.x + Math.sin(a * 0.4) * b.h * 0.5;
        const cy = b.y - b.h * 0.55;
        dark.moveTo(b.x, b.y);
        dark.quadraticCurveTo(cx, cy, tx, ty);
        // Point at 65 % along the curve → lit tip.
        const u = 0.65;
        const mx = (1 - u) * (1 - u) * b.x + 2 * (1 - u) * u * cx + u * u * tx;
        const my = (1 - u) * (1 - u) * b.y + 2 * (1 - u) * u * cy + u * u * ty;
        lit.moveTo(mx, my);
        lit.lineTo(tx, ty);
      }
      ctx.lineWidth = widths[cls];
      ctx.strokeStyle = cls === 2 ? '#1a2617' : PALETTE.grass;
      ctx.stroke(dark);
      ctx.lineWidth = widths[cls] * 0.8;
      ctx.strokeStyle = rgba(PALETTE.grassLit, cls === 0 ? 0.55 : 0.7);
      ctx.stroke(lit);
    }
    ctx.restore();
  }

  drawFireflies(ctx: Ctx, t: number): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const f of this.fireflies) {
      const x = f.x + 5 * Math.sin(t * f.fx + f.phase);
      const y = f.y + 2.6 * Math.sin(t * f.fy + f.phase * 1.3);
      const b = 0.08 + Math.pow(Math.max(0, Math.sin(t * f.freq + f.phase)), 6);
      ctx.globalAlpha = Math.min(1, b);
      ctx.drawImage(this.fireGlow, x - 3.2, y - 3.2, 6.4, 6.4);
    }
    ctx.restore();
  }

  /** Lake-bed polyline (for anything that needs to hug the bottom). */
  get bed(): typeof LAKEBED {
    return LAKEBED;
  }
}
