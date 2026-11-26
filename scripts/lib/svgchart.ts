/**
 * Tiny static-SVG chart renderer for the README (GitHub shows SVG through
 * <img>, so no scripts or hover). Dark card, system sans, thin 2 px lines,
 * recessive grid, one y-axis per panel, legend + direct labels in ink colours.
 * Colours: the validated dark-mode categorical steps (blue, orange, aqua).
 */

export const INK = {
  surface: '#1a1a19',
  border: 'rgba(255,255,255,0.10)',
  primary: '#f0efec',
  secondary: '#c3c2b7',
  muted: '#898781',
  grid: '#2c2c2a',
  axis: '#383835',
} as const;

export const SERIES = { blue: '#3987e5', orange: '#d95926', aqua: '#199e70' } as const;

const FONT = `system-ui, -apple-system, 'Segoe UI', 'Hiragino Sans', 'Noto Sans JP', sans-serif`;

export interface Line {
  name: string;
  color: string;
  points: [number, number][];
  dash?: string;
  width?: number;
  /** Direct label at the right end of the line. */
  label?: string;
}

export interface Marker {
  x: number;
  y: number;
  color: string;
  shape?: 'circle' | 'diamond';
}

export interface Panel {
  height: number;
  x: [number, number];
  y: [number, number];
  xTicks: number[];
  yTicks: number[];
  xFmt?: (v: number) => string;
  yFmt?: (v: number) => string;
  xLog?: boolean;
  yLog?: boolean;
  /** Larger values drawn lower (e.g. depth). */
  yInvert?: boolean;
  xLabel?: string;
  yLabel?: string;
  title?: string;
  lines?: Line[];
  markers?: Marker[];
  bands?: { x0: number; x1: number; label?: string }[];
  hbands?: { y0: number; y1: number; label?: string }[];
  notes?: { x: number; y: number; text: string; dx?: number; dy?: number; anchor?: 'start' | 'middle' | 'end'; leader?: boolean }[];
  bars?: { color: string; bins: { x0: number; x1: number; y: number }[] };
  /** Rows of event ticks under the plot: one row per entry. */
  strips?: { label: string; color: string; xs: number[] }[];
}

export interface Chart {
  width: number;
  padRight?: number;
  title: string;
  subtitle?: string;
  legend?: { name: string; color: string; dash?: string; kind?: 'line' | 'bar' | 'dot' }[];
  panels: Panel[];
  footnote?: string;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Rough text width for layout (CJK ≈ 1 em, latin ≈ 0.58 em). */
function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += /[　-鿿＀-￯]/.test(ch) ? size : size * 0.58;
  return w;
}

const fmtDefault = (v: number): string => (Math.abs(v) >= 1000 ? v.toLocaleString('en-US') : String(Math.round(v * 100) / 100));

