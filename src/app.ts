import { FISH, SWALLOWS, type SpeciesParams } from './sim/params.ts';
import { LakeWorld, type LakeOptions } from './sim/world.ts';
import { Renderer, type ViewState } from './render/renderer.ts';
import type { Labels } from './render/debug.ts';
import { STRINGS, detectLang, type Lang, type Strings } from './ui/i18n.ts';
import { Panel, type Control, type Section } from './ui/panel.ts';

type PitfallKey = 'identical' | 'lap' | 'edgeWalls' | 'cohesion' | 'minSpeed' | 'facing';
const PITFALLS: { key: PitfallKey; label: keyof Strings; note: keyof Strings }[] = [
  { key: 'identical', label: 'pfIdentical', note: 'pfNoteIdentical' },
  { key: 'lap', label: 'pfLap', note: 'pfNoteLap' },
  { key: 'edgeWalls', label: 'pfEdgeWalls', note: 'pfNoteEdgeWalls' },
  { key: 'cohesion', label: 'pfCohesion', note: 'pfNoteCohesion' },
  { key: 'minSpeed', label: 'pfMinSpeed', note: 'pfNoteMinSpeed' },
  { key: 'facing', label: 'pfFacing', note: 'pfNoteFacing' },
];

const RULE_KEYS = ['separation', 'alignment', 'cohesion', 'neighborRadius', 'personalSpace', 'maxSpeed', 'minSpeed', 'maxAccel'] as const;

interface View extends Omit<ViewState, 'labels' | 'snapCamera' | 'layers'> {
  timeScale: number;
  paused: boolean;
}

function qBool(q: URLSearchParams, k: string, d: boolean): boolean {
  const v = q.get(k);
  return v === null ? d : v === '1' || v === 'true';
}

function qNum(q: URLSearchParams, k: string, d: number): number {
  const v = q.get(k);
  const n = v === null ? NaN : Number(v);
  return Number.isFinite(n) ? n : d;
}

export class App {
  world!: LakeWorld;
  readonly renderer: Renderer;
  readonly canvas: HTMLCanvasElement;
  lang: Lang;
  view: View;
  layers = 0;
  rulesTab: 'bird' | 'fish' = 'bird';
  readonly pitfalls: Record<PitfallKey, boolean> = { identical: false, lap: false, edgeWalls: false, cohesion: false, minSpeed: false, facing: false };
  private saved = { birdCoh: SWALLOWS.cohesion, fishCoh: FISH.cohesion, birdMin: SWALLOWS.minSpeed, fishMin: FISH.minSpeed };
  private panel!: Panel;
  private acc = 0;
  private last = 0;
  private fps = 60;
  private simMs = 0;
  private statsTimer = 0;
  private cardTimer = 0;
  private toastTimer = 0;
  private toastKey: keyof Strings | null = null;
  private readonly capture: boolean;
  private downAt = { x: 0, y: 0, t: 0 };
  private options: LakeOptions;

