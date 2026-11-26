import { makeCanvas, mix, type Ctx } from './util.ts';
import type { Pt } from './geometry.ts';

/**
 * Procedural sprite atlases. Nothing is loaded from disk: every frame is drawn
 * with Canvas 2D paths and gradients at exactly the resolution the camera
 * needs (rebuilt when the zoom changes), so sprites stay crisp at any size.
 *
 * Both species are side views facing right; the renderer flips and tilts them.
 */

export interface Frame {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Sprite origin inside the frame, in atlas pixels. */
  ox: number;
  oy: number;
}

export class Atlas {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: Ctx;
  readonly frames: Frame[] = [];
  /** Atlas pixels per scene unit. */
  readonly k: number;

  constructor(k: number, w: number, h: number) {
    this.k = k;
    [this.canvas, this.ctx] = makeCanvas(w, h);
  }
}

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** Smooth closed/open outline through points with quadratic midpoints. */
function smoothThrough(ctx: Ctx, pts: readonly Pt[]): void {
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2);
  }
  ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
}

// ---------------------------------------------------------------------------
// Swallow
// ---------------------------------------------------------------------------

export const BIRD_FRAMES = 8;
export const BIRD_GLIDE = 8;
const BIRD_CELL = { w: 19, h: 17, ox: 9.6, oy: 8.6 };

/** Wing angle of flap frame f (degrees, + = up). Frame 8 is the glide pose. */
export function birdWingAngle(f: number): number {
  return f >= BIRD_FRAMES ? 14 : 8 + 54 * Math.cos((TAU * f) / BIRD_FRAMES);
}

// Wing planform: [span 0..1, chord offset along the body]. Sickle-shaped.
const WING_LE: [number, number][] = [
  [0, 1.05],
  [0.28, 0.85],
  [0.55, 0.2],
  [0.8, -0.85],
  [1, -2.15],
];
const WING_TE: [number, number][] = [
  [1, -2.15],
  [0.86, -2.2],
  [0.62, -1.95],
  [0.34, -1.5],
  [0.1, -1.15],
  [0, -1.0],
];

function drawWing(ctx: Ctx, th: number, far: boolean): void {
  const L = far ? 5.9 : 6.5;
  const sx = far ? 0.45 : 0.85;
  const sy = far ? -1.0 : -0.7;
  const persp = 0.3;
  // Span direction projected on screen: the flap rotates the wing about the
  // body axis; a little perspective keeps level wings from vanishing.
  const dy = -Math.sin(th) + (far ? -persp : persp) * Math.cos(th);
  const pts: Pt[] = [];
  for (const [s, c] of WING_LE) pts.push({ x: sx + c - (far ? 0.25 * s : 0), y: sy + s * L * dy });
  for (const [s, c] of WING_TE) pts.push({ x: sx + c - (far ? 0.25 * s : 0), y: sy + s * L * dy });
  ctx.beginPath();
  smoothThrough(ctx, pts);
  ctx.closePath();
  const tipY = sy + L * dy;
  const g = ctx.createLinearGradient(sx, sy, sx - 2, tipY);
  if (far) {
    g.addColorStop(0, '#1a2448');
    g.addColorStop(1, '#0e1430');
  } else {
    // Raised near wing shows its pale underside; lowered, the glossy top.
    const under = Math.min(Math.max(Math.sin(th) * 1.25, 0), 1);
    g.addColorStop(0, mix('#22336a', '#a99aa6', under));
    g.addColorStop(0.55, mix('#1a2756', '#857a8e', under));
    g.addColorStop(1, mix('#0f1736', '#4b4560', under));
  }
  ctx.fillStyle = g;
  ctx.fill();
  if (!far) {
    // Warm rim on the leading edge (sunset light).
    ctx.beginPath();
    const le: Pt[] = WING_LE.map(([s, c]) => ({ x: sx + c, y: sy + s * L * dy }));
    smoothThrough(ctx, le);
    ctx.strokeStyle = 'rgba(255,186,128,0.38)';
    ctx.lineWidth = 0.16;
    ctx.stroke();
    // Primary feather hints.
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 0.07;
    for (let k = 0; k < 4; k++) {
      const s = 0.55 + k * 0.12;
      ctx.beginPath();
      ctx.moveTo(sx - 0.2 - k * 0.25, sy + s * L * dy * 0.92);
      ctx.lineTo(sx - 1.5 - k * 0.2, sy + (s + 0.08) * L * dy);
      ctx.stroke();
    }
  }
}

