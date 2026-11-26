/**
 * Uniform spatial grid rebuilt every tick with a counting sort.
 *
 * Cells are as large as the neighbour radius, so an agent only has to look at
 * the 3×3 block of cells around it instead of every other agent. Rebuilding is
 * O(n) with no allocations after warm-up:
 *
 *   1. bounds   → find the box around all agents
 *   2. count    → cellCount[c]++ for each agent
 *   3. prefix   → cellStart[c] = Σ cellCount[< c]
 *   4. scatter  → items[cursor[c]++] = agent
 *
 * Agents of cell c are then items[cellStart[c] .. cellStart[c+1]).
 */
export class SpatialGrid {
  cellSize = 1;
  cols = 0;
  rows = 0;
  minX = 0;
  minY = 0;
  count = 0;
  cellStart = new Int32Array(1);
  cellCount = new Int32Array(0);
  items = new Int32Array(0);
  cellOf = new Int32Array(0);

  build(x: Float64Array, y: Float64Array, n: number, cellSize: number, skip: Uint8Array | null): void {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      if (skip && skip[i]) continue;
      const xi = x[i];
      const yi = y[i];
      if (xi < minX) minX = xi;
      if (xi > maxX) maxX = xi;
      if (yi < minY) minY = yi;
      if (yi > maxY) maxY = yi;
    }
    if (this.cellOf.length < n) {
      this.cellOf = new Int32Array(n);
      this.items = new Int32Array(n);
    }
    if (minX === Infinity) {
      this.cols = 0;
      this.rows = 0;
      this.count = 0;
      this.cellStart[0] = 0;
      return;
    }
    // Keep the cell count bounded even if an agent wanders far away. Bigger
    // cells are still correct (they hold a superset of the neighbours).
    let cs = cellSize;
    let cols = Math.floor((maxX - minX) / cs) + 1;
    let rows = Math.floor((maxY - minY) / cs) + 1;
    const limit = Math.max(4096, n * 4);
    while (cols * rows > limit) {
      cs *= 2;
      cols = Math.floor((maxX - minX) / cs) + 1;
      rows = Math.floor((maxY - minY) / cs) + 1;
    }
    const cells = cols * rows;
    if (this.cellCount.length < cells) {
      this.cellCount = new Int32Array(cells);
      this.cellStart = new Int32Array(cells + 1);
    }
    this.cellSize = cs;
    this.cols = cols;
    this.rows = rows;
    this.minX = minX;
    this.minY = minY;

    const count = this.cellCount;
    count.fill(0, 0, cells);
    const cellOf = this.cellOf;
    let total = 0;
    for (let i = 0; i < n; i++) {
      if (skip && skip[i]) {
        cellOf[i] = -1;
        continue;
      }
      const c = Math.floor((y[i] - minY) / cs) * cols + Math.floor((x[i] - minX) / cs);
      cellOf[i] = c;
      count[c]++;
      total++;
    }
    const start = this.cellStart;
    start[0] = 0;
    for (let c = 0; c < cells; c++) start[c + 1] = start[c] + count[c];
    // Reuse cellCount as the scatter cursor.
    for (let c = 0; c < cells; c++) count[c] = start[c];
    const items = this.items;
    for (let i = 0; i < n; i++) {
      const c = cellOf[i];
      if (c >= 0) items[count[c]++] = i;
    }
    // Restore per-cell counts (used by the heat-map overlay).
    for (let c = 0; c < cells; c++) count[c] = start[c + 1] - start[c];
    this.count = total;
  }

  /** Cell coordinates of a point (may be outside the grid). */
  cellX(px: number): number {
    return Math.floor((px - this.minX) / this.cellSize);
  }

  cellY(py: number): number {
    return Math.floor((py - this.minY) / this.cellSize);
  }
}