  constructor(root: HTMLElement) {
    const q = new URLSearchParams(location.search);
    this.capture = qBool(q, 'capture', false);
    this.lang = detectLang(q.get('lang'));
    this.canvas = root.querySelector<HTMLCanvasElement>('#scene')!;
    this.renderer = new Renderer(this.canvas);
    this.view = {
      debug: qBool(q, 'debug', false),
      goalPath: qBool(q, 'goalPath', false),
      spots: qBool(q, 'spots', false),
      grid: qBool(q, 'grid', false),
      vectors: qBool(q, 'vectors', false),
      walls: qBool(q, 'walls', false),
      follow: qBool(q, 'follow', false),
      focusKind: q.get('kind') === 'fish' ? 'fish' : 'bird',
      focus: qNum(q, 'focus', 0),
      timeScale: qNum(q, 'ts', 1),
      paused: false,
      camera: null,
    };
    const camParam = q.get('cam');
    if (camParam) {
      const [zoom, x, y] = camParam.split(',').map(Number);
      if ([zoom, x, y].every(Number.isFinite)) this.view.camera = { zoom, x, y };
    }
    this.layers = qNum(q, 'layers', 0);
    this.options = {
      seed: qNum(q, 'seed', Math.floor(Math.random() * 1e6)),
      birds: qNum(q, 'birds', SWALLOWS.count),
      fish: qNum(q, 'fish', FISH.count),
      individuality: true,
      goalMode: 'swing',
      edgeWalls: false,
      useGrid: qBool(q, 'grid_search', true),
      facingHold: true,
      autoSkim: qBool(q, 'autoSkim', !this.capture),
      skyScare: true,
      warmUp: qNum(q, 'warmup', 18),
    };
    this.world = new LakeWorld(this.options);
    const extra = qNum(q, 't', 0);
    if (extra > 0) this.world.advance(extra);
    for (const p of (q.get('pitfall') ?? '').split(',')) {
      if (p in this.pitfalls) this.setPitfall(p as PitfallKey, true, false);
    }

    root.classList.toggle('no-ui', !qBool(q, 'ui', true));
    root.classList.toggle('capture', this.capture);
    this.buildChrome(root, qBool(q, 'panel', false));
    this.bindInput();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(this.canvas);
    this.exposeApi();
    if (!this.capture) {
      this.last = performance.now();
      requestAnimationFrame(this.frame);
    } else {
      this.renderNow(0);
    }
  }

  get S(): Strings {
    return STRINGS[this.lang];
  }

  private labels(): Labels {
    const S = this.S;
    return {
      separation: S.lSeparation,
      alignment: S.lAlignment,
      cohesion: S.lCohesion,
      goal: S.lGoal,
      flee: S.lFlee,
      wall: S.lWall,
      neighbors: this.view.focusKind === 'bird' ? S.lNeighbors : S.lNeighborsFish,
      personal: S.lPersonal,
      slack: S.lSlack,
      path: S.lPath,
    };
  }

  // ---------------------------------------------------------------------------
  // Loop

  private frame = (now: number): void => {
    // The first rAF timestamp can precede the performance.now() taken at
    // start-up, so clamp to [0, 0.1] s (a negative dt would run animations backwards).
    const dtReal = Math.min(Math.max((now - this.last) / 1000, 0), 0.1);
    this.last = now;
    this.fps += (1 / Math.max(dtReal, 1e-3) - this.fps) * 0.05;
    let steps = 0;
    if (!this.view.paused) {
      this.acc += dtReal * this.view.timeScale;
      while (this.acc >= LakeWorld.DT && steps < 6) {
        this.tick();
        this.acc -= LakeWorld.DT;
        steps++;
      }
      if (steps === 6) this.acc = 0;
    }
    this.renderNow(this.view.paused ? 0 : dtReal * this.view.timeScale);
    this.statsTimer -= dtReal;
    if (this.statsTimer <= 0) {
      this.statsTimer = 0.4;
      this.updateStats();
    }
    this.cardTimer -= dtReal;
    if (this.cardTimer <= 0) {
      this.cardTimer = 0.1;
      this.updateCard();
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dtReal;
      if (this.toastTimer <= 0) document.getElementById('toast')?.classList.remove('show');
    }
    requestAnimationFrame(this.frame);
  };

  private tick(): void {
    const w = this.world;
    const probe = this.view.debug || this.view.grid;
    w.birds.focus = probe && this.view.focusKind === 'bird' ? this.view.focus : -1;
    w.fish.focus = probe && this.view.focusKind === 'fish' ? this.view.focus : -1;
    w.step();
    this.simMs += (w.birds.stats.ms + w.fish.stats.ms - this.simMs) * 0.1;
  }

