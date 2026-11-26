import { Flock, type FlockSettings, type Threat } from './flock.ts';
import type { GoalMode } from './goal.ts';
import { lakeBedY } from './lake.ts';
import { FISH, SWALLOWS, WORLD, cloneSpecies, type SpeciesParams } from './params.ts';
import { Rng } from './rng.ts';
import { Skimmer } from './skim.ts';

export interface LakeOptions {
  seed: number;
  birds: number;
  fish: number;
  /** Per-agent traits (off = pitfall: identical agents form rows). */
  individuality: boolean;
  /** 'swing' (pendulum) or 'lap' (pitfall: constant-speed goal). */
  goalMode: GoalMode;
  /** Pitfall: walls at the screen edges instead of a goal. */
  edgeWalls: boolean;
  useGrid: boolean;
  /** Facing hysteresis (off = pitfall: flicker). */
  facingHold: boolean;
  /** A swallow skims the lake every 9–16 s on its own. */
  autoSkim: boolean;
  /** Extension: holding the pointer in the sky startles the swallows. */
  skyScare: boolean;
  /** Seconds simulated before the first frame (the article warms up for 18 s). */
  warmUp: number;
}

export const DEFAULT_OPTIONS: LakeOptions = {
  seed: 7,
  birds: SWALLOWS.count,
  fish: FISH.count,
  individuality: true,
  goalMode: 'swing',
  edgeWalls: false,
  useGrid: true,
  facingHold: true,
  autoSkim: true,
  skyScare: true,
  warmUp: 18,
};

export type WorldEvent = { type: 'touch'; x: number; y: number } | { type: 'skim'; index: number };

/** The lake scene: swallows above, a school of fish below, and the skimming swallow between them. */
export class LakeWorld {
  static readonly DT = 1 / 60;
  readonly opts: LakeOptions;
  readonly birdParams: SpeciesParams;
  readonly fishParams: SpeciesParams;
  readonly birds: Flock;
  readonly fish: Flock;
  readonly skimmer = new Skimmer();
  /** Pointer in scene coordinates; while `down` it is a threat (water → fish, sky → swallows). */
  readonly pointer = { x: 0, y: 0, down: false };
  /** Extra threats moved by scripts (tests, captures). */
  readonly extraFishThreats: Threat[] = [];
  readonly events: WorldEvent[] = [];
  t = 0;
  tick = 0;
  private warming = false;
  private nextSkimAt: number;
  private lastTouch = -1;
  private readonly rng: Rng;
  private readonly fishThreats: Threat[] = [];
  private readonly birdThreats: Threat[] = [];
  private readonly pointerThreat: Threat = { x: 0, y: 0 };

  constructor(options: Partial<LakeOptions> = {}) {
    this.opts = { ...DEFAULT_OPTIONS, ...options };
    const o = this.opts;
    this.rng = new Rng(o.seed * 7919 + 13);
    this.birdParams = cloneSpecies(SWALLOWS);
    this.birdParams.count = o.birds;
    this.fishParams = cloneSpecies(FISH);
    this.fishParams.count = o.fish;
    this.birds = new Flock(this.birdParams, this.settingsFor('bird'), o.seed * 2 + 1);
    this.fish = new Flock(this.fishParams, this.settingsFor('fish'), o.seed * 2 + 2);
    this.birds.hardBox = WORLD.birdHardBox;
    this.fish.hardBox = WORLD.fishHardBox;
    this.fish.floor = (x: number): number => lakeBedY(x) - 3.2;
    this.nextSkimAt = o.warmUp + 4 + this.rng.next() * 4;
    if (o.warmUp > 0) {
      this.warming = true;
      this.advance(o.warmUp);
      this.warming = false;
      this.events.length = 0;
    }
  }

  setOption<K extends keyof LakeOptions>(key: K, value: LakeOptions[K]): void {
    this.opts[key] = value;
    if (key === 'birds') {
      if (this.skimmer.index >= (value as number)) this.skimmer.cancel(this.birds);
      this.birds.setCount(value as number, this.t);
    } else if (key === 'fish') {
      this.fish.setCount(value as number, this.t);
    } else {
      this.syncSettings();
    }
  }

  /** Push option changes into both flocks. */
  syncSettings(): void {
    for (const [flock, kind] of [
      [this.birds, 'bird'],
      [this.fish, 'fish'],
    ] as const) {
      const s = this.settingsFor(kind);
      const traitsChanged = flock.settings.individuality !== s.individuality;
      Object.assign(flock.settings, s);
      flock.path.mode = s.goalMode;
      if (traitsChanged) flock.refreshTraits();
    }
  }

  /** Send one swallow down to skim the lake. Returns false if no bird is in a good spot yet. */
  triggerSkim(): boolean {
    const ok = this.skimmer.start(this.birds, this.t);
    if (ok && !this.warming) this.pushEvent({ type: 'skim', index: this.skimmer.index });
    return ok;
  }

  /** One fixed 1/60 s tick. */
  step(): void {
    const dt = LakeWorld.DT;
    const tNext = this.t + dt;
    const { birds, fish } = this;
    birds.px.set(birds.x.subarray(0, birds.n));
    birds.py.set(birds.y.subarray(0, birds.n));
    fish.px.set(fish.x.subarray(0, fish.n));
    fish.py.set(fish.y.subarray(0, fish.n));

    this.skimmer.update(birds, tNext);

    const ft = this.fishThreats;
    const bt = this.birdThreats;
    ft.length = 0;
    bt.length = 0;
    const p = this.pointer;
    if (p.down) {
      this.pointerThreat.x = p.x;
      this.pointerThreat.y = p.y;
      if (p.y > WORLD.surfaceY) ft.push(this.pointerThreat);
      else if (this.opts.skyScare) bt.push(this.pointerThreat);
    }
    const st = this.skimmer.threat();
    if (st) ft.push(st);
    for (const th of this.extraFishThreats) ft.push(th);

    birds.step(dt, this.t, bt);
    fish.step(dt, this.t, ft);

    if (!this.warming && this.skimmer.touching && tNext - this.lastTouch > 0.08) {
      this.lastTouch = tNext;
      this.pushEvent({ type: 'touch', x: this.skimmer.x, y: WORLD.surfaceY });
    }
    if (this.opts.autoSkim && !this.warming && tNext >= this.nextSkimAt && !this.skimmer.active) {
      this.nextSkimAt = this.triggerSkim() ? tNext + 9 + this.rng.next() * 7 : tNext + 0.4;
    }
    this.t = tNext;
    this.tick++;
  }

  advance(seconds: number): void {
    const steps = Math.round(seconds / LakeWorld.DT);
    for (let i = 0; i < steps; i++) this.step();
  }

  private pushEvent(e: WorldEvent): void {
    if (this.events.length < 256) this.events.push(e);
  }

  private settingsFor(kind: 'bird' | 'fish'): FlockSettings {
    const o = this.opts;
    return {
      individuality: o.individuality,
      goalMode: o.goalMode,
      edgeWalls: o.edgeWalls ? (kind === 'bird' ? WORLD.edgeBox : FISH.wall) : null,
      useGrid: o.useGrid,
      facingHold: o.facingHold,
    };
  }
}
