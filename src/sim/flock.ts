import { Rng } from './rng.ts';
import type { Box, SpeciesParams } from './params.ts';
import { GoalPath, type GoalMode, type GoalSample } from './goal.ts';
import { SpatialGrid } from './grid.ts';
import { FACING_FLIP_SPEED, FACING_HOLD_TICKS, headingPitch, nextFacing, nextPitch } from './facing.ts';

export interface Threat {
  x: number;
  y: number;
}

export interface Vec {
  x: number;
  y: number;
}

export interface FlockSettings {
  /** Each agent gets its own top speed, personal space, lag and wobble. Off → identical agents form rows. */
  individuality: boolean;
  goalMode: GoalMode;
  /** Pitfall demo: replace the goal by walls (the flock bunches up along them). */
  edgeWalls: Box | null;
  /** Use the spatial grid for neighbour search (off → brute force O(n²)). */
  useGrid: boolean;
  /** Facing hysteresis (off → sprites flicker mid-turn). */
  facingHold: boolean;
}

/** Everything the debug view needs about one agent, captured during the tick. */
export class ForceProbe {
  index = -1;
  readonly sep: Vec = { x: 0, y: 0 };
  readonly ali: Vec = { x: 0, y: 0 };
  readonly coh: Vec = { x: 0, y: 0 };
  readonly goal: Vec = { x: 0, y: 0 };
  readonly flee: Vec = { x: 0, y: 0 };
  readonly wall: Vec = { x: 0, y: 0 };
  readonly total: Vec = { x: 0, y: 0 };
  readonly spot: Vec = { x: 0, y: 0 };
  neighbors: number[] = [];
  close: number[] = [];
  candidates = 0;
  scared = false;
}

const TAU = Math.PI * 2;
/** Random numbers stored per agent (traits are derived from them). */
const RAND = 8;

/** Scratch output of `steer()` (avoids allocating in the hot loop). */
const out: Vec = { x: 0, y: 0 };

/**
 * Reynolds steering: desired = dir · speed, steer = (desired − velocity) · gain,
 * clamped to the steering cap. Result in `out`.
 */
function steer(dirX: number, dirY: number, speed: number, vx: number, vy: number, maxA: number, gain: number): void {
  const len = Math.sqrt(dirX * dirX + dirY * dirY);
  if (len < 1e-12) {
    out.x = 0;
    out.y = 0;
    return;
  }
  let ux = ((dirX / len) * speed - vx) * gain;
  let uy = ((dirY / len) * speed - vy) * gain;
  const m = Math.sqrt(ux * ux + uy * uy);
  if (m > maxA) {
    ux *= maxA / m;
    uy *= maxA / m;
  }
  out.x = ux;
  out.y = uy;
}

function wallPush(dist: number, margin: number): number {
  // 0 when `margin` px inside the wall, 1× at the wall, growing to 3× beyond it.
  return dist < margin ? Math.min((margin - dist) / margin, 3) : 0;
}

/**
 * One flock (swallows or fish) stored as a structure of typed arrays.
 *
 * `step()` runs in two phases: first every agent's force is computed from the
 * *current* state, then everyone is moved. Updating positions inside the first
 * loop would let agent 0 react to an old world and agent n to a new one; the
 * update order would then bias the flock.
 */
export class Flock {
  readonly params: SpeciesParams;
  readonly settings: FlockSettings;
  readonly path: GoalPath;
  readonly grid = new SpatialGrid();
  readonly probe = new ForceProbe();
  /** Absolute containment applied after integration (a safety net, not a behaviour). */
  hardBox: Box | null = null;
  /** Optional hard floor y(x), e.g. the lake bed for fish. */
  floor: ((x: number) => number) | null = null;
  /** Agent whose forces are captured into `probe` (−1 = none). */
  focus = -1;
  n = 0;
  private cap = 0;

