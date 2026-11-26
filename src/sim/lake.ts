/**
 * Shape of the lake (scene units). Shared by the simulation (a hard floor so
 * fish never end up inside the lake bed) and the renderer (which smooths the
 * same control points with a spline).
 */
export const SURFACE_Y = 173;
export const SHORE_LEFT = 134;
export const SHORE_RIGHT = 432;

/** Lake bed, from the left shore down, across, and up to the right shore. */
export const LAKEBED_POINTS: readonly [number, number][] = [
  [SHORE_LEFT, SURFACE_Y + 0.4],
  [138, 180],
  [143, 189],
  [149, 199],
  [156, 210],
  [163, 220],
  [170, 229.5],
  [179, 237.5],
  [192, 244],
  [212, 248.5],
  [245, 250.6],
  [285, 251.4],
  [325, 250.8],
  [355, 249.3],
  [378, 246.2],
  [394, 241],
  [405, 233.5],
  [413, 224.5],
  [419, 214],
  [424, 203],
  [428, 192],
  [430.5, 183],
  [SHORE_RIGHT, SURFACE_Y + 0.4],
];

/** Depth of the bed at x: the lowest crossing of the bed polyline (linear). */
export function lakeBedY(x: number): number {
  let best = SURFACE_Y;
  const p = LAKEBED_POINTS;
  for (let i = 1; i < p.length; i++) {
    const [ax, ay] = p[i - 1];
    const [bx, by] = p[i];
    if ((x - ax) * (x - bx) <= 0 && ax !== bx) {
      const y = ay + ((by - ay) * (x - ax)) / (bx - ax);
      if (y > best) best = y;
    }
  }
  return best;
}
