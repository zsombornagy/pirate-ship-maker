import { describe, expect, it } from 'vitest';
import { History } from '../src/app/history';

describe('History', () => {
  it('undoes and redoes', () => {
    const h = new History({ n: 0 });
    h.push({ n: 1 });
    h.push({ n: 2 });
    h.push({ n: 2 }); // equal: ignored
    expect(h.undo()).toEqual({ n: 1 });
    expect(h.undo()).toEqual({ n: 0 });
    expect(h.undo()).toBeNull();
    expect(h.redo()).toEqual({ n: 1 });
    h.push({ n: 3 });
    expect(h.canRedo).toBe(false);
    expect(h.value).toEqual({ n: 3 });
  });

  it('forgets the oldest steps past its limit', () => {
    const h = new History(0, 2);
    for (let i = 1; i <= 5; i++) h.push(i);
    expect(h.undo()).toBe(4);
    expect(h.undo()).toBe(3);
    expect(h.undo()).toBeNull();
  });
});