  // State
  x = new Float64Array(0);
  y = new Float64Array(0);
  vx = new Float64Array(0);
  vy = new Float64Array(0);
  /** Positions at the start of the tick (render interpolation). */
  px = new Float64Array(0);
  py = new Float64Array(0);
  ax = new Float64Array(0);
  ay = new Float64Array(0);
  /** 1 right after a scare, fading to 0 over `scare.memory` seconds. */
  fear = new Float64Array(0);
  facing = new Int8Array(0);
  hold = new Int32Array(0);
  /** Pitch look index: 0 = −15°, 1 = level, 2 = +15°. */
  pitch = new Int8Array(0);
  /** 1 while the agent is moved by a script (the skimming swallow). */
  scripted = new Uint8Array(0);
  /** Set once an agent has been scared (used by the tests). */
  scaredEver = new Uint8Array(0);

  // Per-agent traits
  topSpeed = new Float64Array(0);
  personal = new Float64Array(0);
  lag = new Float64Array(0);
  wobPx = new Float64Array(0);
  wobPy = new Float64Array(0);
  wobFx = new Float64Array(0);
  wobFy = new Float64Array(0);
  private rand = new Float64Array(0);
  private cand = new Int32Array(0);

  readonly stats = { checks: 0, neighbors: 0, ms: 0 };
  private readonly rng: Rng;
  private readonly g: GoalSample = { x: 0, y: 0, vx: 0, vy: 0 };

  constructor(params: SpeciesParams, settings: FlockSettings, seed: number, t0 = 0) {
    this.params = params;
    this.settings = settings;
    this.rng = new Rng(seed);
    this.path = new GoalPath(params.goal, settings.goalMode);
    this.setCount(params.count, t0);
  }

  /** Cosmetic per-agent random number in [0, 1) (k < 8), stable for the agent's life. */
  trait(i: number, k: number): number {
    return this.rand[i * RAND + k];
  }

  setCount(n: number, t: number): void {
    const count = Math.max(0, Math.floor(n));
    this.ensureCapacity(count);
    for (let i = this.n; i < count; i++) this.spawn(i, t);
    this.n = count;
    this.params.count = count;
    if (this.focus >= count) this.focus = count - 1;
  }

  /** Re-derive every agent's traits (after a slider or the individuality switch changes). */
  refreshTraits(): void {
    for (let i = 0; i < this.n; i++) this.applyTraits(i);
  }

  /** The agent's own copy of the goal: lagged, plus its wobble. */
  spotOf(i: number, t: number, o: GoalSample): GoalSample {
    this.path.at(t - this.lag[i], o);
    const w = this.params.goal.wobble;
    if (w > 0) {
      o.x += w * Math.sin(TAU * this.wobFx[i] * t + this.wobPx[i]);
      o.y += w * Math.sin(TAU * this.wobFy[i] * t + this.wobPy[i]);
    }
    return o;
  }

