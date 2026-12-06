import {
  CONTROL_SECTIONS,
  DEFAULT_PARAMS,
  type Control,
  type ParamKey,
  type ShipParams,
} from '../params';
import { formatPicks, parsePicks, planFilaments, type FilamentPlan } from '../ship/filaments';

export type ChangeHandler = (key: ParamKey, value: ShipParams[ParamKey], commit: boolean) => void;

interface Binding {
  control: Control;
  row: HTMLElement;
  set(value: unknown): void;
  /** Colour rows: show the filament choice instead of the picker (plan is null outside filament mode). */
  setPlan?(plan: FilamentPlan | null, p: ShipParams): void;
}

/**
 * Builds the control panel from the schema in params.ts.
 * `commit` is false while dragging a slider and true when the edit is done,
 * which is what the undo history listens to.
 */
export class Panel {
  private bindings: Binding[] = [];
  private sections: { el: HTMLElement; controls: Control[] }[] = [];

  constructor(root: HTMLElement, private onChange: ChangeHandler) {
    for (const section of CONTROL_SECTIONS) {
      const details = document.createElement('details');
      details.className = 'section';
      details.open = !!section.open;
      const summary = document.createElement('summary');
      summary.textContent = section.title;
      details.appendChild(summary);
      const body = document.createElement('div');
      body.className = 'section-body';
      details.appendChild(body);
      for (const c of section.controls) {
        const b = this.createControl(c);
        body.appendChild(b.row);
        this.bindings.push(b);
      }
      root.appendChild(details);
      this.sections.push({ el: details, controls: section.controls });
    }
  }

  setParams(p: ShipParams): void {
    const plan = planFilaments(p);
    for (const b of this.bindings) {
      b.set(p[b.control.key]);
      b.row.hidden = b.control.visibleIf ? !b.control.visibleIf(p) : false;
      b.setPlan?.(plan, p);
    }
  }

  private createControl(c: Control): Binding {
    const row = document.createElement('div');
    row.className = `control control-${c.type}`;
    const id = `ctl-${c.key}`;

    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = c.label;
    if (c.hint) label.title = c.hint;

    switch (c.type) {
      case 'range': {
        const value = document.createElement('output');
        value.htmlFor = id;
        const head = document.createElement('div');
        head.className = 'control-head';
        head.append(label, value);
        const input = document.createElement('input');
        input.type = 'range';
        input.id = id;
        input.min = String(c.min);
        input.max = String(c.max);
        input.step = String(c.step);
        const decimals = c.step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(c.step)));
        const show = (v: number) => {
          value.textContent = `${v.toFixed(decimals)}${c.unit ? ` ${c.unit}` : ''}`;
          const pct = ((v - c.min) / (c.max - c.min)) * 100;
          input.style.setProperty('--fill', `${pct}%`);
        };
        input.addEventListener('input', () => {
          show(Number(input.value));
          this.onChange(c.key, Number(input.value) as never, false);
        });
        input.addEventListener('change', () => this.onChange(c.key, Number(input.value) as never, true));
        // Double-click the label to reset to the default.
        label.addEventListener('dblclick', () => {
          const d = DEFAULT_PARAMS[c.key] as number;
          this.onChange(c.key, d as never, true);
        });
        label.title = (c.hint ? c.hint + '\n' : '') + 'Double-click to reset';
        row.append(head, input);
        return {
          control: c,
          row,
          set: (v) => {
            input.value = String(v);
            show(v as number);
          },
        };
      }
      case 'color': {
        const input = document.createElement('input');
        input.type = 'color';
        input.id = id;
        const hex = document.createElement('code');
        input.addEventListener('input', () => {
          hex.textContent = input.value;
          this.onChange(c.key, input.value as never, false);
        });
        input.addEventListener('change', () => this.onChange(c.key, input.value as never, true));
        const swatch = document.createElement('div');
        swatch.className = 'swatch';
        swatch.append(hex, input);
        // In filament mode the row shows which filament this colour prints in.
        const strip = document.createElement('div');
        strip.className = 'filament-strip';
        strip.setAttribute('role', 'radiogroup');
        strip.setAttribute('aria-label', `${c.label} filament`);
        strip.hidden = true;
        row.append(label, swatch, strip);
        return {
          control: c,
          row,
          set: (v) => {
            input.value = v as string;
            hex.textContent = v as string;
          },
          setPlan: (plan, p) => {
            const slot = plan?.slot[c.key];
            const isShipColor = plan !== null && !c.key.startsWith('filament');
            swatch.hidden = isShipColor;
            strip.hidden = slot === undefined;
            if (isShipColor && slot === undefined) row.hidden = true; // not printed (e.g. sail emblem)
            if (!plan || slot === undefined) return;
            const picked = !!plan.picked[c.key];
            strip.replaceChildren(
              ...plan.palette.map((color, i) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'filament-chip';
                btn.style.setProperty('--chip', color);
                btn.textContent = String(i + 1);
                btn.setAttribute('role', 'radio');
                btn.setAttribute('aria-checked', String(i === slot));
                if (i === slot) btn.dataset.state = picked ? 'picked' : 'auto';
                btn.title =
                  i === slot
                    ? picked
                      ? `Filament ${i + 1} (your choice). Click again for automatic.`
                      : `Filament ${i + 1} (chosen automatically). Click to keep it.`
                    : `Print ${c.label.toLowerCase()} with filament ${i + 1}`;
                btn.addEventListener('click', () => {
                  const picks = parsePicks(p.filamentPicks);
                  if (i === slot && picked) delete picks[c.key];
                  else picks[c.key] = i + 1;
                  this.onChange('filamentPicks', formatPicks(picks) as never, true);
                });
                return btn;
              }),
            );
          },
        };
      }
      case 'toggle': {
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.id = id;
        input.className = 'switch';
        input.addEventListener('change', () => this.onChange(c.key, input.checked as never, true));
        row.append(label, input);
        return { control: c, row, set: (v) => (input.checked = v as boolean) };
      }
      case 'select': {
        const group = document.createElement('div');
        group.className = 'segmented';
        group.setAttribute('role', 'radiogroup');
        group.setAttribute('aria-label', c.label);
        const buttons = c.options.map((o) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = o.label;
          btn.setAttribute('role', 'radio');
          btn.addEventListener('click', () => this.onChange(c.key, o.value as never, true));
          group.appendChild(btn);
          return { btn, value: o.value };
        });
        const lbl = document.createElement('span');
        lbl.className = 'label';
        lbl.textContent = c.label;
        row.append(lbl, group);
        return {
          control: c,
          row,
          set: (v) => {
            for (const b of buttons) b.btn.setAttribute('aria-checked', String(b.value === v));
          },
        };
      }
    }
  }
}
