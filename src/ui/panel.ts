import { SECTIONS, type ChoiceControl, type ColorControl, type Control, type RangeControl, type ToggleControl } from '../params/controls';
import { formatPicks, parsePicks } from '../params/filamentPicks';
import { DEFAULT_PARAMS, FILAMENT_KEYS, type ColorKey, type HexColor, type ParamKey, type ShipParams } from '../params/shipParams';
import { planFilaments, type FilamentPlan } from '../ship/filaments';

/**
 * `commit` is false while a slider is being dragged and true when the edit is
 * done, which is what the undo history listens to.
 */
export type ChangeHandler = <K extends ParamKey>(key: K, value: ShipParams[K], commit: boolean) => void;

interface Binding {
  control: Control;
  row: HTMLElement;
  /** Show the current parameters. */
  update(p: ShipParams, plan: FilamentPlan | null): void;
}

/** The control panel, built from the schema in params/controls.ts. */
export class Panel {
  private bindings: Binding[] = [];

  constructor(root: HTMLElement, private onChange: ChangeHandler) {
    for (const section of SECTIONS) {
      const details = el('details', 'section');
      details.open = !!section.open;
      const summary = el('summary');
      summary.textContent = section.title;
      const body = el('div', 'section-body');
      details.append(summary, body);
      for (const c of section.controls) {
        const b = this.bind(c);
        body.appendChild(b.row);
        this.bindings.push(b);
      }
      root.appendChild(details);
    }
  }

  setParams(p: ShipParams): void {
    const plan = planFilaments(p);
    for (const b of this.bindings) {
      b.row.hidden = b.control.visibleIf ? !b.control.visibleIf(p) : false;
      b.update(p, plan);
    }
  }

  private bind(c: Control): Binding {
    switch (c.type) {
      case 'range':
        return this.range(c);
      case 'color':
        return this.color(c);
      case 'toggle':
        return this.toggle(c);
      case 'choice':
        return this.choice(c);
    }
  }

  private range(c: RangeControl): Binding {
    const { row, label, id } = controlRow(c);
    const value = el('output');
    value.htmlFor = id;
    const head = el('div', 'control-head');
    head.append(label, value);
    const input = el('input');
    Object.assign(input, { type: 'range', id, min: String(c.min), max: String(c.max), step: String(c.step) });
    const decimals = c.step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(c.step)));
    const show = (v: number) => {
      value.textContent = `${v.toFixed(decimals)}${c.unit ? ` ${c.unit}` : ''}`;
      input.style.setProperty('--fill', `${((v - c.min) / (c.max - c.min)) * 100}%`);
    };
    input.addEventListener('input', () => {
      show(Number(input.value));
      this.onChange(c.key, Number(input.value), false);
    });
    input.addEventListener('change', () => this.onChange(c.key, Number(input.value), true));
    // Double-click the label to reset to the default.
    label.addEventListener('dblclick', () => this.onChange(c.key, DEFAULT_PARAMS[c.key], true));
    label.title = (c.hint ? c.hint + '\n' : '') + 'Double-click to reset';
    row.append(head, input);
    return {
      control: c,
      row,
      update: (p) => {
        input.value = String(p[c.key]);
        show(p[c.key]);
      },
    };
  }

  private toggle(c: ToggleControl): Binding {
    const { row, label, id } = controlRow(c);
    const input = el('input', 'switch');
    Object.assign(input, { type: 'checkbox', id });
    input.addEventListener('change', () => this.onChange(c.key, input.checked, true));
    row.append(label, input);
    return { control: c, row, update: (p) => (input.checked = p[c.key]) };
  }

  private choice(c: ChoiceControl): Binding {
    const { row } = controlRow(c);
    const group = el('div', 'segmented');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', c.label);
    const buttons = c.options.map((o) => {
      const btn = el('button');
      btn.type = 'button';
      btn.textContent = o.label;
      btn.setAttribute('role', 'radio');
      btn.addEventListener('click', () => this.onChange(c.key, o.value, true));
      group.appendChild(btn);
      return { btn, value: o.value };
    });
    const label = el('span', 'label');
    label.textContent = c.label;
    row.append(label, group);
    return {
      control: c,
      row,
      update: (p) => {
        for (const b of buttons) b.btn.setAttribute('aria-checked', String(b.value === p[c.key]));
      },
    };
  }

  /**
   * A colour picker. With a filament palette, the ship's colour rows show
   * which filament the colour prints in instead, and let you pick another.
   */
  private color(c: ColorControl): Binding {
    const { row, label, id } = controlRow(c);
    const input = el('input');
    Object.assign(input, { type: 'color', id });
    const hex = el('code');
    input.addEventListener('input', () => {
      hex.textContent = input.value;
      this.onChange(c.key, input.value as HexColor, false);
    });
    input.addEventListener('change', () => this.onChange(c.key, input.value as HexColor, true));
    const swatch = el('div', 'swatch');
    swatch.append(hex, input);
    const strip = el('div', 'filament-strip');
    strip.setAttribute('role', 'radiogroup');
    strip.setAttribute('aria-label', `${c.label} filament`);
    strip.hidden = true;
    row.append(label, swatch, strip);
    const isFilamentSlot = (FILAMENT_KEYS as readonly ColorKey[]).includes(c.key);
    return {
      control: c,
      row,
      update: (p, plan) => {
        input.value = p[c.key];
        hex.textContent = p[c.key];
        const slot = plan?.slot[c.key];
        const isShipColor = plan !== null && !isFilamentSlot;
        swatch.hidden = isShipColor;
        strip.hidden = slot === undefined;
        if (isShipColor && slot === undefined) row.hidden = true; // not printed (e.g. the sail emblem)
        if (!plan || slot === undefined) return;
        strip.replaceChildren(...plan.palette.map((color, i) => this.filamentChip(c, p, color, i, slot, !!plan.picked[c.key])));
      },
    };
  }

  private filamentChip(c: ColorControl, p: ShipParams, color: string, i: number, slot: number, picked: boolean): HTMLButtonElement {
    const btn = el('button', 'filament-chip');
    btn.type = 'button';
    btn.style.setProperty('--chip', color);
    btn.textContent = String(i + 1);
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(i === slot));
    if (i === slot) btn.dataset.state = picked ? 'picked' : 'auto';
    btn.title =
      i !== slot
        ? `Print ${c.label.toLowerCase()} with filament ${i + 1}`
        : picked
          ? `Filament ${i + 1} (your choice). Click again for automatic.`
          : `Filament ${i + 1} (chosen automatically). Click to keep it.`;
    btn.addEventListener('click', () => {
      const picks = parsePicks(p.filamentPicks);
      if (i === slot && picked) delete picks[c.key];
      else picks[c.key] = i + 1;
      this.onChange('filamentPicks', formatPicks(picks), true);
    });
    return btn;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  return e;
}

function controlRow(c: Control) {
  const row = el('div', `control control-${c.type}`);
  const id = `ctl-${c.key}`;
  const label = el('label');
  label.htmlFor = id;
  label.textContent = c.label;
  if (c.hint) label.title = c.hint;
  return { row, label, id };
}