  renderNow(dt: number, snap = false): void {
    const flock = this.view.focusKind === 'bird' ? this.world.birds : this.world.fish;
    if (this.view.focus >= flock.n) this.view.focus = Math.max(0, flock.n - 1);
    this.renderer.render(this.world, this.view.paused || this.capture ? 1 : this.acc / LakeWorld.DT, dt, {
      ...this.view,
      layers: this.layers,
      snapCamera: snap || this.capture,
      labels: this.labels(),
    });
    if (this.capture) this.updateCard();
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    const budget = 3.8e6;
    if (cssW * cssH * dpr * dpr > budget) dpr = Math.sqrt(budget / (cssW * cssH));
    const pxW = Math.round(cssW * dpr);
    const pxH = Math.round(cssH * dpr);
    if (pxW === this.canvas.width && pxH === this.canvas.height && this.renderer.cam.pxW === pxW) return;
    this.renderer.resize(pxW, pxH, dpr);
    if (this.capture) this.renderNow(0, true);
  }

  // ---------------------------------------------------------------------------
  // Actions

  reset(seed = Math.floor(Math.random() * 1e6)): void {
    const keep = (p: SpeciesParams): Partial<SpeciesParams> => {
      const o: Partial<SpeciesParams> = {};
      for (const k of RULE_KEYS) (o as Record<string, number>)[k] = p[k];
      return o;
    };
    const b = keep(this.world.birdParams);
    const f = keep(this.world.fishParams);
    const bg = { ...this.world.birdParams.goal };
    const fg = { ...this.world.fishParams.goal };
    this.options = { ...this.world.opts, seed, birds: this.world.birds.n, fish: this.world.fish.n };
    this.world = new LakeWorld({ ...this.options, warmUp: 0 });
    Object.assign(this.world.birdParams, b);
    Object.assign(this.world.fishParams, f);
    Object.assign(this.world.birdParams.goal, bg);
    Object.assign(this.world.fishParams.goal, fg);
    this.world.birds.refreshTraits();
    this.world.fish.refreshTraits();
    this.world.advance(this.options.warmUp);
    this.world.events.length = 0;
    this.renderer.birdVis.ensure(this.world.birds);
    this.panel.refresh();
  }

  skim(): void {
    const ok = this.world.triggerSkim();
    this.toast(ok ? 'toastSkim' : 'toastNoSkim');
  }

  setPitfall(key: PitfallKey, on: boolean, announce = true): void {
    this.pitfalls[key] = on;
    const w = this.world;
    switch (key) {
      case 'identical':
        w.setOption('individuality', !on);
        break;
      case 'lap':
        w.setOption('goalMode', on ? 'lap' : 'swing');
        break;
      case 'edgeWalls':
        w.setOption('edgeWalls', on);
        break;
      case 'facing':
        w.setOption('facingHold', !on);
        break;
      case 'cohesion':
        if (on) {
          this.saved.birdCoh = w.birdParams.cohesion;
          this.saved.fishCoh = w.fishParams.cohesion;
          w.birdParams.cohesion = this.saved.birdCoh * 8;
          w.fishParams.cohesion = this.saved.fishCoh * 8;
        } else {
          w.birdParams.cohesion = this.saved.birdCoh;
          w.fishParams.cohesion = this.saved.fishCoh;
        }
        break;
      case 'minSpeed':
        if (on) {
          this.saved.birdMin = w.birdParams.minSpeed;
          this.saved.fishMin = w.fishParams.minSpeed;
          w.birdParams.minSpeed = 150;
          w.fishParams.minSpeed = 46;
        } else {
          w.birdParams.minSpeed = this.saved.birdMin;
          w.fishParams.minSpeed = this.saved.fishMin;
        }
        break;
    }
    if (announce) {
      const pf = PITFALLS.find((p) => p.key === key)!;
      if (on) this.toast(pf.note, 4.5);
      this.panel?.refresh();
    }
  }

  resetRules(): void {
    for (const k of ['cohesion', 'minSpeed'] as const) if (this.pitfalls[k]) this.setPitfall(k, false, false);
    const apply = (p: SpeciesParams, d: SpeciesParams): void => {
      for (const k of RULE_KEYS) p[k] = d[k];
      Object.assign(p.goal, d.goal);
    };
    apply(this.world.birdParams, SWALLOWS);
    apply(this.world.fishParams, FISH);
    this.world.birds.refreshTraits();
    this.world.fish.refreshTraits();
    this.panel.refresh();
  }

