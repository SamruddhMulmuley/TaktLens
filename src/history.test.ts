import { describe, expect, it } from 'vitest';
import { createHistory, HISTORY_LIMIT, MERGE_MS, record, redo, undo } from './history';

describe('undo history', () => {
  it('undoes and redoes named actions one step at a time', () => {
    let h = createHistory(1);
    h = record(h, 2, { label: 'Apply balance', now: 0 });
    h = record(h, 3, { label: 'Delete scenario', now: 10 });
    const u1 = undo(h)!;
    expect(u1.label).toBe('Delete scenario');
    expect(u1.history.present).toBe(2);
    const u2 = undo(u1.history)!;
    expect(u2.label).toBe('Apply balance');
    expect(u2.history.present).toBe(1);
    expect(undo(u2.history)).toBeNull();
    const r = redo(u2.history)!;
    expect(r.label).toBe('Apply balance');
    expect(r.history.present).toBe(2);
    expect(redo(redo(r.history)!.history)).toBeNull();
  });

  it('merges a burst of edits in the same group into one step', () => {
    let h = createHistory('');
    h = record(h, '8', { label: 'Edit line', group: 'line', now: 0 });
    h = record(h, '84', { label: 'Edit line', group: 'line', now: 200 });
    h = record(h, '840', { label: 'Edit line', group: 'line', now: 400 });
    expect(h.past).toHaveLength(1);
    expect(undo(h)!.history.present).toBe('');
  });

  it('starts a new step after a pause, a different group, or a named action', () => {
    let h = createHistory(0);
    h = record(h, 1, { label: 'Edit line', group: 'line', now: 0 });
    h = record(h, 2, { label: 'Edit line', group: 'line', now: MERGE_MS + 1 });
    h = record(h, 3, { label: 'Edit path', group: 'path', now: MERGE_MS + 2 });
    h = record(h, 4, { label: 'Reset', now: MERGE_MS + 3 });
    h = record(h, 5, { label: 'Edit line', group: 'line', now: MERGE_MS + 4 });
    expect(h.past.map((e) => e.state)).toEqual([0, 1, 2, 3, 4]);
  });

  it('never merges into a step that was undone', () => {
    let h = createHistory(0);
    h = record(h, 1, { label: 'Edit line', group: 'line', now: 0 });
    h = undo(h)!.history;
    h = record(h, 2, { label: 'Edit line', group: 'line', now: 100 });
    expect(h.past.map((e) => e.state)).toEqual([0]);
    expect(h.future).toEqual([]);
  });

  it('a new change clears the redo stack', () => {
    let h = createHistory(0);
    h = record(h, 1, { label: 'A', now: 0 });
    h = undo(h)!.history;
    h = record(h, 2, { label: 'B', now: 5 });
    expect(redo(h)).toBeNull();
  });

  it('ignores no-op changes and caps its length', () => {
    let h = createHistory(0);
    expect(record(h, 0, { label: 'x' })).toBe(h);
    for (let i = 1; i <= HISTORY_LIMIT + 20; i++) h = record(h, i, { label: 'x', now: i });
    expect(h.past).toHaveLength(HISTORY_LIMIT);
  });
});