  step(dt: number, t: number, threats: readonly Threat[]): void {
    const t0 = performance.now();
    const P = this.params;
    const S = this.settings;
    const n = this.n;
    const { x, y, vx, vy, ax, ay, scripted } = this;
    const R = P.neighborRadius;
    const R2 = R * R;
    const maxA = P.maxAccel;
    const gain = P.steerGain;
    const cap2 = 2 * maxA;
    const grid = this.grid;
    const useGrid = S.useGrid;
    if (useGrid) grid.build(x, y, n, R, scripted);
    if (this.cand.length < n) this.cand = new Int32Array(Math.max(n, this.cap));
    const cand = this.cand;
    const useGoal = S.edgeWalls === null;
    const walls = S.edgeWalls ?? P.wall;
    const margin = P.wallMargin;
    const wallK = P.wallWeight * maxA;
    const sc = P.scare;
    const scR2 = sc.radius * sc.radius;
    const nT = threats.length;
    const gp = P.goal;
    const g = this.g;
    const probe = this.probe;
    const focus = this.focus;
    probe.index = -1;
    let checks = 0;
    let neighborSum = 0;
    let active = 0;

    // ---- Phase 1: forces from the current state ---------------------------
    for (let i = 0; i < n; i++) {
      if (scripted[i]) {
        ax[i] = 0;
        ay[i] = 0;
        continue;
      }
      active++;
      const xi = x[i];
      const yi = y[i];
      const vxi = vx[i];
      const vyi = vy[i];
      const top = this.topSpeed[i];
      const pr = this.personal[i];
      const pr2 = pr * pr;
      const isProbe = i === focus;
      if (isProbe) {
        probe.index = i;
        probe.neighbors.length = 0;
        probe.close.length = 0;
      }

      // Candidate neighbours: the 3×3 block of grid cells, or everyone.
      let m = 0;
      if (useGrid) {
        const cols = grid.cols;
        const rows = grid.rows;
        const gx = grid.cellX(xi);
        const gy = grid.cellY(yi);
        const x0 = gx > 0 ? gx - 1 : 0;
        const x1 = gx + 1 < cols ? gx + 1 : cols - 1;
        const y0 = gy > 0 ? gy - 1 : 0;
        const y1 = gy + 1 < rows ? gy + 1 : rows - 1;
        const start = grid.cellStart;
        const items = grid.items;
        for (let cy = y0; cy <= y1; cy++) {
          const row = cy * cols;
          for (let cx = x0; cx <= x1; cx++) {
            const c = row + cx;
            for (let k = start[c], e = start[c + 1]; k < e; k++) cand[m++] = items[k];
          }
        }
      } else {
        for (let j = 0; j < n; j++) if (!scripted[j]) cand[m++] = j;
      }

      // The three rules.
      let sepX = 0;
      let sepY = 0;
      let sepN = 0;
      let aliX = 0;
      let aliY = 0;
      let cohX = 0;
      let cohY = 0;
      let cnt = 0;
      for (let q = 0; q < m; q++) {
        const j = cand[q];
        if (j === i) continue;
        checks++;
        const dx = xi - x[j];
        const dy = yi - y[j];
        const d2 = dx * dx + dy * dy;
        if (d2 >= R2) continue;
        cnt++;
        aliX += vx[j];
        aliY += vy[j];
        cohX += x[j];
        cohY += y[j];
        if (isProbe) probe.neighbors.push(j);
        if (d2 < pr2 && d2 > 1e-9) {
          // Unit vector away from j, weighted by 1/distance → (dx, dy) / d².
          sepX += dx / d2;
          sepY += dy / d2;
          sepN++;
          if (isProbe) probe.close.push(j);
        }
      }
      neighborSum += cnt;

      let sX = 0;
      let sY = 0;
      let aX = 0;
      let aY = 0;
      let cX = 0;
      let cY = 0;
      if (sepN > 0) {
        steer(sepX, sepY, top, vxi, vyi, maxA, gain);
        sX = out.x * P.separation;
        sY = out.y * P.separation;
      }
      if (cnt > 0) {
        // Alignment is Reynolds' *velocity matching*: the desired velocity is
        // the neighbours' mean velocity (heading and speed), not "their heading
        // at full speed". Pushing everyone to top speed would fight the goal,
        // whose speed swings from fast in the middle to slow at the ends.
        let ux = (aliX / cnt - vxi) * gain;
        let uy = (aliY / cnt - vyi) * gain;
        let um = Math.sqrt(ux * ux + uy * uy);
        if (um > maxA) {
          ux *= maxA / um;
          uy *= maxA / um;
        }
        aX = ux * P.alignment;
        aY = uy * P.alignment;
        // Cohesion turns towards the neighbours' centre at the current speed.
        const sp = Math.max(Math.sqrt(vxi * vxi + vyi * vyi), P.minSpeed);
        steer(cohX / cnt - xi, cohY / cnt - yi, sp, vxi, vyi, maxA, gain);
        cX = out.x * P.cohesion;
        cY = out.y * P.cohesion;
        um = 0;
      }

      // Goal: take on the velocity of this agent's goal copy, and get pulled
      // back towards it (gently inside the slack, hard outside).
      let gX = 0;
      let gY = 0;
      if (useGoal) {
        this.spotOf(i, t, g);
        let dvx = g.vx;
        let dvy = g.vy;
        const ex = g.x - xi;
        const ey = g.y - yi;
        const dist = Math.sqrt(ex * ex + ey * ey);
        if (dist > 1e-9) {
          let pull = gp.pullInside * dist;
          if (dist > gp.slack) pull += gp.pullOutside * (dist - gp.slack);
          if (pull > top) pull = top;
          dvx += (ex / dist) * pull;
          dvy += (ey / dist) * pull;
        }
        const dm = Math.sqrt(dvx * dvx + dvy * dvy);
        if (dm > top) {
          dvx *= top / dm;
          dvy *= top / dm;
        }
        let ux = (dvx - vxi) * gain;
        let uy = (dvy - vyi) * gain;
        const um = Math.sqrt(ux * ux + uy * uy);
        if (um > maxA) {
          ux *= maxA / um;
          uy *= maxA / um;
        }
        gX = ux * gp.weight;
        gY = uy * gp.weight;
        if (isProbe) {
          probe.spot.x = g.x;
          probe.spot.y = g.y;
        }
      }

      // Threats: flee inside an oval, with a vertical bias.
      let tX = 0;
      let tY = 0;
      let scared = false;
      for (let k = 0; k < nT; k++) {
        const th = threats[k];
        const dx = xi - th.x;
        const dy = yi - th.y;
        const oy = sc.ovalY * dy;
        if (dx * dx + oy * oy >= scR2) continue;
        const len = Math.sqrt(dx * dx + dy * dy) || 1;
        steer(dx / len, dy / len + sc.down, top * sc.fleeSpeed, vxi, vyi, maxA, gain);
        tX += out.x * sc.weight;
        tY += out.y * sc.weight;
        scared = true;
      }
      if (scared) {
        this.fear[i] = 1;
        this.scaredEver[i] = 1;
      }

      // Sum, then cap at twice the steering cap.
      let fx = sX + aX + cX + gX + tX;
      let fy = sY + aY + cY + gY + tY;
      const fm = Math.sqrt(fx * fx + fy * fy);
      if (fm > cap2) {
        fx *= cap2 / fm;
        fy *= cap2 / fm;
      }

      // Soft walls, added after the cap so nothing can overrule them.
      const wX = wallK * (wallPush(xi - walls.minX, margin) - wallPush(walls.maxX - xi, margin));
      const wY = wallK * (wallPush(yi - walls.minY, margin) - wallPush(walls.maxY - yi, margin));
      ax[i] = fx + wX;
      ay[i] = fy + wY;

      if (isProbe) {
        probe.sep.x = sX;
        probe.sep.y = sY;
        probe.ali.x = aX;
        probe.ali.y = aY;
        probe.coh.x = cX;
        probe.coh.y = cY;
        probe.goal.x = gX;
        probe.goal.y = gY;
        probe.flee.x = tX;
        probe.flee.y = tY;
        probe.wall.x = wX;
        probe.wall.y = wY;
        probe.total.x = ax[i];
        probe.total.y = ay[i];
        probe.candidates = m - 1;
        probe.scared = scared;
      }
    }

    // ---- Phase 2: move everyone ------------------------------------------
    const minS = P.minSpeed;
    const hb = this.hardBox;
    const flipSpeed = S.facingHold ? FACING_FLIP_SPEED : 0;
    const holdTicks = S.facingHold ? FACING_HOLD_TICKS : 0;
    for (let i = 0; i < n; i++) {
      if (scripted[i]) continue;
      let nvx = vx[i] + ax[i] * dt;
      let nvy = vy[i] + ay[i] * dt;
      const fear = this.fear[i];
      const top = this.topSpeed[i] * (1 + (sc.topSpeed - 1) * fear);
      const sp = Math.sqrt(nvx * nvx + nvy * nvy);
      if (sp > top) {
        nvx *= top / sp;
        nvy *= top / sp;
      } else if (sp < minS) {
        // It can't brake below its minimum speed, so it turns instead: rotate
        // towards the steering direction at ω = |a| / v (a tight U-turn).
        // Simply rescaling to minSpeed would leave an agent whose steering
        // points backwards stuck flying the wrong way.
        const vx0 = vx[i];
        const vy0 = vy[i];
        const axi = ax[i];
        const ayi = ay[i];
        const am = Math.sqrt(axi * axi + ayi * ayi);
        const v0 = Math.sqrt(vx0 * vx0 + vy0 * vy0);
        if (am > 1e-9 && v0 > 1e-9) {
          const toward = Math.atan2(vx0 * ayi - vy0 * axi, vx0 * axi + vy0 * ayi);
          const maxTurn = (am / Math.max(v0, minS)) * dt;
          const turn = toward > maxTurn ? maxTurn : toward < -maxTurn ? -maxTurn : toward;
          const c = Math.cos(turn);
          const s = Math.sin(turn);
          nvx = ((vx0 * c - vy0 * s) / v0) * minS;
          nvy = ((vx0 * s + vy0 * c) / v0) * minS;
        } else if (sp > 1e-9) {
          nvx *= minS / sp;
          nvy *= minS / sp;
        } else {
          nvx = minS * this.facing[i];
          nvy = 0;
        }
      }
      let nx = x[i] + nvx * dt;
      let ny = y[i] + nvy * dt;
      if (hb) {
        if (nx < hb.minX) {
          nx = hb.minX;
          if (nvx < 0) nvx = 0;
        } else if (nx > hb.maxX) {
          nx = hb.maxX;
          if (nvx > 0) nvx = 0;
        }
        if (ny < hb.minY) {
          ny = hb.minY;
          if (nvy < 0) nvy = 0;
        } else if (ny > hb.maxY) {
          ny = hb.maxY;
          if (nvy > 0) nvy = 0;
        }
      }
      if (this.floor) {
        const fy = this.floor(nx);
        if (ny > fy) {
          ny = fy;
          if (nvy > 0) nvy = 0;
        }
      }
      x[i] = nx;
      y[i] = ny;
      vx[i] = nvx;
      vy[i] = nvy;
      if (fear > 0) this.fear[i] = Math.max(0, fear - dt / sc.memory);
      this.updateLook(i, flipSpeed, holdTicks);
    }

    this.stats.checks = checks;
    this.stats.neighbors = active > 0 ? neighborSum / active : 0;
    this.stats.ms = performance.now() - t0;
  }

