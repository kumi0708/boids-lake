/**
 * Small, fast, seedable PRNG (mulberry32).
 *
 * Every random decision in the simulation goes through an `Rng`, so the same
 * seed always produces the same flock. Tests, screenshots and the README
 * charts depend on that determinism.
 */
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = (seed >>> 0) ^ 0x9e3779b9;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  int(n: number): number {
    return Math.floor(this.next() * n);
  }

  /** Derive an independent stream (e.g. one per flock or per visual system). */
  fork(salt: number): Rng {
    return new Rng(Math.imul(this.state ^ Math.imul(salt, 0x27d4eb2d), 0x85ebca6b) >>> 0);
  }
}
