import type { Strings } from './i18n.ts';

export type Control =
  | { kind: 'toggle'; label: keyof Strings; get: () => boolean; set: (v: boolean) => void; hotkey?: string; note?: keyof Strings }
  | {
      kind: 'slider';
      label: keyof Strings;
      min: number;
      max: number;
      step: number;
      get: () => number;
      set: (v: number) => void;
      fmt?: (v: number) => string;
      unit?: string;
    }
  | { kind: 'segment'; label: keyof Strings; options: { value: string; label: keyof Strings }[]; get: () => string; set: (v: string) => void }
  | { kind: 'buttons'; items: { label: keyof Strings; onClick: () => void; hotkey?: string; primary?: boolean }[] }
  | { kind: 'stats' };

export interface Section {
  id: string;
  title: keyof Strings;
  open: boolean;
  controls: () => Control[];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A small declarative control panel: sections of toggles, sliders, segments and buttons. */
export class Panel {
  readonly root: HTMLElement;
  private readonly body: HTMLElement;
  private readonly titleEl: HTMLElement;
  private refreshers: (() => void)[] = [];
  statsEl: HTMLElement | null = null;
  private openState = new Map<string, boolean>();
  private readonly sections: Section[];
  private readonly strings: () => Strings;

  constructor(root: HTMLElement, sections: Section[], strings: () => Strings, onClose: () => void) {
    this.sections = sections;
    this.strings = strings;
    this.root = root;
    root.innerHTML = '';
    const head = el('div', 'panel-head');
    this.titleEl = el('h2', '', '');
    const close = el('button', 'icon-btn', '×');
    close.setAttribute('aria-label', 'close');
    close.addEventListener('click', onClose);
    head.append(this.titleEl, close);
    this.body = el('div', 'panel-body');
    root.append(head, this.body);
    for (const s of sections) this.openState.set(s.id, s.open);
    this.build();
  }

  /** Rebuild everything (language change, rule tab change). */
  build(): void {
    const S = this.strings();
    this.titleEl.textContent = S.panel;
    this.body.innerHTML = '';
    this.refreshers = [];
    this.statsEl = null;
    for (const sec of this.sections) {
      const det = el('details', 'section');
      det.open = this.openState.get(sec.id) ?? sec.open;
      det.addEventListener('toggle', () => this.openState.set(sec.id, det.open));
      det.append(el('summary', '', S[sec.title] as string));
      const box = el('div', 'section-body');
      for (const c of sec.controls()) box.append(this.control(c, S));
      det.append(box);
      this.body.append(det);
    }
  }

  /** Re-read every control's value (after state changed elsewhere). */
  refresh(): void {
    for (const r of this.refreshers) r();
  }

  private control(c: Control, S: Strings): HTMLElement {
    switch (c.kind) {
      case 'toggle': {
        const row = el('label', 'row toggle');
        const input = el('input');
        input.type = 'checkbox';
        input.checked = c.get();
        input.addEventListener('change', () => c.set(input.checked));
        const text = el('span', 'text', S[c.label] as string);
        row.append(input, el('span', 'switch'), text);
        if (c.hotkey) row.append(el('kbd', '', c.hotkey));
        if (c.note) {
          row.title = S[c.note] as string;
          row.classList.add('has-note');
        }
        this.refreshers.push(() => {
          input.checked = c.get();
        });
        return row;
      }
      case 'slider': {
        const row = el('label', 'row slider');
        const top = el('div', 'slider-top');
        const out = el('output');
        const fmt = c.fmt ?? ((v: number): string => (c.step >= 1 ? String(Math.round(v)) : v.toFixed(c.step < 0.1 ? 2 : 1)));
        const input = el('input');
        input.type = 'range';
        input.min = String(c.min);
        input.max = String(c.max);
        input.step = String(c.step);
        input.value = String(c.get());
        const show = (): void => {
          out.textContent = fmt(Number(input.value)) + (c.unit ?? '');
        };
        show();
        input.addEventListener('input', () => {
          c.set(Number(input.value));
          show();
        });
        top.append(el('span', 'text', S[c.label] as string), out);
        row.append(top, input);
        this.refreshers.push(() => {
          input.value = String(c.get());
          show();
        });
        return row;
      }
      case 'segment': {
        const row = el('div', 'row segment');
        row.append(el('span', 'text', S[c.label] as string));
        const seg = el('div', 'seg');
        const buttons: HTMLButtonElement[] = [];
        for (const o of c.options) {
          const b = el('button', '', S[o.label] as string);
          b.type = 'button';
          b.addEventListener('click', () => {
            c.set(o.value);
            sync();
          });
          buttons.push(b);
          seg.append(b);
        }
        const sync = (): void => {
          c.options.forEach((o, i) => buttons[i].setAttribute('aria-pressed', String(c.get() === o.value)));
        };
        sync();
        row.append(seg);
        this.refreshers.push(sync);
        return row;
      }
      case 'buttons': {
        const row = el('div', 'row buttons');
        for (const it of c.items) {
          const b = el('button', it.primary ? 'btn primary' : 'btn', S[it.label] as string);
          b.type = 'button';
          if (it.hotkey) b.append(el('kbd', '', it.hotkey));
          b.addEventListener('click', it.onClick);
          row.append(b);
        }
        return row;
      }
      case 'stats': {
        const box = el('dl', 'stats');
        this.statsEl = box;
        return box;
      }
    }
  }
}
