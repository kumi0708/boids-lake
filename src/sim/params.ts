/**
 * Scene geometry and per-species tuning.
 *
 * Units are "scene pixels" of the original 480×268 lake scene described in the
 * SpriteCook article (a 10 px swallow, an 11 px fish). The renderer scales the
 * whole scene to the browser window, so every radius, speed and acceleration
 * below stays meaningful at any screen size ("scale them all together").
 */
import { SHORE_LEFT, SHORE_RIGHT, SURFACE_Y } from './lake.ts';

export interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface GoalParams {
  /** Swing centre. */
  cx: number;
  cy: number;
  /** A: horizontal amplitude of the swing (px). */
  amp: number;
  /** Seconds for one full swing (there and back). */
  period: number;
  /** B: height of the loop (sine term). */
  b: number;
  /** C: curve term; lifts both ends so the flock climbs into each turn. */
  c: number;
  /** Weight of the goal force when the forces are summed. */
  weight: number;
  /** Distance (px) an agent may drift from its own goal copy before it is pulled back hard. */
  slack: number;
  /** Small per-agent wobble added to the goal *position* (px). */
  wobble: number;
  /** L in lag = min(r^1.6, 0.8) · L, the per-agent delay behind the goal (s). */
  lag: number;
  /** Gentle pull towards the spot while inside the slack (1/s). */
  pullInside: number;
  /** Strong pull once outside the slack (1/s per px of overshoot). */
  pullOutside: number;
}

export interface ScareParams {
  /** Trigger distance, measured on an oval: dx² + (ovalY·dy)² < radius². */
  radius: number;
  ovalY: number;
  /** Extra vertical bias added to the flee direction (+ is down on screen). */
  down: number;
  /** Desired flee speed as a multiple of the agent's top speed. */
  fleeSpeed: number;
  /** Weight of the flee force. */
  weight: number;
  /** Top-speed multiplier while scared. */
  topSpeed: number;
  /** Seconds for the "scared" state to fade after the threat leaves. */
  memory: number;
}

export interface SpeciesParams {
  kind: 'bird' | 'fish';
  count: number;
  /** Agents closer than this are neighbours (alignment & cohesion). */
  neighborRadius: number;
  /** Personal space (separation radius) before per-agent variation. */
  personalSpace: number;
  separation: number;
  alignment: number;
  cohesion: number;
  minSpeed: number;
  maxSpeed: number;
  /** Steering cap: every individual steering force is clamped to this (px/s²). */
  maxAccel: number;
  /**
   * How hard a velocity error is corrected (1/s): steer = (desired − v) · gain.
   * Frame-based boids (velocity += steer every frame) use gain = 1/dt, so the
   * cap is what usually limits the turn; a gain of 1 would make every agent
   * react on a sluggish one-second time constant.
   */
  steerGain: number;
  goal: GoalParams;
  /** Soft walls, only where the scene needs them (a floor for birds, a water box for fish). */
  wall: Box;
  wallMargin: number;
  wallWeight: number;
  scare: ScareParams;
}

export const WORLD = {
  width: 480,
  height: 268,
  /** y of the lake surface. */
  surfaceY: SURFACE_Y,
  /**
   * The camera window the composition is designed for (16:9). The article
   * frames its 480×268 scene with a 384×216 view; this one is a little wider
   * so both shores fit.
   */
  view: { x: 50, y: 34, width: 400, height: 225 },
  /** Shore lines at the surface. */
  lakeLeft: SHORE_LEFT,
  lakeRight: SHORE_RIGHT,
  /** Pitfall demo: hard walls at the screen edges (birds). */
  edgeBox: { minX: 66, maxX: 434, minY: 48, maxY: 165 } as Box,
  /** Absolute containment, applied after integration as a safety net. */
  birdHardBox: { minX: -400, maxX: 880, minY: -300, maxY: 170.5 } as Box,
  fishHardBox: { minX: 160, maxX: 410, minY: 175.5, maxY: 240 } as Box,
} as const;

/** Swallows: a fast, loose flock that strings out. */
export const SWALLOWS: SpeciesParams = {
  kind: 'bird',
  count: 24,
  neighborRadius: 30,
  personalSpace: 12,
  separation: 1.5,
  alignment: 0.9,
  cohesion: 0.4,
  minSpeed: 25,
  maxSpeed: 200,
  maxAccel: 500,
  steerGain: 20,
  goal: {
    cx: 255,
    cy: 106,
    amp: 160,
    period: 6,
    b: 28,
    c: 20,
    weight: 2.4,
    slack: 22,
    wobble: 4,
    lag: 1.34,
    pullInside: 0.6,
    pullOutside: 4,
  },
  // A floor 8 px above the water.
  wall: { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: 165 },
  wallMargin: 6,
  wallWeight: 2.6,
  // Extension (not in the article): a pointer held in the sky startles the swallows.
  scare: { radius: 46, ovalY: 1, down: -0.35, fleeSpeed: 1.4, weight: 3, topSpeed: 1.25, memory: 0.45 },
};

/** Fish: slow, tight school that turns as one body (alignment ×3 vs. birds). */
export const FISH: SpeciesParams = {
  kind: 'fish',
  count: 20,
  neighborRadius: 34,
  personalSpace: 12,
  separation: 1.8,
  alignment: 2.5,
  cohesion: 0.7,
  minSpeed: 25,
  maxSpeed: 56,
  maxAccel: 200,
  steerGain: 10,
  goal: {
    cx: 285,
    cy: 206,
    amp: 95,
    period: 12,
    b: 9,
    c: 0,
    weight: 1.3,
    slack: 16,
    wobble: 1.5,
    lag: 1.5,
    pullInside: 0.6,
    pullOutside: 4,
  },
  // The water box.
  wall: { minX: 172, maxX: 398, minY: 184, maxY: 230 },
  wallMargin: 9,
  wallWeight: 3,
  scare: { radius: 40, ovalY: 0.75, down: 0.6, fleeSpeed: 1.5, weight: 3.5, topSpeed: 1.4, memory: 0.35 },
};

export function cloneSpecies(p: SpeciesParams): SpeciesParams {
  return {
    ...p,
    goal: { ...p.goal },
    wall: { ...p.wall },
    scare: { ...p.scare },
  };
}
