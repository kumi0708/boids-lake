import { LakeWorld } from '../sim/world.ts';
import { WORLD } from '../sim/params.ts';
import { AgentVisuals, drawBirds, drawFishes } from './agents.ts';
import { Backdrop } from './backdrop.ts';
import { Camera } from './camera.ts';
import { drawGoalPath, drawGrid, drawProbe, drawSpots, drawThreats, drawVectors, drawWalls, type Labels } from './debug.ts';
import { Life } from './life.ts';
import { PALETTE } from './palette.ts';
import { buildBirdAtlas, buildFishAtlas, type Atlas } from './sprites.ts';
import { WaterFx } from './water.ts';

export interface ViewState {
  /** One agent's neighbour circles and force arrows. */
  debug: boolean;
  goalPath: boolean;
  /** Every agent's lagged goal copy. */
  spots: boolean;
  grid: boolean;
  vectors: boolean;
  walls: boolean;
  follow: boolean;
  focusKind: 'bird' | 'fish';
  focus: number;
  /** Render only layers 1..N (0 = everything). Used for the layer breakdown image. */
  layers: number;
  /** Jump the camera instead of easing (captures). */
  snapCamera: boolean;
  /** Fixed camera (zoom and centre in scene units), used for close-up captures. */
  camera: { zoom: number; x: number; y: number } | null;
  labels: Labels;
}

/** Layer numbers, in drawing order. */
export const LAYERS = {
  sky: 1,
  clouds: 2,
  mountains: 3,
  earth: 4,
  birds: 5,
  water: 6,
  reflection: 7,
  light: 8,
  life: 9,
  surface: 10,
  foreground: 11,
  finish: 12,
} as const;

