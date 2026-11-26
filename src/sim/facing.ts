/**
 * Small side-view sprites can't rotate freely without looking wrong, so each
 * agent picks a *facing* (left/right) and one of three *pitch looks*.
 * Both choices use hysteresis so sprites don't flicker in the middle of a turn.
 */

/** Flip only once x speed is this far (px/s) in the other direction... */
export const FACING_FLIP_SPEED = 6;
/** ...and then keep the new facing for at least this many ticks. */
export const FACING_HOLD_TICKS = 12;

/** The three pitch looks, in degrees (positive = nose up). */
export const PITCH_LOOKS = [-15, 0, 15] as const;
/** Change look once the heading passes this many degrees beyond the halfway point. */
export const PITCH_MARGIN = 4;

/** Returns the new facing (+1 right, −1 left) given the current facing, ticks held and x speed. */
export function nextFacing(
  facing: number,
  heldTicks: number,
  vx: number,
  flipSpeed = FACING_FLIP_SPEED,
  holdTicks = FACING_HOLD_TICKS,
): number {
  if (heldTicks < holdTicks) return facing;
  if (facing > 0 && vx < 0 && vx <= -flipSpeed) return -1;
  if (facing < 0 && vx > 0 && vx >= flipSpeed) return 1;
  return facing;
}

/**
 * Pitch look index (0 = −15°, 1 = level, 2 = +15°) with hysteresis.
 * From level, the bird tilts up once the heading exceeds 7.5° + 4° = 11.5°,
 * and returns to level only when it drops below 7.5° − 4° = 3.5°.
 */
export function nextPitch(
  index: number,
  angleDeg: number,
  looks: readonly number[] = PITCH_LOOKS,
  margin = PITCH_MARGIN,
): number {
  let k = index;
  while (k < looks.length - 1 && angleDeg > (looks[k] + looks[k + 1]) / 2 + margin) k++;
  if (k === index) {
    while (k > 0 && angleDeg < (looks[k] + looks[k - 1]) / 2 - margin) k--;
  }
  return k;
}

/** Heading pitch in degrees for a side-view sprite (screen y points down). */
export function headingPitch(vx: number, vy: number): number {
  return (Math.atan2(-vy, Math.abs(vx)) * 180) / Math.PI;
}