export function renderChart(c: Chart): string {
  const padL = 70;
  const padR = c.padRight ?? 132;
  const plotW = c.width - padL - padR;
  let y = 30;
  const out: string[] = [];
  out.push(`<text x="28" y="${y + 8}" fill="${INK.primary}" font-size="17" font-weight="600">${esc(c.title)}</text>`);
  y += 30;
  if (c.subtitle) {
    out.push(`<text x="28" y="${y}" fill="${INK.secondary}" font-size="12.5">${esc(c.subtitle)}</text>`);
    y += 24;
  }
  if (c.legend?.length) {
    let lx = 28;
    for (const l of c.legend) {
      if (l.kind === 'bar') out.push(`<rect x="${lx}" y="${y - 9}" width="12" height="12" rx="3" fill="${l.color}"/>`);
      else if (l.kind === 'dot') out.push(`<circle cx="${lx + 6}" cy="${y - 3}" r="4.5" fill="${l.color}"/>`);
      else
        out.push(
          `<line x1="${lx}" y1="${y - 3}" x2="${lx + 18}" y2="${y - 3}" stroke="${l.color}" stroke-width="2.5" stroke-linecap="round"${l.dash ? ` stroke-dasharray="${l.dash}"` : ''}/>`,
        );
      const tx = lx + (l.kind === 'line' || !l.kind ? 26 : 18);
      out.push(`<text x="${tx}" y="${y + 1}" fill="${INK.secondary}" font-size="12">${esc(l.name)}</text>`);
      lx = tx + textWidth(l.name, 12) + 22;
    }
    y += 22;
  }
  y += 8;

  for (const p of c.panels) {
    if (p.title) {
      out.push(`<text x="${padL}" y="${y + 4}" fill="${INK.secondary}" font-size="12" font-weight="600">${esc(p.title)}</text>`);
      y += 16;
    }
    const top = y + 6;
    const h = p.height;
    const sx = (v: number): number => {
      const [a, b] = p.x;
      const t = p.xLog ? (Math.log(v) - Math.log(a)) / (Math.log(b) - Math.log(a)) : (v - a) / (b - a);
      return padL + t * plotW;
    };
    const sy = (v: number): number => {
      const [a, b] = p.y;
      let t = p.yLog ? (Math.log(v) - Math.log(a)) / (Math.log(b) - Math.log(a)) : (v - a) / (b - a);
      if (p.yInvert) t = 1 - t;
      return top + h - t * h;
    };
    const xf = p.xFmt ?? fmtDefault;
    const yf = p.yFmt ?? fmtDefault;
    // Bands behind everything.
    for (const b of p.bands ?? []) {
      out.push(`<rect x="${sx(b.x0)}" y="${top}" width="${sx(b.x1) - sx(b.x0)}" height="${h}" fill="rgba(255,255,255,0.06)"/>`);
      if (b.label) out.push(`<text x="${sx(b.x0) + 6}" y="${top + 14}" fill="${INK.muted}" font-size="11">${esc(b.label)}</text>`);
    }
    for (const b of p.hbands ?? []) {
      const y0 = sy(b.y0);
      const y1 = sy(b.y1);
      out.push(`<rect x="${padL}" y="${Math.min(y0, y1)}" width="${plotW}" height="${Math.abs(y1 - y0)}" fill="rgba(255,255,255,0.06)"/>`);
      if (b.label) out.push(`<text x="${padL + plotW - 6}" y="${Math.min(y0, y1) - 5}" fill="${INK.muted}" font-size="11" text-anchor="end">${esc(b.label)}</text>`);
    }
    // Grid and ticks.
    for (const t of p.yTicks) {
      const yy = sy(t);
      out.push(`<line x1="${padL}" y1="${yy}" x2="${padL + plotW}" y2="${yy}" stroke="${t === 0 ? INK.axis : INK.grid}" stroke-width="1"/>`);
      out.push(`<text x="${padL - 10}" y="${yy + 4}" fill="${INK.muted}" font-size="11" text-anchor="end">${esc(yf(t))}</text>`);
    }
    out.push(`<line x1="${padL}" y1="${top + h}" x2="${padL + plotW}" y2="${top + h}" stroke="${INK.axis}" stroke-width="1"/>`);
    for (const t of p.xTicks) {
      out.push(`<text x="${sx(t)}" y="${top + h + 17}" fill="${INK.muted}" font-size="11" text-anchor="middle">${esc(xf(t))}</text>`);
    }
    if (p.yLabel) {
      out.push(
        `<text transform="translate(${18},${top + h / 2}) rotate(-90)" fill="${INK.muted}" font-size="11.5" text-anchor="middle">${esc(p.yLabel)}</text>`,
      );
    }
    // Bars.
    if (p.bars) {
      for (const b of p.bars.bins) {
        const x0 = sx(b.x0) + 1;
        const x1 = sx(b.x1) - 1;
        const y0 = sy(b.y);
        const base = sy(p.y[0]);
        const hh = Math.max(0, base - y0);
        if (hh <= 0) continue;
        const r = Math.min(4, (x1 - x0) / 2, hh);
        out.push(
          `<path d="M${x0},${base} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x1 - r} Q${x1},${y0} ${x1},${y0 + r} V${base} Z" fill="${p.bars.color}"/>`,
        );
      }
    }
    // Lines.
    const labels: { y: number; text: string; color: string }[] = [];
    for (const l of p.lines ?? []) {
      const d = l.points.map(([a, b], i) => `${i ? 'L' : 'M'}${sx(a).toFixed(1)},${sy(b).toFixed(1)}`).join('');
      out.push(
        `<path d="${d}" fill="none" stroke="${l.color}" stroke-width="${l.width ?? 2}" stroke-linejoin="round" stroke-linecap="round"${l.dash ? ` stroke-dasharray="${l.dash}"` : ''}/>`,
      );
      if (l.label) {
        const last = l.points[l.points.length - 1];
        labels.push({ y: sy(last[1]), text: l.label, color: l.color });
      }
    }
    // Direct labels, nudged apart so they never collide.
    labels.sort((a, b) => a.y - b.y);
    for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 15) labels[i].y = labels[i - 1].y + 15;
    for (const lb of labels) {
      out.push(`<circle cx="${padL + plotW + 10}" cy="${lb.y}" r="3.5" fill="${lb.color}"/>`);
      out.push(`<text x="${padL + plotW + 18}" y="${lb.y + 4}" fill="${INK.secondary}" font-size="11.5">${esc(lb.text)}</text>`);
    }
    // Markers (with a surface ring so overlaps stay legible).
    for (const m of p.markers ?? []) {
      const mx = sx(m.x);
      const my = sy(m.y);
      if (m.shape === 'diamond') out.push(`<path d="M${mx},${my - 6} L${mx + 6},${my} L${mx},${my + 6} L${mx - 6},${my} Z" fill="${m.color}" stroke="${INK.surface}" stroke-width="2"/>`);
      else out.push(`<circle cx="${mx}" cy="${my}" r="4.5" fill="${m.color}" stroke="${INK.surface}" stroke-width="2"/>`);
    }
    // Notes.
    for (const n of p.notes ?? []) {
      const nx = sx(n.x);
      const ny = sy(n.y);
      const tx = nx + (n.dx ?? 0);
      const ty = ny + (n.dy ?? 0);
      if (n.leader) out.push(`<line x1="${nx}" y1="${ny}" x2="${tx}" y2="${ty + (n.dy && n.dy > 0 ? -10 : 4)}" stroke="${INK.muted}" stroke-width="1"/>`);
      out.push(`<text x="${tx}" y="${ty}" fill="${INK.secondary}" font-size="11.5" text-anchor="${n.anchor ?? 'start'}">${esc(n.text)}</text>`);
    }
    y = top + h + (p.xLabel ? 44 : 28);
    if (p.xLabel) out.push(`<text x="${padL + plotW / 2}" y="${top + h + 34}" fill="${INK.muted}" font-size="11.5" text-anchor="middle">${esc(p.xLabel)}</text>`);
    // Event strips: a label above each row, then one tick per event.
    for (const s of p.strips ?? []) {
      y += 16;
      out.push(`<text x="${padL}" y="${y - 12}" fill="${INK.secondary}" font-size="11.5">${esc(s.label)}</text>`);
      out.push(`<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${INK.grid}" stroke-width="1"/>`);
      for (const x of s.xs) out.push(`<rect x="${sx(x) - 1.5}" y="${y - 8}" width="3" height="16" rx="1.5" fill="${s.color}"/>`);
      y += 18;
    }
    y += 10;
  }
  if (c.footnote) {
    out.push(`<text x="28" y="${y + 4}" fill="${INK.muted}" font-size="11">${esc(c.footnote)}</text>`);
    y += 18;
  }
  const H = Math.ceil(y + 12);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${c.width}" height="${H}" viewBox="0 0 ${c.width} ${H}" font-family="${FONT}">`,
    `<rect x="0.5" y="0.5" width="${c.width - 1}" height="${H - 1}" rx="14" fill="${INK.surface}" stroke="${INK.border}"/>`,
    ...out,
    `</svg>`,
  ].join('\n');
}