export class Renderer {
  readonly cam = new Camera();
  readonly bd = new Backdrop();
  readonly water = new WaterFx();
  readonly life = new Life(9);
  readonly birdVis = new AgentVisuals(31);
  readonly fishVis = new AgentVisuals(32);
  readonly ctx: CanvasRenderingContext2D;
  readonly canvas: HTMLCanvasElement;
  frameMs = 0;
  private birdAtlas: Atlas | null = null;
  private fishAtlas: Atlas | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
  }

  resize(pxW: number, pxH: number, dpr: number): void {
    this.canvas.width = pxW;
    this.canvas.height = pxH;
    this.cam.resize(pxW, pxH, dpr);
    this.bd.build(this.cam);
    this.birdAtlas = null;
    this.fishAtlas = null;
  }

  /** Sprite atlases at the current zoom (rebuilt when the zoom changes by > 18 %). */
  atlases(): { bird: Atlas; fish: Atlas } {
    const k = Math.min(Math.max(this.cam.scale, 2), 64);
    if (!this.birdAtlas || Math.abs(this.birdAtlas.k / k - 1) > 0.18) this.birdAtlas = buildBirdAtlas(k);
    if (!this.fishAtlas || Math.abs(this.fishAtlas.k / k - 1) > 0.18) this.fishAtlas = buildFishAtlas(k);
    return { bird: this.birdAtlas, fish: this.fishAtlas };
  }

  render(world: LakeWorld, alpha: number, dt: number, v: ViewState): void {
    const start = performance.now();
    const t = world.t + alpha * LakeWorld.DT;
    const { cam, ctx, bd } = this;
    const on = (n: number): boolean => v.layers === 0 || n <= v.layers;

    // Camera: follow the focus agent when asked.
    const flock = v.focusKind === 'bird' ? world.birds : world.fish;
    const step = v.snapCamera ? 1e3 : dt > 0 ? dt : 0;
    if (v.camera) {
      cam.follow(v.camera.zoom, v.camera.x, v.camera.y, step, 3);
    } else if (v.follow && v.focus >= 0 && v.focus < flock.n) {
      const i = v.focus;
      const fx = flock.px[i] + (flock.x[i] - flock.px[i]) * alpha;
      const fy = flock.py[i] + (flock.y[i] - flock.py[i]) * alpha;
      cam.follow(v.focusKind === 'bird' ? 3.1 : 3.4, fx, fy, step, 3);
    } else {
      cam.follow(1, cam.baseCenterX, cam.baseCenterY, step, 4);
    }
    const atlas = this.atlases();

    for (const e of world.events) {
      if (e.type === 'touch') {
        this.water.addRipple(e.x, t, 1);
        this.water.splash(e.x, world.skimmer.dir);
      }
    }
    world.events.length = 0;
    this.water.update(dt, t);
    this.life.update(dt, t, this.water);
    this.birdVis.updateBirds(world.birds, dt, world.skimmer);
    this.fishVis.updateFish(world.fish, dt);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    cam.blit(ctx, bd.sky);
    if (on(LAYERS.clouds)) this.drawClouds(t);
    if (on(LAYERS.mountains)) {
      cam.blit(ctx, bd.mountains);
      this.drawBloom(t);
    }
    if (on(LAYERS.earth)) cam.blit(ctx, bd.earth);
    if (on(LAYERS.birds)) drawBirds(ctx, cam, world.birds, this.birdVis, atlas.bird, alpha, world.skimmer, 'flock');

    if (on(LAYERS.water)) {
      ctx.save();
      cam.worldTransform(ctx);
      ctx.clip(this.water.basinPath(t));
      cam.blit(ctx, bd.water);
      if (on(LAYERS.reflection)) this.water.drawReflection(ctx, cam, this.canvas, t);
      if (on(LAYERS.light)) this.water.drawCaustics(ctx, cam, bd, t);
      cam.worldTransform(ctx);
      if (on(LAYERS.life)) {
        this.life.drawWeeds(ctx, t, false);
        this.life.drawLilyStems(ctx, t);
        this.life.drawReeds(ctx, t, 'under');
        drawFishes(ctx, cam, world.fish, this.fishVis, atlas.fish, alpha);
        cam.worldTransform(ctx);
        this.life.drawWeeds(ctx, t, true);
      }
      if (on(LAYERS.light)) {
        this.water.drawShafts(ctx, t);
        cam.blit(ctx, bd.fog);
      }
      cam.worldTransform(ctx);
      if (on(LAYERS.life)) {
        this.life.drawBubbles(ctx, t);
        this.life.drawMotes(ctx, t);
      }
      ctx.restore();
    }

    if (on(LAYERS.surface)) {
      cam.worldTransform(ctx);
      this.water.drawSurface(ctx, t);
      this.life.drawLilies(ctx, t, this.water);
    }
    if (on(LAYERS.birds)) drawBirds(ctx, cam, world.birds, this.birdVis, atlas.bird, alpha, world.skimmer, 'skimmer');

    if (on(LAYERS.foreground)) {
      cam.blit(ctx, bd.trees);
      cam.worldTransform(ctx);
      ctx.save();
      ctx.beginPath();
      ctx.rect(cam.left, cam.top, cam.right - cam.left, WORLD.surfaceY - cam.top + 0.3);
      ctx.clip();
      this.life.drawReeds(ctx, t, 'above');
      ctx.restore();
      this.life.drawGrass(ctx, t);
    }
    if (on(LAYERS.finish)) {
      cam.worldTransform(ctx);
      this.life.drawFireflies(ctx, t);
    }

    // Explanatory overlays.
    if (v.walls) drawWalls(ctx, cam, world);
    if (v.grid) drawGrid(ctx, cam, flock, alpha);
    if (v.goalPath) drawGoalPath(ctx, cam, flock, t, v.labels);
    if (v.spots) drawSpots(ctx, cam, flock, t, alpha);
    if (v.vectors) {
      drawVectors(ctx, cam, world.birds, alpha, 'rgba(255,255,255,0.75)');
      drawVectors(ctx, cam, world.fish, alpha, 'rgba(255,255,255,0.75)');
    }
    if (v.debug) drawProbe(ctx, cam, flock, alpha, v.labels);
    if (v.debug || v.walls) drawThreats(ctx, cam, world);

    if (on(LAYERS.finish)) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bd.vignette, 0, 0);
    }
    this.frameMs = performance.now() - start;
  }

  private drawClouds(t: number): void {
    const { ctx, cam } = this;
    const left = cam.baseX0 - 140;
    const span = cam.pxW / cam.baseScale + 280;
    cam.worldTransform(ctx);
    for (const c of this.bd.clouds) {
      const x = ((((c.x + c.speed * t - left) % span) + span) % span) + left - c.w * 0.5;
      ctx.drawImage(c.canvas, x, c.y, c.w, c.h);
    }
  }

  private drawBloom(t: number): void {
    const { ctx, cam } = this;
    cam.worldTransform(ctx);
    ctx.globalCompositeOperation = 'lighter';
    const s = PALETTE.sun;
    const r = 74;
    const a = 0.15 + 0.02 * Math.sin(t * 0.8);
    const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
    g.addColorStop(0, `rgba(255,190,120,${a.toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,190,120,0)');
    ctx.fillStyle = g;
    ctx.fillRect(s.x - r, s.y - r, r * 2, r * 2);
    ctx.globalCompositeOperation = 'source-over';
  }
}
