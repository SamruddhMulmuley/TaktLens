/**
 * Undo/redo history over immutable snapshots. Pure functions, so they are unit-tested on their own.
 *
 * Small edits that arrive in a burst (typing a number, dragging a slider) share one `group` and are
 * merged into a single undo step if they land within `MERGE_MS` of each other. Named actions
 * (apply balance, delete scenario, reset) pass no group and always get their own step.
 */

export const MERGE_MS = 1000;
export const HISTORY_LIMIT = 100;

export interface Entry<T> {
  state: T;
  /** What the change that produced the *next* state did, e.g. "Apply balance". */
  label: string;
}

export interface History<T> {
  past: Entry<T>[];
  present: T;
  future: Entry<T>[];
  /** Group and time of the last recorded change, for merging bursts. */
  lastGroup: string | null;
  lastAt: number;
}

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], lastGroup: null, lastAt: 0 };
}

export interface RecordOptions {
  label: string;
  /** Changes with the same group within MERGE_MS are merged into one undo step. */
  group?: string;
  now?: number;
}

export function record<T>(h: History<T>, next: T, { label, group, now = Date.now() }: RecordOptions): History<T> {
  if (next === h.present) return h;
  const merge = group !== undefined && group === h.lastGroup && now - h.lastAt < MERGE_MS && h.past.length > 0;
  if (merge) return { ...h, present: next, future: [], lastAt: now };
  const past = [...h.past, { state: h.present, label }].slice(-HISTORY_LIMIT);
  return { past, present: next, future: [], lastGroup: group ?? null, lastAt: now };
}

export function undo<T>(h: History<T>): { history: History<T>; label: string } | null {
  const prev = h.past[h.past.length - 1];
  if (!prev) return null;
  return {
    history: {
      past: h.past.slice(0, -1),
      present: prev.state,
      future: [{ state: h.present, label: prev.label }, ...h.future],
      lastGroup: null,
      lastAt: 0,
    },
    label: prev.label,
  };
}

export function redo<T>(h: History<T>): { history: History<T>; label: string } | null {
  const next = h.future[0];
  if (!next) return null;
  return {
    history: {
      past: [...h.past, { state: h.present, label: next.label }],
      present: next.state,
      future: h.future.slice(1),
      lastGroup: null,
      lastAt: 0,
    },
    label: next.label,
  };
}
