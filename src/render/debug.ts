import type { Flock } from '../sim/flock.ts';
import type { GoalSample } from '../sim/goal.ts';
import { WORLD } from '../sim/params.ts';
import { SKIM } from '../sim/skim.ts';
import type { LakeWorld } from '../sim/world.ts';
import type { Camera } from './camera.ts';

export const DEBUG_COLORS = {
  separation: '#ff6b6b',
  alignment: '#5fb4ff',
  cohesion: '#5be08a',
  goal: '#ffd166',
  flee: '#ff7ce0',
  wall: '#ff9f43',
  total: '#ffffff',
  neighbor: '#ffffff',
  grid: '#7fe7ff',
} as const;

export interface DebugFlags {
  probe: boolean;
  goalPath: boolean;
  spots: boolean;
  grid: boolean;
  vectors: boolean;
  walls: boolean;
  threats: boolean;
}

export type Labels = Record<'separation' | 'alignment' | 'cohesion' | 'goal' | 'flee' | 'wall' | 'neighbors' | 'personal' | 'slack' | 'path', string>;

const TAU = Math.PI * 2;
const tmp: GoalSample = { x: 0, y: 0, vx: 0, vy: 0 };

function interp(f: Flock, i: number, alpha: number): [number, number] {
  return [f.px[i] + (f.x[i] - f.px[i]) * alpha, f.py[i] + (f.y[i] - f.py[i]) * alpha];
}

function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, color: string, w: number): void {
  const len = Math.hypot(dx, dy);
  if (len < 0.4) return;
  const ux = dx / len;
  const uy = dy / len;
  const head = Math.min(2.4, len * 0.45);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + dx - ux * head * 0.6, y + dy - uy * head * 0.6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + dx, y + dy);
  ctx.lineTo(x + dx - ux * head - uy * head * 0.55, y + dy - uy * head + ux * head * 0.55);
  ctx.lineTo(x + dx - ux * head + uy * head * 0.55, y + dy - uy * head - ux * head * 0.55);
  ctx.closePath();
  ctx.fill();
}