function drawSwallowBody(ctx: Ctx): void {
  // Tail with long outer streamers.
  ctx.beginPath();
  ctx.moveTo(-2.7, -0.5);
  ctx.quadraticCurveTo(-5.6, -0.72, -8.7, -1.05);
  ctx.lineTo(-8.5, -0.84);
  ctx.quadraticCurveTo(-6.3, -0.3, -5.0, 0.02);
  ctx.quadraticCurveTo(-6.2, 0.4, -8.3, 0.98);
  ctx.lineTo(-8.05, 1.12);
  ctx.quadraticCurveTo(-5.3, 0.82, -2.7, 0.45);
  ctx.closePath();
  const tg = ctx.createLinearGradient(-8, 0, -2.7, 0);
  tg.addColorStop(0, '#0b1028');
  tg.addColorStop(1, '#1a2552');
  ctx.fillStyle = tg;
  ctx.fill();

  // Body silhouette.
  const body = new Path2D();
  body.moveTo(5.35, -0.2);
  body.quadraticCurveTo(4.75, -0.78, 4.0, -1.02);
  body.quadraticCurveTo(3.0, -1.38, 1.6, -1.18);
  body.quadraticCurveTo(-0.6, -0.98, -2.95, -0.52);
  body.lineTo(-3.05, 0.42);
  body.quadraticCurveTo(-0.9, 1.3, 1.6, 1.15);
  body.quadraticCurveTo(3.4, 0.98, 4.45, 0.26);
  body.quadraticCurveTo(4.95, 0.02, 5.35, -0.12);
  body.closePath();
  const bg = ctx.createLinearGradient(0, -1.4, 0, 1.25);
  bg.addColorStop(0, '#16224e');
  bg.addColorStop(0.38, '#24366f');
  bg.addColorStop(0.5, '#3b3f62');
  bg.addColorStop(0.58, '#d8b896');
  bg.addColorStop(1, '#f6e2c4');
  ctx.fillStyle = bg;
  ctx.fill(body);

  ctx.save();
  ctx.clip(body);
  // Rufous throat and forehead, dark breast band, glossy sheen on the back.
  ctx.fillStyle = '#b4462a';
  ctx.beginPath();
  ctx.ellipse(4.25, 0.18, 1.05, 0.78, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#9c3a22';
  ctx.beginPath();
  ctx.ellipse(4.7, -0.55, 0.42, 0.3, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#1c2850';
  ctx.beginPath();
  ctx.ellipse(3.1, 0.72, 0.62, 0.45, 0.3, 0, TAU);
  ctx.fill();
  const sheen = ctx.createLinearGradient(-2, -1.2, 3, -0.6);
  sheen.addColorStop(0, 'rgba(110,150,255,0)');
  sheen.addColorStop(0.5, 'rgba(120,160,255,0.35)');
  sheen.addColorStop(1, 'rgba(110,150,255,0)');
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.ellipse(0.8, -0.98, 2.6, 0.26, -0.08, 0, TAU);
  ctx.fill();
  // Sun-warmed belly edge.
  ctx.strokeStyle = 'rgba(255,200,140,0.55)';
  ctx.lineWidth = 0.22;
  ctx.beginPath();
  ctx.moveTo(-2.4, 0.75);
  ctx.quadraticCurveTo(-0.6, 1.3, 1.8, 1.12);
  ctx.stroke();
  ctx.restore();

  // Beak, eye.
  ctx.fillStyle = '#121218';
  ctx.beginPath();
  ctx.moveTo(4.95, -0.36);
  ctx.lineTo(5.65, -0.16);
  ctx.lineTo(4.98, -0.02);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#05050a';
  ctx.beginPath();
  ctx.arc(4.05, -0.44, 0.25, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(4.13, -0.52, 0.075, 0, TAU);
  ctx.fill();
}

export function drawSwallow(ctx: Ctx, wingDeg: number): void {
  const th = wingDeg * DEG;
  drawWing(ctx, th, true);
  drawSwallowBody(ctx);
  drawWing(ctx, th, false);
}

export function buildBirdAtlas(k: number): Atlas {
  const cw = Math.ceil(BIRD_CELL.w * k);
  const ch = Math.ceil(BIRD_CELL.h * k);
  const atlas = new Atlas(k, cw * (BIRD_FRAMES + 1), ch);
  const ctx = atlas.ctx;
  for (let f = 0; f <= BIRD_FRAMES; f++) {
    ctx.save();
    ctx.translate(f * cw + BIRD_CELL.ox * k, BIRD_CELL.oy * k);
    ctx.scale(k, k);
    drawSwallow(ctx, birdWingAngle(f));
    ctx.restore();
    atlas.frames.push({ sx: f * cw, sy: 0, sw: cw, sh: ch, ox: BIRD_CELL.ox * k, oy: BIRD_CELL.oy * k });
  }
  return atlas;
}

// ---------------------------------------------------------------------------
// Fish
// ---------------------------------------------------------------------------

export const FISH_FRAMES = 8;
const FISH_CELL = { w: 14, h: 7.2, ox: 6.9, oy: 3.6 };

function fishBody(flick: number): Path2D {
  const b = new Path2D();
  b.moveTo(5.45, 0.12);
  b.bezierCurveTo(5.2, -0.6, 4.2, -1.25, 2.6, -1.5);
  b.bezierCurveTo(1.0, -1.72, -1.4, -1.3, -3.2, -0.62);
  b.quadraticCurveTo(-3.8, -0.44, -4.15, -0.4 + flick * 0.3);
  b.lineTo(-4.15, 0.4 + flick * 0.3);
  b.quadraticCurveTo(-3.8, 0.47, -3.1, 0.7);
  b.bezierCurveTo(-1.4, 1.25, 0.9, 1.66, 2.6, 1.3);
  b.bezierCurveTo(3.9, 1.05, 4.9, 0.72, 5.45, 0.12);
  b.closePath();
  return b;
}

function finFill(ctx: Ctx, path: Path2D, x0: number, y0: number, x1: number, y1: number): void {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, 'rgba(160,200,205,0.85)');
  g.addColorStop(1, 'rgba(215,238,240,0.35)');
  ctx.fillStyle = g;
  ctx.fill(path);
}

/** One swim frame. `phase` drives the tail sweep (foreshortened in side view). */
export function drawFish(ctx: Ctx, phase: number, flash: boolean): void {
  const tailW = 0.5 + 0.5 * Math.abs(Math.cos(phase));
  const flick = 0.22 * Math.sin(phase);
  const body = fishBody(flick);

  if (flash) {
    // Bright flank used additively when the school turns into the light.
    const g = ctx.createLinearGradient(0, -1.6, 0, 1.6);
    g.addColorStop(0, 'rgba(255,255,255,0.15)');
    g.addColorStop(0.45, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0.35)');
    ctx.fillStyle = g;
    ctx.fill(body);
    return;
  }

  // Caudal fin (its sweep towards/away from the viewer shows as a narrowing).
  ctx.save();
  ctx.translate(-4.05, flick * 0.35);
  ctx.scale(tailW, 1);
  const tail = new Path2D();
  tail.moveTo(0.1, -0.42);
  tail.quadraticCurveTo(-0.9, -0.85, -1.95, -1.78 + flick * 0.3);
  tail.quadraticCurveTo(-1.35, -0.6, -1.05, 0);
  tail.quadraticCurveTo(-1.35, 0.62, -1.88, 1.7 + flick * 0.3);
  tail.quadraticCurveTo(-0.9, 0.85, 0.1, 0.42);
  tail.closePath();
  finFill(ctx, tail, 0, 0, -2, 0);
  ctx.strokeStyle = 'rgba(40,80,90,0.25)';
  ctx.lineWidth = 0.05;
  for (let r = -3; r <= 3; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * 0.1);
    ctx.lineTo(-1.6 + Math.abs(r) * 0.08, r * 0.5);
    ctx.stroke();
  }
  ctx.restore();

  // Dorsal, pelvic and anal fins (behind the body).
  const dorsal = new Path2D();
  dorsal.moveTo(0.9, -1.6);
  dorsal.quadraticCurveTo(0.1, -2.55, -0.55, -2.4);
  dorsal.quadraticCurveTo(-0.6, -1.7, -1.2, -1.3);
  dorsal.closePath();
  finFill(ctx, dorsal, 0, -1.4, 0, -2.5);
  const pelvic = new Path2D();
  pelvic.moveTo(0.4, 1.45);
  pelvic.quadraticCurveTo(-0.3, 2.1, -0.85, 2.0);
  pelvic.quadraticCurveTo(-0.6, 1.6, -0.7, 1.3);
  pelvic.closePath();
  finFill(ctx, pelvic, 0, 1.4, 0, 2.1);
  const anal = new Path2D();
  anal.moveTo(-1.5, 1.05);
  anal.quadraticCurveTo(-2.25, 1.75, -2.75, 1.55);
  anal.quadraticCurveTo(-2.6, 1.05, -2.85, 0.75);
  anal.closePath();
  finFill(ctx, anal, 0, 1, 0, 1.8);

  // Body: dark back, silver flanks, white belly.
  const g = ctx.createLinearGradient(0, -1.7, 0, 1.6);
  g.addColorStop(0, '#16303a');
  g.addColorStop(0.3, '#2b5664');
  g.addColorStop(0.48, '#67939d');
  g.addColorStop(0.64, '#a6c6ca');
  g.addColorStop(1, '#d3e4e4');
  ctx.fillStyle = g;
  ctx.fill(body);

  ctx.save();
  ctx.clip(body);
  // Scales: rows of tiny arcs.
  ctx.strokeStyle = 'rgba(255,255,255,0.13)';
  ctx.lineWidth = 0.05;
  for (let row = 0; row < 6; row++) {
    const yy = -1.15 + row * 0.42;
    for (let col = 0; col < 16; col++) {
      const xx = -3.4 + col * 0.46 + (row % 2) * 0.23;
      ctx.beginPath();
      ctx.arc(xx, yy, 0.27, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }
  }
  // Iridescent lateral stripe.
  const stripe = ctx.createLinearGradient(3, 0, -3.8, 0);
  stripe.addColorStop(0, 'rgba(120,235,240,0.0)');
  stripe.addColorStop(0.2, 'rgba(120,235,240,0.55)');
  stripe.addColorStop(0.7, 'rgba(150,170,255,0.45)');
  stripe.addColorStop(1, 'rgba(150,170,255,0.1)');
  ctx.fillStyle = stripe;
  ctx.beginPath();
  ctx.moveTo(3.1, -0.28);
  ctx.quadraticCurveTo(0, -0.42, -3.9, -0.1);
  ctx.lineTo(-3.9, 0.08);
  ctx.quadraticCurveTo(0, -0.1, 3.1, 0.02);
  ctx.closePath();
  ctx.fill();
  // Specular highlight along the upper flank.
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  ctx.ellipse(1.0, -0.85, 2.4, 0.2, -0.05, 0, TAU);
  ctx.fill();
  // Gill cover.
  ctx.strokeStyle = 'rgba(20,50,60,0.35)';
  ctx.lineWidth = 0.09;
  ctx.beginPath();
  ctx.moveTo(3.35, -0.95);
  ctx.quadraticCurveTo(2.85, 0, 3.25, 0.95);
  ctx.stroke();
  ctx.restore();

  // Eye: golden iris, dark pupil, highlight.
  ctx.fillStyle = '#d6bf72';
  ctx.beginPath();
  ctx.arc(4.15, -0.22, 0.5, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#07090c';
  ctx.beginPath();
  ctx.arc(4.2, -0.22, 0.32, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.arc(4.32, -0.36, 0.11, 0, TAU);
  ctx.fill();

  // Pectoral fin (in front, translucent, paddling with the swim phase).
  ctx.save();
  ctx.translate(2.75, 0.55);
  ctx.rotate(0.35 + 0.25 * Math.sin(phase + 1.2));
  const pec = new Path2D();
  pec.moveTo(0, 0);
  pec.quadraticCurveTo(-0.9, 0.05, -1.55, 0.55);
  pec.quadraticCurveTo(-0.8, 0.6, 0, 0.18);
  pec.closePath();
  ctx.fillStyle = 'rgba(225,245,245,0.5)';
  ctx.fill(pec);
  ctx.restore();
}

export function buildFishAtlas(k: number): Atlas {
  const cw = Math.ceil(FISH_CELL.w * k);
  const ch = Math.ceil(FISH_CELL.h * k);
  const atlas = new Atlas(k, cw * FISH_FRAMES * 2, ch);
  const ctx = atlas.ctx;
  for (let f = 0; f < FISH_FRAMES * 2; f++) {
    const flash = f >= FISH_FRAMES;
    const phase = (TAU * (f % FISH_FRAMES)) / FISH_FRAMES;
    ctx.save();
    ctx.translate(f * cw + FISH_CELL.ox * k, FISH_CELL.oy * k);
    ctx.scale(k, k);
    drawFish(ctx, phase, flash);
    ctx.restore();
    atlas.frames.push({ sx: f * cw, sy: 0, sw: cw, sh: ch, ox: FISH_CELL.ox * k, oy: FISH_CELL.oy * k });
  }
  return atlas;
}