  /** Facing and pitch look, both with hysteresis. */
  updateLook(i: number, flipSpeed = FACING_FLIP_SPEED, holdTicks = FACING_HOLD_TICKS): void {
    const held = this.hold[i] + 1;
    const f = nextFacing(this.facing[i], held, this.vx[i], flipSpeed, holdTicks);
    if (f !== this.facing[i]) {
      this.facing[i] = f;
      this.hold[i] = 0;
    } else {
      this.hold[i] = held < 1 << 20 ? held : 1 << 20;
    }
    this.pitch[i] = nextPitch(this.pitch[i], headingPitch(this.vx[i], this.vy[i]));
  }

  private applyTraits(i: number): void {
    const P = this.params;
    const on = this.settings.individuality;
    const b = i * RAND;
    const r = (k: number): number => (on ? this.rand[b + k] : 0.5);
    // "Give each agent its own parameters, or the flock forms rows."
    this.topSpeed[i] = P.maxSpeed * (0.8 + 0.4 * r(0));
    this.personal[i] = P.personalSpace * (0.7 + 0.6 * r(1));
    this.lag[i] = Math.min(Math.pow(r(2), 1.6), 0.8) * P.goal.lag;
    this.wobPx[i] = r(3) * TAU;
    this.wobPy[i] = r(4) * TAU;
    this.wobFx[i] = 0.25 + 0.5 * r(5);
    this.wobFy[i] = 0.3 + 0.5 * r(6);
  }

