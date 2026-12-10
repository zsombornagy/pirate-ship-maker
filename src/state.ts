import { DEFAULT_PARAMS, type ShipParams } from './params/shipParams';
import { sanitizeParams } from './params/sanitize';

/**
 * Ships are shared as a compact diff against the defaults, base64url-encoded
 * into the URL hash: #ship=eyJsZW5ndGgiOjQyfQ
 */

export function encodeShip(p: ShipParams): string {
  const diff: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) {
    if (DEFAULT_PARAMS[k as keyof ShipParams] !== v) diff[k] = v;
  }
  const json = JSON.stringify(diff);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeShip(code: string): ShipParams | null {
  try {
    const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return sanitizeParams(parsed);
  } catch {
    return null;
  }
}

export function readShipFromHash(hash: string): ShipParams | null {
  const m = /(?:^#|&)ship=([A-Za-z0-9_-]*)/.exec(hash);
  return m ? decodeShip(m[1]) : null;
}

/** Simple undo/redo stack of parameter snapshots. */
export class History {
  private past: ShipParams[] = [];
  private future: ShipParams[] = [];

  constructor(private current: ShipParams, private limit = 100) {}

  get value(): ShipParams {
    return this.current;
  }

  push(next: ShipParams): void {
    if (JSON.stringify(next) === JSON.stringify(this.current)) return;
    this.past.push(this.current);
    if (this.past.length > this.limit) this.past.shift();
    this.current = next;
    this.future = [];
  }

  undo(): ShipParams | null {
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push(this.current);
    this.current = prev;
    return prev;
  }

  redo(): ShipParams | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(this.current);
    this.current = next;
    return next;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }
}
