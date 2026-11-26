import { WORLD } from '../sim/params.ts';

/**
 * Maps scene units to device pixels.
 *
 * The *base* camera fits the designed 384×216 view into the canvas ("contain")
 * and shows extra scenery on wider/taller screens. Static layers are rendered
 * once with the base camera. The *current* camera may zoom in on one agent
 * (debug follow mode); static layers are then blitted with a source rectangle.
 */
export class Camera {
  pxW = 1;
  pxH = 1;
  dpr = 1;
  baseScale = 1;
  baseX0 = 0;
  baseY0 = 0;
  scale = 1;
  x0 = 0;
  y0 = 0;
  zoom = 1;
  cx = 0;
  cy = 0;

  resize(pxW: number, pxH: number, dpr: number): void {
    this.pxW = pxW;
    this.pxH = pxH;
    this.dpr = dpr;
    // Portrait phones: frame a narrower slice of the lake so the birds and
    // fish stay big enough to see; the flock may leave the frame at its turns.
    const portrait = pxW / pxH < 0.9;
    const v = portrait ? { x: 100, y: WORLD.view.y + 4, width: 300, height: WORLD.view.height } : WORLD.view;
    this.baseScale = portrait ? pxW / v.width : Math.min(pxW / v.width, pxH / v.height);
    const cx = v.x + v.width / 2;
    const cy = v.y + v.height / 2;
    this.baseX0 = cx - pxW / (2 * this.baseScale);
    this.baseY0 = cy - pxH / (2 * this.baseScale);
    this.zoom = 1;
    this.cx = cx;
    this.cy = cy;
    this.apply();
  }

  get baseCenterX(): number {
    return this.baseX0 + this.pxW / (2 * this.baseScale);
  }

  get baseCenterY(): number {
    return this.baseY0 + this.pxH / (2 * this.baseScale);
  }

  /** Ease towards a zoom and centre. */
  follow(zoom: number, tx: number, ty: number, dt: number, rate = 3.5): void {
    const k = 1 - Math.exp(-dt * rate);
    this.zoom += (zoom - this.zoom) * k;
    this.cx += (tx - this.cx) * k;
    this.cy += (ty - this.cy) * k;
    if (Math.abs(this.zoom - 1) < 1e-4 && zoom === 1) this.zoom = 1;
    this.apply();
  }

  set(zoom: number, cx: number, cy: number): void {
    this.zoom = zoom;
    this.cx = cx;
    this.cy = cy;
    this.apply();
  }

  get isBase(): boolean {
    return this.zoom === 1 && Math.abs(this.x0 - this.baseX0) < 1e-6 && Math.abs(this.y0 - this.baseY0) < 1e-6;
  }

  toScreenX(wx: number): number {
    return (wx - this.x0) * this.scale;
  }

  toScreenY(wy: number): number {
    return (wy - this.y0) * this.scale;
  }

  toWorldX(px: number): number {
    return px / this.scale + this.x0;
  }

  toWorldY(py: number): number {
    return py / this.scale + this.y0;
  }

  get left(): number {
    return this.x0;
  }

  get right(): number {
    return this.x0 + this.pxW / this.scale;
  }

  get top(): number {
    return this.y0;
  }

  get bottom(): number {
    return this.y0 + this.pxH / this.scale;
  }

  /** Draw in scene units. */
  worldTransform(ctx: CanvasRenderingContext2D): void {
    ctx.setTransform(this.scale, 0, 0, this.scale, -this.x0 * this.scale, -this.y0 * this.scale);
  }

  /** Draw a layer rendered with the base camera, as seen by the current camera. */
  blit(ctx: CanvasRenderingContext2D, layer: CanvasImageSource): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.isBase) {
      ctx.drawImage(layer, 0, 0);
      return;
    }
    const k = this.baseScale / this.scale;
    ctx.drawImage(
      layer,
      (this.x0 - this.baseX0) * this.baseScale,
      (this.y0 - this.baseY0) * this.baseScale,
      this.pxW * k,
      this.pxH * k,
      0,
      0,
      this.pxW,
      this.pxH,
    );
  }

  private apply(): void {
    this.scale = this.baseScale * this.zoom;
    const halfW = this.pxW / (2 * this.scale);
    const halfH = this.pxH / (2 * this.scale);
    // Stay inside what the base camera rendered.
    const bx0 = this.baseX0;
    const bx1 = this.baseX0 + this.pxW / this.baseScale;
    const by0 = this.baseY0;
    const by1 = this.baseY0 + this.pxH / this.baseScale;
    const cx = Math.min(Math.max(this.cx, bx0 + halfW), bx1 - halfW);
    const cy = Math.min(Math.max(this.cy, by0 + halfH), by1 - halfH);
    this.x0 = cx - halfW;
    this.y0 = cy - halfH;
  }
}