  private spawn(i: number, t: number): void {
    const r = this.rng;
    const P = this.params;
    const b = i * RAND;
    for (let k = 0; k < RAND; k++) this.rand[b + k] = r.next();
    this.applyTraits(i);
    const g = this.spotOf(i, t, this.g);
    const ang = r.next() * TAU;
    const rad = Math.sqrt(r.next()) * P.goal.slack;
    const w = this.settings.edgeWalls ?? P.wall;
    const m = P.wallMargin;
    const px = Math.min(Math.max(g.x + Math.cos(ang) * rad, w.minX + m), w.maxX - m);
    const py = Math.min(Math.max(g.y + Math.sin(ang) * rad, w.minY + m), w.maxY - m);
    let vx = g.vx + (r.next() - 0.5) * 0.2 * P.maxSpeed;
    let vy = g.vy + (r.next() - 0.5) * 0.2 * P.maxSpeed;
    const sp = Math.sqrt(vx * vx + vy * vy);
    if (sp < P.minSpeed) {
      const a = r.next() * TAU;
      vx = Math.cos(a) * P.minSpeed;
      vy = Math.sin(a) * P.minSpeed;
    }
    this.x[i] = px;
    this.y[i] = py;
    this.px[i] = px;
    this.py[i] = py;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.ax[i] = 0;
    this.ay[i] = 0;
    this.fear[i] = 0;
    this.facing[i] = vx >= 0 ? 1 : -1;
    this.hold[i] = FACING_HOLD_TICKS;
    this.pitch[i] = 1;
    this.scripted[i] = 0;
    this.scaredEver[i] = 0;
  }

