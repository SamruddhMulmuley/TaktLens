import { useCallback, useEffect, useRef, useState } from 'react';
import { cloneLine } from './engine/capacity';
import { createHistory, record, redo as redoHistory, undo as undoHistory, type History } from './history';
import { demoLine, demoScenarios } from './engine/demo';
import type { WorkElement } from './engine/balance';
import { defaultTimeStudy, type TimeStudy } from './engine/timestudy';
import type { LineConfig, Scenario, Station } from './engine/types';

export const STORAGE_KEY = 'taktlens.v1';

export interface AppState {
  version: 1;
  line: LineConfig;
  scenarios: Scenario[];
  /** Ordered scenario IDs shown in the improvement path (baseline → step 1 → step 2 ...). */
  path: string[];
}

export function demoState(): AppState {
  return { version: 1, line: demoLine(), scenarios: demoScenarios(), path: ['sc-demo-a', 'sc-demo-b'] };
}

/** JSON turns NaN into null; coerce back to NaN so validation reports it instead of crashing. */
function num(v: unknown): number {
  return typeof v === 'number' ? v : NaN;
}

function sanitizeStudy(t: unknown): TimeStudy | undefined {
  if (!t || typeof t !== 'object') return undefined;
  const x = t as Partial<TimeStudy>;
  const d = defaultTimeStudy();
  return {
    observations: Array.isArray(x.observations)
      ? x.observations.map((o) => ({ value: num(o?.value), excluded: Boolean(o?.excluded), ...(o?.note ? { note: String(o.note) } : {}) }))
      : [],
    ratingPct: typeof x.ratingPct === 'number' ? x.ratingPct : x.ratingPct === null ? NaN : d.ratingPct,
    allowancePct: typeof x.allowancePct === 'number' ? x.allowancePct : x.allowancePct === null ? NaN : d.allowancePct,
    allowanceBasis: x.allowanceBasis === 'shift' ? 'shift' : 'normal',
    confidencePct: x.confidencePct === 90 || x.confidencePct === 99 ? x.confidencePct : 95,
    accuracyPct: typeof x.accuracyPct === 'number' ? x.accuracyPct : x.accuracyPct === null ? NaN : d.accuracyPct,
  };
}

function sanitizeElement(e: Partial<WorkElement>): WorkElement {
  return {
    id: String(e?.id ?? ''),
    name: String(e?.name ?? ''),
    timeSec: num(e?.timeSec),
    type: e?.type === 'VA' || e?.type === 'NVA' ? e.type : 'NNVA',
    predecessors: Array.isArray(e?.predecessors) ? e.predecessors.map(String) : [],
    stationId: typeof e?.stationId === 'string' ? e.stationId : null,
  };
}

function sanitizeStation(s: Partial<Station>): Station {
  const timeStudy = sanitizeStudy(s.timeStudy);
  return {
    id: String(s.id ?? ''),
    name: String(s.name ?? ''),
    cycleTimeSec: num(s.cycleTimeSec),
    resources: num(s.resources ?? 1),
    ...(timeStudy ? { timeStudy } : {}),
    ...(s.reliability && typeof s.reliability === 'object'
      ? { reliability: { mtbfMin: num(s.reliability.mtbfMin), mttrMin: num(s.reliability.mttrMin), scrapPct: num(s.reliability.scrapPct) } }
      : {}),
  };
}