/** Text in screen space (crisp at any zoom) at a scene position. */
function label(ctx: CanvasRenderingContext2D, cam: Camera, x: number, y: number, text: string, color: string, align: CanvasTextAlign = 'left'): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const px = Math.max(10, Math.round(11 * cam.dpr * Math.min(1.6, Math.max(1, cam.scale / (5 * cam.dpr)))));
  ctx.font = `600 ${px}px ui-sans-serif, system-ui, "Hiragino Sans", "Noto Sans JP", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(2, px * 0.28);
  ctx.strokeStyle = 'rgba(8,10,24,0.78)';
  ctx.strokeText(text, cam.toScreenX(x), cam.toScreenY(y));
  ctx.fillStyle = color;
  ctx.fillText(text, cam.toScreenX(x), cam.toScreenY(y));
  ctx.restore();
}

function dashedCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, w: number, dash: number): void {
  ctx.save();
  ctx.setLineDash([dash, dash * 0.8]);
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

export function drawGoalPath(ctx: CanvasRenderingContext2D, cam: Camera, flock: Flock, t: number, labels: Labels): void {
  const g = flock.params.goal;
  ctx.save();
  cam.worldTransform(ctx);
  // Dots every 1/8 s: they bunch at the slow ends and spread through the fast middle.
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  const n = Math.round(g.period * 8);
  for (let k = 0; k < n; k++) {
    flock.path.at((k * g.period) / n, tmp);
    ctx.beginPath();
    ctx.arc(tmp.x, tmp.y, 0.75, 0, TAU);
    ctx.fill();
  }
  flock.path.at(t, tmp);
  ctx.fillStyle = 'rgba(255,209,102,0.25)';
  ctx.beginPath();
  ctx.arc(tmp.x, tmp.y, 4.5, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.arc(tmp.x, tmp.y, 2, 0, TAU);
  ctx.fill();
  arrow(ctx, tmp.x, tmp.y, tmp.vx * 0.09, tmp.vy * 0.09, '#ffd166', 0.45);
  const hx = tmp.x;
  const hy = tmp.y;
  ctx.restore();
  label(ctx, cam, hx + 4, hy - 4, labels.goal, '#ffd166');
  flock.path.at(g.period * 0.375, tmp);
  label(ctx, cam, tmp.x, tmp.y - 6, labels.path, 'rgba(255,255,255,0.85)', 'center');
}

/** Each agent's own lagged copy of the goal, joined to the agent. */
export function drawSpots(ctx: CanvasRenderingContext2D, cam: Camera, flock: Flock, t: number, alpha: number): void {
  ctx.save();
  cam.worldTransform(ctx);
  ctx.lineWidth = 0.22;
  for (let i = 0; i < flock.n; i++) {
    if (flock.scripted[i]) continue;
    flock.spotOf(i, t, tmp);
    const [x, y] = interp(flock, i, alpha);
    ctx.strokeStyle = 'rgba(255,209,102,0.28)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(tmp.x, tmp.y);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,209,102,0.75)';
    ctx.beginPath();
    ctx.moveTo(tmp.x, tmp.y - 1);
    ctx.lineTo(tmp.x + 1, tmp.y);
    ctx.lineTo(tmp.x, tmp.y + 1);
    ctx.lineTo(tmp.x - 1, tmp.y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export function drawProbe(ctx: CanvasRenderingContext2D, cam: Camera, flock: Flock, alpha: number, labels: Labels): void {
  const pr = flock.probe;
  const i = pr.index;
  if (i < 0 || i >= flock.n) return;
  const P = flock.params;
  const [x, y] = interp(flock, i, alpha);
  ctx.save();
  cam.worldTransform(ctx);
  // Highlight halo.
  const halo = ctx.createRadialGradient(x, y, 0, x, y, 9);
  halo.addColorStop(0, 'rgba(255,255,255,0.28)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, 9, 0, TAU);
  ctx.fill();
  dashedCircle(ctx, x, y, P.neighborRadius, 'rgba(255,255,255,0.8)', 0.3, 1.6);
  dashedCircle(ctx, x, y, flock.personal[i], 'rgba(255,107,107,0.95)', 0.32, 1.1);
  // Goal copy and slack.
  if (flock.settings.edgeWalls === null) {
    ctx.strokeStyle = 'rgba(255,209,102,0.55)';
    ctx.lineWidth = 0.22;
    ctx.setLineDash([0.8, 0.8]);
    ctx.beginPath();
    ctx.arc(pr.spot.x, pr.spot.y, P.goal.slack, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(pr.spot.x, pr.spot.y);
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(pr.spot.x, pr.spot.y - 1.6);
    ctx.lineTo(pr.spot.x + 1.6, pr.spot.y);
    ctx.lineTo(pr.spot.x, pr.spot.y + 1.6);
    ctx.lineTo(pr.spot.x - 1.6, pr.spot.y);
    ctx.closePath();
    ctx.fill();
  }
  // Neighbours: a small ring and dot on each, red when inside personal space.
  for (const j of pr.neighbors) {
    const [nx, ny] = interp(flock, j, alpha);
    const color = pr.close.includes(j) ? DEBUG_COLORS.separation : DEBUG_COLORS.neighbor;
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.28;
    ctx.beginPath();
    ctx.arc(nx, ny, 2.6, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(nx, ny, 0.55, 0, TAU);
    ctx.fill();
  }
  // Forces. The largest one is drawn ~20 px long so the proportions stay
  // readable whether the bird is cruising (small forces) or turning hard.
  const vecs: [keyof Labels, { x: number; y: number }, string][] = [
    ['separation', pr.sep, DEBUG_COLORS.separation],
    ['alignment', pr.ali, DEBUG_COLORS.alignment],
    ['cohesion', pr.coh, DEBUG_COLORS.cohesion],
    ['goal', pr.goal, DEBUG_COLORS.goal],
    ['flee', pr.flee, DEBUG_COLORS.flee],
    ['wall', pr.wall, DEBUG_COLORS.wall],
  ];
  let biggest = 0;
  for (const [, v] of vecs) biggest = Math.max(biggest, Math.hypot(v.x, v.y));
  const k = biggest > 0 ? Math.min(20 / biggest, 60 / P.maxAccel) : 0;
  const tips: [number, number, string, string][] = [];
  for (const [name, v, color] of vecs) {
    const dx = v.x * k;
    const dy = v.y * k;
    const len = Math.hypot(dx, dy);
    if (len < 0.8) continue;
    arrow(ctx, x, y, dx, dy, color, 0.6);
    tips.push([x + dx + (dx / len) * 2.2, y + dy + (dy / len) * 2.2, labels[name], color]);
  }
  ctx.restore();
  for (const [tx, ty, text, color] of tips) label(ctx, cam, tx, ty, text, color, tx >= x ? 'left' : 'right');
  const R = P.neighborRadius;
  label(ctx, cam, x + R * 0.71 + 1, y - R * 0.71 - 1, labels.neighbors, 'rgba(255,255,255,0.92)');
  const pr2 = flock.personal[i];
  label(ctx, cam, x - pr2 * 0.71 - 1, y + pr2 * 0.71 + 1.5, labels.personal, DEBUG_COLORS.separation, 'right');
}

export function drawGrid(ctx: CanvasRenderingContext2D, cam: Camera, flock: Flock, alpha: number): void {
  const g = flock.grid;
  if (!flock.settings.useGrid || g.cols === 0) return;
  ctx.save();
  cam.worldTransform(ctx);
  const cs = g.cellSize;
  let maxCount = 1;
  for (let c = 0; c < g.cols * g.rows; c++) maxCount = Math.max(maxCount, g.cellCount[c]);
  const counts: [number, number, number][] = [];
  for (let cy = 0; cy < g.rows; cy++) {
    for (let cx = 0; cx < g.cols; cx++) {
      const n = g.cellCount[cy * g.cols + cx];
      if (n === 0) continue;
      ctx.fillStyle = `rgba(127,231,255,${(0.08 + 0.4 * (n / maxCount)).toFixed(3)})`;
      ctx.fillRect(g.minX + cx * cs, g.minY + cy * cs, cs, cs);
      counts.push([g.minX + cx * cs + cs * 0.12, g.minY + cy * cs + cs * 0.16, n]);
    }
  }
  ctx.strokeStyle = 'rgba(127,231,255,0.6)';
  ctx.lineWidth = 0.26;
  ctx.beginPath();
  for (let cx = 0; cx <= g.cols; cx++) {
    ctx.moveTo(g.minX + cx * cs, g.minY);
    ctx.lineTo(g.minX + cx * cs, g.minY + g.rows * cs);
  }
  for (let cy = 0; cy <= g.rows; cy++) {
    ctx.moveTo(g.minX, g.minY + cy * cs);
    ctx.lineTo(g.minX + g.cols * cs, g.minY + cy * cs);
  }
  ctx.stroke();
  // The 3×3 block the focus agent searched.
  const i = flock.probe.index;
  if (i >= 0 && i < flock.n) {
    const [x, y] = interp(flock, i, alpha);
    const gx = g.cellX(flock.x[i]);
    const gy = g.cellY(flock.y[i]);
    ctx.fillStyle = 'rgba(127,231,255,0.1)';
    ctx.fillRect(g.minX + (gx - 1) * cs, g.minY + (gy - 1) * cs, cs * 3, cs * 3);
    ctx.strokeStyle = 'rgba(190,245,255,1)';
    ctx.lineWidth = 0.7;
    ctx.strokeRect(g.minX + (gx - 1) * cs, g.minY + (gy - 1) * cs, cs * 3, cs * 3);
    ctx.fillStyle = 'rgba(190,245,255,1)';
    ctx.beginPath();
    ctx.arc(x, y, 1.1, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  // Agents per cell.
  if (cs * cam.scale > 26 * cam.dpr) {
    for (const [cx, cy, n] of counts) label(ctx, cam, cx, cy, String(n), 'rgba(200,248,255,0.95)');
  }
}

export function drawVectors(ctx: CanvasRenderingContext2D, cam: Camera, flock: Flock, alpha: number, color: string): void {
  ctx.save();
  cam.worldTransform(ctx);
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.22;
  ctx.beginPath();
  for (let i = 0; i < flock.n; i++) {
    const [x, y] = interp(flock, i, alpha);
    ctx.moveTo(x, y);
    ctx.lineTo(x + flock.vx[i] * 0.08, y + flock.vy[i] * 0.08);
  }
  ctx.stroke();
  ctx.restore();
}

/** Soft-wall zones: the push starts `margin` inside the wall. */
export function drawWalls(ctx: CanvasRenderingContext2D, cam: Camera, world: LakeWorld): void {
  ctx.save();
  cam.worldTransform(ctx);
  const zone = (x0: number, y0: number, x1: number, y1: number, gx0: number, gy0: number, gx1: number, gy1: number): void => {
    const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
    g.addColorStop(0, 'rgba(255,159,67,0)');
    g.addColorStop(1, 'rgba(255,159,67,0.45)');
    ctx.fillStyle = g;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  };
  const bp = world.birdParams;
  const bw = world.birds.settings.edgeWalls ?? bp.wall;
  const m = bp.wallMargin;
  ctx.setLineDash([1.6, 1.2]);
  ctx.strokeStyle = 'rgba(255,159,67,0.95)';
  ctx.lineWidth = 0.35;
  if (Number.isFinite(bw.maxY)) {
    const x0 = Number.isFinite(bw.minX) ? bw.minX : cam.left;
    const x1 = Number.isFinite(bw.maxX) ? bw.maxX : cam.right;
    zone(x0, bw.maxY - m, x1, bw.maxY, 0, bw.maxY - m, 0, bw.maxY);
    ctx.beginPath();
    ctx.moveTo(x0, bw.maxY);
    ctx.lineTo(x1, bw.maxY);
    ctx.stroke();
  }
  if (Number.isFinite(bw.minX)) {
    zone(bw.minX, bw.minY, bw.minX + m, bw.maxY, bw.minX + m, 0, bw.minX, 0);
    zone(bw.maxX - m, bw.minY, bw.maxX, bw.maxY, bw.maxX - m, 0, bw.maxX, 0);
    zone(bw.minX, bw.minY, bw.maxX, bw.minY + m, 0, bw.minY + m, 0, bw.minY);
    ctx.strokeRect(bw.minX, bw.minY, bw.maxX - bw.minX, bw.maxY - bw.minY);
  }
  const fw = world.fishParams.wall;
  const fm = world.fishParams.wallMargin;
  zone(fw.minX, fw.minY, fw.minX + fm, fw.maxY, fw.minX + fm, 0, fw.minX, 0);
  zone(fw.maxX - fm, fw.minY, fw.maxX, fw.maxY, fw.maxX - fm, 0, fw.maxX, 0);
  zone(fw.minX, fw.minY, fw.maxX, fw.minY + fm, 0, fw.minY + fm, 0, fw.minY);
  zone(fw.minX, fw.maxY - fm, fw.maxX, fw.maxY, 0, fw.maxY - fm, 0, fw.maxY);
  ctx.strokeRect(fw.minX, fw.minY, fw.maxX - fw.minX, fw.maxY - fw.minY);
  ctx.restore();
}

/** The scare ovals: dx² + (ovalY·dy)² < r². */
export function drawThreats(ctx: CanvasRenderingContext2D, cam: Camera, world: LakeWorld): void {
  const sc = world.fishParams.scare;
  const pts: [number, number][] = [];
  const p = world.pointer;
  if (p.down && p.y > WORLD.surfaceY) pts.push([p.x, p.y]);
  const sk = world.skimmer;
  if (sk.active && sk.y > WORLD.surfaceY - SKIM.threatAbove) pts.push([sk.x, sk.y]);
  for (const th of world.extraFishThreats) if (Math.abs(th.x) < 2000) pts.push([th.x, th.y]);
  ctx.save();
  cam.worldTransform(ctx);
  for (const [x, y] of pts) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, sc.radius / sc.ovalY);
    g.addColorStop(0, 'rgba(255,124,224,0.2)');
    g.addColorStop(1, 'rgba(255,124,224,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, sc.radius, sc.radius / sc.ovalY, 0, 0, TAU);
    ctx.fill();
    ctx.setLineDash([1.4, 1.1]);
    ctx.strokeStyle = 'rgba(255,124,224,0.9)';
    ctx.lineWidth = 0.35;
    ctx.stroke();
    // The threat itself: a small crosshair.
    ctx.setLineDash([]);
    ctx.lineWidth = 0.45;
    ctx.beginPath();
    ctx.arc(x, y, 2.2, 0, TAU);
    ctx.moveTo(x - 4, y);
    ctx.lineTo(x - 1.2, y);
    ctx.moveTo(x + 1.2, y);
    ctx.lineTo(x + 4, y);
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x, y - 1.2);
    ctx.moveTo(x, y + 1.2);
    ctx.lineTo(x, y + 4);
    ctx.stroke();
  }
  if (p.down && p.y <= WORLD.surfaceY && world.opts.skyScare) {
    const bs = world.birdParams.scare;
    ctx.setLineDash([1.4, 1.1]);
    ctx.strokeStyle = 'rgba(255,124,224,0.7)';
    ctx.lineWidth = 0.3;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, bs.radius, bs.radius / bs.ovalY, 0, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}