  private ensureCapacity(n: number): void {
    if (n <= this.cap) return;
    const cap = Math.max(n, Math.ceil(this.cap * 1.5), 16);
    const f64 = (a: Float64Array, k = 1): Float64Array<ArrayBuffer> => {
      const b = new Float64Array(cap * k);
      b.set(a);
      return b;
    };
    this.x = f64(this.x);
    this.y = f64(this.y);
    this.vx = f64(this.vx);
    this.vy = f64(this.vy);
    this.px = f64(this.px);
    this.py = f64(this.py);
    this.ax = f64(this.ax);
    this.ay = f64(this.ay);
    this.fear = f64(this.fear);
    this.topSpeed = f64(this.topSpeed);
    this.personal = f64(this.personal);
    this.lag = f64(this.lag);
    this.wobPx = f64(this.wobPx);
    this.wobPy = f64(this.wobPy);
    this.wobFx = f64(this.wobFx);
    this.wobFy = f64(this.wobFy);
    this.rand = f64(this.rand, RAND);
    const i8 = (a: Int8Array): Int8Array<ArrayBuffer> => {
      const b = new Int8Array(cap);
      b.set(a);
      return b;
    };
    const u8 = (a: Uint8Array): Uint8Array<ArrayBuffer> => {
      const b = new Uint8Array(cap);
      b.set(a);
      return b;
    };
    this.facing = i8(this.facing);
    this.pitch = i8(this.pitch);
    this.scripted = u8(this.scripted);
    this.scaredEver = u8(this.scaredEver);
    const h = new Int32Array(cap);
    h.set(this.hold);
    this.hold = h;
    this.cand = new Int32Array(cap);
    this.cap = cap;
  }
}