function sanitizeLine(l: Partial<LineConfig>): LineConfig {
  return {
    name: String(l.name ?? ''),
    shiftMinutes: num(l.shiftMinutes),
    breakMinutes: num(l.breakMinutes),
    otherPlannedMinutes: num(l.otherPlannedMinutes),
    demandUnits: num(l.demandUnits),
    cycleTimesIncludeAllowances: Boolean(l.cycleTimesIncludeAllowances),
    stations: Array.isArray(l.stations) ? l.stations.map(sanitizeStation) : [],
    ...(Array.isArray(l.elements) ? { elements: l.elements.map(sanitizeElement) } : {}),
    ...(l.economics && typeof l.economics === 'object'
      ? { economics: { unitMargin: num(l.economics.unitMargin), shiftsPerYear: num(l.economics.shiftsPerYear) } }
      : {}),
  };
}

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return demoState();
    const parsed = JSON.parse(raw);
    if (parsed?.version !== 1) return demoState();
    return {
      version: 1,
      line: sanitizeLine(parsed.line ?? {}),
      scenarios: (parsed.scenarios ?? []).map((s: Scenario) => ({
        ...s,
        baseline: sanitizeLine(s.baseline),
        line: sanitizeLine(s.line),
        ...(s.investment && typeof s.investment === 'object'
          ? { investment: { capex: num(s.investment.capex), costPerShift: num(s.investment.costPerShift) } }
          : { investment: undefined }),
      })),
      path: Array.isArray(parsed.path) ? parsed.path.filter((x: unknown) => typeof x === 'string') : [],
    };
  } catch {
    return demoState();
  }
}

/** Options for a recorded change: a label for the undo toast; a group merges bursts of small edits. */
export interface ChangeOptions {
  label?: string;
  group?: string;
}

export function useAppState() {
  const [hist, setHist] = useState<History<AppState>>(() => createHistory(loadState()));
  const state = hist.present;
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const change = useCallback(
    (fn: (s: AppState) => AppState, { label = 'Edit', group }: ChangeOptions = {}) =>
      setHist((h) => record(h, fn(h.present), { label, group })),
    [],
  );

  /** Small edits merge while typing; pass a label to make a named, separate undo step. */
  const setLine = useCallback(
    (line: LineConfig, opts?: ChangeOptions) =>
      change((s) => ({ ...s, line }), opts?.label ? opts : { label: 'Edit line', group: 'line', ...opts }),
    [change],
  );
  const saveScenario = useCallback(
    (sc: Scenario) =>
      change(
        (s) => {
          const saved = { ...sc, updatedAt: new Date().toISOString(), baseline: cloneLine(sc.baseline), line: cloneLine(sc.line) };
          const exists = s.scenarios.some((x) => x.id === sc.id);
          return { ...s, scenarios: exists ? s.scenarios.map((x) => (x.id === sc.id ? saved : x)) : [...s.scenarios, saved] };
        },
        { label: `Save "${sc.name}"` },
      ),
    [change],
  );
  const deleteScenario = useCallback(
    (id: string, name = 'scenario') =>
      change((s) => ({ ...s, scenarios: s.scenarios.filter((x) => x.id !== id), path: s.path.filter((x) => x !== id) }), {
        label: `Delete "${name}"`,
      }),
    [change],
  );
  const setPath = useCallback(
    (path: string[]) => change((s) => ({ ...s, path }), { label: 'Edit improvement path', group: 'path' }),
    [change],
  );
  const resetToDemo = useCallback(() => change(() => demoState(), { label: 'Reset to demo' }), [change]);

  // Undo/redo read the latest history from a ref so they can return the label synchronously,
  // even when pressed repeatedly before React re-renders.
  const histRef = useRef(hist);
  histRef.current = hist;
  /** Returns the label of the change that was undone/redone, or null if there was nothing to do. */
  const step = useCallback((fn: typeof undoHistory): string | null => {
    const r = fn(histRef.current);
    if (!r) return null;
    histRef.current = r.history;
    setHist(r.history);
    return r.label;
  }, []);
  const undo = useCallback(() => step(undoHistory), [step]);
  const redo = useCallback(() => step(redoHistory), [step]);

  return {
    state,
    setLine,
    saveScenario,
    deleteScenario,
    resetToDemo,
    setPath,
    undo,
    redo,
    canUndo: hist.past.length > 0,
    canRedo: hist.future.length > 0,
    undoLabel: hist.past[hist.past.length - 1]?.label ?? null,
    redoLabel: hist.future[0]?.label ?? null,
  };
}

export function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}