  setLang(lang: Lang): void {
    this.lang = lang;
    try {
      localStorage.setItem('boids-lake:lang', lang);
    } catch {
      // ignore
    }
    this.applyStrings();
    this.panel.build();
  }

  /** Shows a message by string key, so a language switch can re-translate it while visible. */
  private toast(key: keyof Strings, seconds = 2.4): void {
    const t = document.getElementById('toast');
    if (!t) return;
    this.toastKey = key;
    t.textContent = this.S[key] as string;
    t.classList.add('show');
    this.toastTimer = seconds;
  }

  // ---------------------------------------------------------------------------
  // DOM

  private buildChrome(root: HTMLElement, panelOpen: boolean): void {
    const panelEl = root.querySelector<HTMLElement>('#panel')!;
    root.classList.toggle('panel-open', panelOpen);
    const species = (): SpeciesParams => (this.rulesTab === 'bird' ? this.world.birdParams : this.world.fishParams);
    const flockOf = () => (this.rulesTab === 'bird' ? this.world.birds : this.world.fish);
    const rule = (label: keyof Strings, key: (typeof RULE_KEYS)[number], min: number, max: number, step: number, traits = false, unit = ''): Control => ({
      kind: 'slider',
      label,
      min,
      max,
      step,
      unit,
      get: () => species()[key],
      set: (v) => {
        species()[key] = v;
        if (traits) flockOf().refreshTraits();
      },
    });
    const sections: Section[] = [
      {
        id: 'view',
        title: 'secView',
        open: true,
        controls: () => [
          this.toggleView('debug', 'debug', 'Space'),
          this.toggleView('goalPath', 'goalPath', 'G'),
          this.toggleView('spots', 'spots', 'C'),
          this.toggleView('grid', 'grid', 'H'),
          this.toggleView('vectors', 'vectors', 'V'),
          this.toggleView('walls', 'walls', 'W'),
          this.toggleView('follow', 'follow', 'F'),
          {
            kind: 'segment',
            label: 'focusKind',
            options: [
              { value: 'bird', label: 'bird' },
              { value: 'fish', label: 'fish' },
            ],
            get: () => this.view.focusKind,
            set: (v) => this.setFocusKind(v as 'bird' | 'fish'),
          },
          {
            kind: 'slider',
            label: 'timeScale',
            min: 0.1,
            max: 2,
            step: 0.05,
            get: () => this.view.timeScale,
            set: (v) => (this.view.timeScale = v),
            fmt: (v) => `×${v.toFixed(2)}`,
          },
        ],
      },
      {
        id: 'flock',
        title: 'secFlock',
        open: true,
        controls: () => [
          { kind: 'slider', label: 'birds', min: 2, max: 300, step: 1, get: () => this.world.birds.n, set: (v) => this.world.setOption('birds', v) },
          { kind: 'slider', label: 'fishCount', min: 2, max: 140, step: 1, get: () => this.world.fish.n, set: (v) => this.world.setOption('fish', v) },
          { kind: 'toggle', label: 'autoSkim', get: () => this.world.opts.autoSkim, set: (v) => this.world.setOption('autoSkim', v) },
          { kind: 'toggle', label: 'skyScare', get: () => this.world.opts.skyScare, set: (v) => this.world.setOption('skyScare', v) },
          { kind: 'buttons', items: [{ label: 'skimNow', onClick: () => this.skim(), hotkey: 'S', primary: true }] },
        ],
      },
      {
        id: 'rules',
        title: 'secRules',
        open: false,
        controls: () => [
          {
            kind: 'segment',
            label: 'focusKind',
            options: [
              { value: 'bird', label: 'bird' },
              { value: 'fish', label: 'fish' },
            ],
            get: () => this.rulesTab,
            set: (v) => {
              this.rulesTab = v as 'bird' | 'fish';
              this.panel.build();
            },
          },
          rule('separation', 'separation', 0, 5, 0.05),
          rule('alignment', 'alignment', 0, 5, 0.05),
          rule('cohesion', 'cohesion', 0, 5, 0.05),
          rule('neighborRadius', 'neighborRadius', 6, 70, 1, false, ' px'),
          rule('personalSpace', 'personalSpace', 2, 30, 0.5, true, ' px'),
          rule('maxSpeed', 'maxSpeed', 20, 320, 1, true, ' px/s'),
          rule('minSpeed', 'minSpeed', 0, 160, 1, false, ' px/s'),
          rule('maxAccel', 'maxAccel', 40, 1200, 10, false, ' px/s²'),
          {
            kind: 'slider',
            label: 'goalWeight',
            min: 0,
            max: 6,
            step: 0.05,
            get: () => species().goal.weight,
            set: (v) => (species().goal.weight = v),
          },
          {
            kind: 'slider',
            label: 'slack',
            min: 0,
            max: 60,
            step: 1,
            unit: ' px',
            get: () => species().goal.slack,
            set: (v) => (species().goal.slack = v),
          },
          { kind: 'buttons', items: [{ label: 'resetRules', onClick: () => this.resetRules() }] },
        ],
      },
      {
        id: 'pitfalls',
        title: 'secPitfalls',
        open: true,
        controls: () =>
          PITFALLS.map(
            (p): Control => ({ kind: 'toggle', label: p.label, note: p.note, get: () => this.pitfalls[p.key], set: (v) => this.setPitfall(p.key, v) }),
          ),
      },
      {
        id: 'perf',
        title: 'secPerf',
        open: false,
        controls: () => [
          { kind: 'toggle', label: 'useGrid', get: () => this.world.opts.useGrid, set: (v) => this.world.setOption('useGrid', v) },
          { kind: 'stats' },
          {
            kind: 'buttons',
            items: [
              { label: 'reset', onClick: () => this.reset(), hotkey: 'R' },
              { label: 'pause', onClick: () => this.togglePause(), hotkey: 'P' },
              { label: 'stepOnce', onClick: () => this.stepOnce(), hotkey: '.' },
            ],
          },
        ],
      },
    ];
    this.panel = new Panel(panelEl, sections, () => this.S, () => this.togglePanel(false));

    root.querySelector('#btn-panel')!.addEventListener('click', () => this.togglePanel());
    root.querySelector('#btn-lang')!.addEventListener('click', () => this.setLang(this.lang === 'ja' ? 'en' : 'ja'));
    root.querySelector('#btn-help')!.addEventListener('click', () => this.toggleHelp(true));
    root.querySelector('#help-close')!.addEventListener('click', () => this.toggleHelp(false));
    root.querySelector('#help')!.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.toggleHelp(false);
    });
    this.applyStrings();
  }

  private toggleView(key: 'debug' | 'goalPath' | 'spots' | 'grid' | 'vectors' | 'walls' | 'follow', label: keyof Strings, hotkey: string): Control {
    return { kind: 'toggle', label, hotkey, get: () => this.view[key], set: (v) => this.setView(key, v) };
  }

  setView(key: 'debug' | 'goalPath' | 'spots' | 'grid' | 'vectors' | 'walls' | 'follow', value: boolean): void {
    this.view[key] = value;
    document.getElementById('debug-card')?.classList.toggle('show', this.view.debug);
    this.panel?.refresh();
  }

  private setFocusKind(kind: 'bird' | 'fish'): void {
    this.view.focusKind = kind;
    const n = kind === 'bird' ? this.world.birds.n : this.world.fish.n;
    this.view.focus = Math.min(this.view.focus, n - 1);
    this.panel.refresh();
  }

  private togglePanel(open?: boolean): void {
    const root = document.getElementById('app')!;
    root.classList.toggle('panel-open', open ?? !root.classList.contains('panel-open'));
  }

  private toggleHelp(open: boolean): void {
    document.getElementById('help')!.classList.toggle('show', open);
  }

  private togglePause(): void {
    this.view.paused = !this.view.paused;
  }

  private stepOnce(): void {
    this.view.paused = true;
    this.tick();
  }

  private applyStrings(): void {
    const S = this.S;
    document.documentElement.lang = this.lang;
    const toastEl = document.getElementById('toast');
    if (toastEl && this.toastKey && this.toastTimer > 0) toastEl.textContent = S[this.toastKey] as string;
    const set = (id: string, text: string): void => {
      const e = document.getElementById(id);
      if (e) e.textContent = text;
    };
    set('title', S.title);
    set('subtitle', S.subtitle);
    set('btn-lang', S.langToggle);
    set('help-title', S.help);
    set('help-close', S.close);
    document.getElementById('btn-panel')!.setAttribute('aria-label', S.panel);
    document.getElementById('btn-help')!.setAttribute('aria-label', S.help);
    document.getElementById('help-body')!.innerHTML = S.helpBody;
    const hints = document.getElementById('hints')!;
    hints.innerHTML = '';
    for (const h of [S.hintWater, S.hintSky, S.hintSkim, S.hintDebug, S.hintHelp]) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.textContent = h;
      hints.append(chip);
    }
    document.getElementById('debug-card')?.classList.toggle('show', this.view.debug);
  }

  private updateStats(): void {
    const box = this.panel.statsEl;
    if (!box) return;
    const S = this.S;
    const w = this.world;
    const checks = w.birds.stats.checks + w.fish.stats.checks;
    const brute = w.birds.n * (w.birds.n - 1) + w.fish.n * (w.fish.n - 1);
    const rows: [string, string][] = [
      [S.fps, this.fps.toFixed(0)],
      [S.simMs, `${this.simMs.toFixed(2)} ms`],
      [S.renderMs, `${this.renderer.frameMs.toFixed(1)} ms`],
      [S.checks, checks.toLocaleString()],
      [S.brute, brute.toLocaleString()],
    ];
    box.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  }

  private updateCard(): void {
    const card = document.getElementById('debug-card');
    if (!card || !this.view.debug) return;
    const S = this.S;
    const kind = this.view.focusKind;
    const f = kind === 'bird' ? this.world.birds : this.world.fish;
    const i = this.view.focus;
    if (i < 0 || i >= f.n) return;
    const sp = Math.hypot(f.vx[i], f.vy[i]);
    const pitch = ['−15°', '0°', '+15°'][f.pitch[i]];
    const rows: [string, string][] = [
      [S.speed, `${sp.toFixed(0)} px/s`],
      [S.neighbors, String(f.probe.index === i ? f.probe.neighbors.length : '–')],
      [S.personal, `${f.personal[i].toFixed(1)} px`],
      [S.lag, `${f.lag[i].toFixed(2)} s`],
      [S.topSpeed, `${f.topSpeed[i].toFixed(0)} px/s`],
      [S.facing, f.facing[i] > 0 ? S.right : S.left],
      [S.pitch, pitch],
      [S.fear, f.fear[i].toFixed(2)],
    ];
    card.innerHTML = `<h3>${S.cardTitle}: ${kind === 'bird' ? S.bird : S.fish} #${i}</h3><dl>${rows
      .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`)
      .join('')}</dl>`;
  }

  // ---------------------------------------------------------------------------
  // Input

  private toWorld(e: PointerEvent): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    const cam = this.renderer.cam;
    const px = ((e.clientX - rect.left) / rect.width) * cam.pxW;
    const py = ((e.clientY - rect.top) / rect.height) * cam.pxH;
    return [cam.toWorldX(px), cam.toWorldY(py)];
  }

  private bindInput(): void {
    const c = this.canvas;
    const p = (): typeof this.world.pointer => this.world.pointer;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const [x, y] = this.toWorld(e);
      Object.assign(p(), { x, y, down: true });
      this.downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
    });
    c.addEventListener('pointermove', (e) => {
      const [x, y] = this.toWorld(e);
      p().x = x;
      p().y = y;
    });
    const up = (e: PointerEvent): void => {
      p().down = false;
      const quick = performance.now() - this.downAt.t < 260 && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) < 8;
      if (quick && this.view.debug) this.pickNearest(p().x, p().y);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);

    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      const flip = (key: 'debug' | 'goalPath' | 'spots' | 'grid' | 'vectors' | 'walls' | 'follow'): void => this.setView(key, !this.view[key]);
      switch (k) {
        case ' ':
          e.preventDefault();
          flip('debug');
          break;
        case 'g':
        case 'G':
          flip('goalPath');
          break;
        case 'c':
        case 'C':
          flip('spots');
          break;
        case 'h':
        case 'H':
          flip('grid');
          break;
        case 'v':
        case 'V':
          flip('vectors');
          break;
        case 'w':
        case 'W':
          flip('walls');
          break;
        case 'f':
        case 'F':
          flip('follow');
          break;
        case 's':
        case 'S':
          this.skim();
          break;
        case 'p':
        case 'P':
          this.togglePause();
          break;
        case '.':
          this.stepOnce();
          break;
        case 'r':
        case 'R':
          this.reset();
          break;
        case '[':
          this.view.timeScale = Math.max(0.1, this.view.timeScale - 0.1);
          this.panel.refresh();
          break;
        case ']':
          this.view.timeScale = Math.min(2, this.view.timeScale + 0.1);
          this.panel.refresh();
          break;
        case '1':
          this.setFocusKind('bird');
          break;
        case '2':
          this.setFocusKind('fish');
          break;
        case 'Tab': {
          if (tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'A') return;
          e.preventDefault();
          const n = this.view.focusKind === 'bird' ? this.world.birds.n : this.world.fish.n;
          this.view.focus = (this.view.focus + (e.shiftKey ? n - 1 : 1)) % n;
          break;
        }
        case '?':
          this.toggleHelp(!document.getElementById('help')!.classList.contains('show'));
          break;
        case 'Escape':
          this.toggleHelp(false);
          break;
      }
    });
  }

  private pickNearest(x: number, y: number): void {
    let best = Infinity;
    let pick: { kind: 'bird' | 'fish'; i: number } | null = null;
    for (const [kind, f] of [
      ['bird', this.world.birds],
      ['fish', this.world.fish],
    ] as const) {
      for (let i = 0; i < f.n; i++) {
        const d = Math.hypot(f.x[i] - x, f.y[i] - y);
        if (d < best) {
          best = d;
          pick = { kind, i };
        }
      }
    }
    if (pick && best < 16) {
      this.view.focusKind = pick.kind;
      this.view.focus = pick.i;
      this.panel.refresh();
    }
  }

  // ---------------------------------------------------------------------------
  // Scripting API (captures, console experiments)

  private exposeApi(): void {
    const api = {
      app: this,
      get world(): LakeWorld {
        return api.app.world;
      },
      advance: (seconds: number): void => {
        const n = Math.round(seconds / LakeWorld.DT);
        for (let i = 0; i < n; i++) this.tick();
      },
      render: (dt = 1 / 30): void => this.renderNow(dt, true),
      renderEased: (dt = 1 / 30): void => this.renderNow(dt, false),
      setView: (patch: Partial<View>): void => {
        Object.assign(this.view, patch);
        this.panel.refresh();
      },
      setPitfall: (k: PitfallKey, on: boolean): void => this.setPitfall(k, on, false),
      setLayers: (n: number): void => {
        this.layers = n;
      },
      setCamera: (zoom: number, x: number, y: number): void => {
        this.view.camera = { zoom, x, y };
      },
      clearCamera: (): void => {
        this.view.camera = null;
      },
      skim: (): boolean => this.world.triggerSkim(),
      pointer: (x: number, y: number, down: boolean): void => {
        Object.assign(this.world.pointer, { x, y, down });
      },
      togglePanel: (open: boolean): void => this.togglePanel(open),
      toggleHelp: (open: boolean): void => this.toggleHelp(open),
      ready: true,
    };
    (window as unknown as { __boids: typeof api }).__boids = api;
  }
}
