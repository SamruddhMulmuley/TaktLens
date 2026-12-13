/**
 * Line balancing over work elements with precedence constraints. Pure functions, no UI.
 *
 *   Theoretical minimum stations  N_min = ⌈Σt ÷ C⌉
 *   Balance efficiency            E = Σt ÷ (N × max station time)
 *   Balance delay                 D = 1 − E
 *   Smoothness index              SI = √Σ(max station time − station time)²
 *   Ranked positional weight      RPW(i) = t(i) + Σ t(all successors of i)
 */
import type { LineConfig, Station } from './types';

export type WorkType = 'VA' | 'NNVA' | 'NVA';
export const WORK_TYPES: { id: WorkType; label: string; long: string }[] = [
  { id: 'VA', label: 'Value-added', long: 'Changes the product in a way the customer pays for' },
  { id: 'NNVA', label: 'Necessary non-value-added', long: 'Required today (handling, testing) but adds no value' },
  { id: 'NVA', label: 'Non-value-added (waste)', long: 'Waiting, searching, walking: candidates to eliminate' },
];

export interface WorkElement {
  /** Short stable code, e.g. "E7". */
  id: string;
  name: string;
  /** Single-operator time, seconds. */
  timeSec: number;
  type: WorkType;
  /** IDs of elements that must be finished first. */
  predecessors: string[];
  /** Station the element is assigned to, or null when unassigned. */
  stationId: string | null;
}

export interface BalanceIssue {
  elementId?: string;
  message: string;
}

const EPS = 1e-9;

/** Structural checks: IDs, times, predecessor references, and cycles in the precedence graph. */
export function validateElements(elements: WorkElement[]): BalanceIssue[] {
  const issues: BalanceIssue[] = [];
  const ids = new Set<string>();
  for (const e of elements) {
    if (!e.id.trim()) issues.push({ message: `"${e.name || 'An element'}" needs an ID.` });
    else if (ids.has(e.id)) issues.push({ elementId: e.id, message: `ID ${e.id} is used more than once.` });
    ids.add(e.id);
    if (!(e.timeSec > 0)) issues.push({ elementId: e.id, message: `${e.id}: time must be greater than 0 seconds.` });
  }
  for (const e of elements) {
    for (const p of e.predecessors) {
      if (p === e.id) issues.push({ elementId: e.id, message: `${e.id} can't depend on itself.` });
      else if (!ids.has(p)) issues.push({ elementId: e.id, message: `${e.id} depends on ${p}, which doesn't exist.` });
    }
  }
  const cycle = findCycle(elements);
  if (cycle) issues.push({ message: `Precedence loop: ${cycle.join(' → ')}. Remove one of these dependencies.` });
  return issues;
}

/** Returns one dependency loop (e.g. ["E1","E2","E1"]) or null. */
export function findCycle(elements: WorkElement[]): string[] | null {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const visit = (id: string): string[] | null => {
    if (state.get(id) === 'done') return null;
    if (state.get(id) === 'visiting') return [...stack.slice(stack.indexOf(id)), id];
    state.set(id, 'visiting');
    stack.push(id);
    for (const p of byId.get(id)?.predecessors ?? []) {
      if (p === id || !byId.has(p)) continue;
      const c = visit(p);
      if (c) return c;
    }
    stack.pop();
    state.set(id, 'done');
    return null;
  };
  for (const e of elements) {
    const c = visit(e.id);
    if (c) return c.reverse();
  }
  return null;
}

/** Assignment problems: unassigned elements, unknown stations, and work done before its predecessors. */
export function assignmentIssues(elements: WorkElement[], stations: Station[]): BalanceIssue[] {
  const pos = new Map(stations.map((s, i) => [s.id, i]));
  const byId = new Map(elements.map((e) => [e.id, e]));
  const nameAt = (i: number) => stations[i]?.name ?? `station ${i + 1}`;
  const issues: BalanceIssue[] = [];
  const unassigned = elements.filter((e) => e.stationId === null);
  if (unassigned.length)
    issues.push({
      message: `${unassigned.length} element${unassigned.length > 1 ? 's are' : ' is'} not assigned: ${unassigned.map((e) => e.id).join(', ')}.`,
    });
  for (const e of elements) {
    if (e.stationId === null) continue;
    const at = pos.get(e.stationId);
    if (at === undefined) {
      issues.push({ elementId: e.id, message: `${e.id} is assigned to a station that no longer exists.` });
      continue;
    }
    for (const p of e.predecessors) {
      const pred = byId.get(p);
      const pAt = pred?.stationId !== null && pred?.stationId !== undefined ? pos.get(pred.stationId) : undefined;
      if (pred && pAt !== undefined && pAt > at)
        issues.push({
          elementId: e.id,
          message: `${e.id} (${nameAt(at)}) needs ${p} first, but ${p} is at a later station (${nameAt(pAt)}).`,
        });
    }
  }
  return issues;
}

export interface StationLoad {
  stationId: string;
  name: string;
  /** Elements in a valid order for this station. */
  elements: WorkElement[];
  workSec: number;
  byType: Record<WorkType, number>;
}

/** Work content per station (in line order). Elements within a station are listed in precedence order. */
export function stationLoads(elements: WorkElement[], stations: Pick<Station, 'id' | 'name'>[]): StationLoad[] {
  const order = topoOrder(elements);
  return stations.map((s) => {
    const els = order.filter((e) => e.stationId === s.id);
    const byType: Record<WorkType, number> = { VA: 0, NNVA: 0, NVA: 0 };
    for (const e of els) byType[e.type] += e.timeSec;
    return { stationId: s.id, name: s.name, elements: els, workSec: els.reduce((a, e) => a + e.timeSec, 0), byType };
  });
}

/** Elements sorted so every predecessor comes first (stable by input order). Elements in loops are appended. */
export function topoOrder(elements: WorkElement[]): WorkElement[] {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const done = new Set<string>();
  const out: WorkElement[] = [];
  const visiting = new Set<string>();
  const visit = (e: WorkElement) => {
    if (done.has(e.id) || visiting.has(e.id)) return;
    visiting.add(e.id);
    for (const p of e.predecessors) {
      const pe = byId.get(p);
      if (pe) visit(pe);
    }
    visiting.delete(e.id);
    done.add(e.id);
    out.push(e);
  };
  elements.forEach(visit);
  return out;
}

export interface BalanceMetrics {
  totalWorkSec: number;
  /** Cycle-time limit used for N_min (usually takt). */
  cycleLimitSec: number;
  minStations: number;
  stationsUsed: number;
  maxStationSec: number;
  efficiency: number;
  balanceDelay: number;
  smoothnessIndex: number;
  byType: Record<WorkType, number>;
}

/** Metrics over stations that have work assigned. */
export function balanceMetrics(loads: StationLoad[], cycleLimitSec: number): BalanceMetrics | null {
  const used = loads.filter((l) => l.workSec > 0);
  if (used.length === 0 || !(cycleLimitSec > 0)) return null;
  const totalWorkSec = used.reduce((a, l) => a + l.workSec, 0);
  const maxStationSec = Math.max(...used.map((l) => l.workSec));
  const efficiency = totalWorkSec / (used.length * maxStationSec);
  const byType: Record<WorkType, number> = { VA: 0, NNVA: 0, NVA: 0 };
  for (const l of used) for (const t of ['VA', 'NNVA', 'NVA'] as WorkType[]) byType[t] += l.byType[t];
  return {
    totalWorkSec,
    cycleLimitSec,
    minStations: Math.ceil(totalWorkSec / cycleLimitSec - EPS),
    stationsUsed: used.length,
    maxStationSec,
    efficiency,
    balanceDelay: 1 - efficiency,
    smoothnessIndex: Math.sqrt(used.reduce((a, l) => a + (maxStationSec - l.workSec) ** 2, 0)),
    byType,
  };
}

/** RPW(i) = own time + time of every element that (transitively) depends on it. */
export function positionalWeights(elements: WorkElement[]): Record<string, number> {
  const successors = new Map<string, string[]>(elements.map((e) => [e.id, []]));
  for (const e of elements) for (const p of e.predecessors) successors.get(p)?.push(e.id);
  const time = new Map(elements.map((e) => [e.id, e.timeSec]));
  const weights: Record<string, number> = {};
  for (const e of elements) {
    const seen = new Set<string>();
    const queue = [...(successors.get(e.id) ?? [])];
    while (queue.length) {
      const id = queue.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      queue.push(...(successors.get(id) ?? []));
    }
    weights[e.id] = e.timeSec + [...seen].reduce((a, id) => a + (time.get(id) ?? 0), 0);
  }
  return weights;
}

export type BalanceResult =
  { ok: true; stations: string[][]; weights: Record<string, number> } | { ok: false; error: string; weights: Record<string, number> };

/**
 * Ranked-positional-weight heuristic (Helgeson & Birnie). Opens one station at a time and fills it
 * with the highest-weight element whose predecessors are already placed and that fits the
 * remaining time. Ties go to the longer element, then input order.
 */
export function rpwBalance(elements: WorkElement[], cycleLimitSec: number): BalanceResult {
  const weights = positionalWeights(elements);
  const structural = validateElements(elements);
  if (structural.length) return { ok: false, error: structural[0].message, weights };
  if (!(cycleLimitSec > 0)) return { ok: false, error: 'The cycle-time limit must be greater than 0.', weights };
  const tooLong = elements.filter((e) => e.timeSec > cycleLimitSec + EPS);
  if (tooLong.length)
    return {
      ok: false,
      error: `${tooLong.map((e) => `${e.id} (${e.timeSec} s)`).join(', ')} ${tooLong.length > 1 ? 'are' : 'is'} longer than the ${round1(cycleLimitSec)} s limit. Split ${tooLong.length > 1 ? 'them' : 'it'} into smaller elements or add a parallel resource.`,
      weights,
    };

  const index = new Map(elements.map((e, i) => [e.id, i]));
  const ranked = [...elements].sort(
    (a, b) => weights[b.id] - weights[a.id] || b.timeSec - a.timeSec || index.get(a.id)! - index.get(b.id)!,
  );
  const placed = new Set<string>();
  const stations: string[][] = [];
  while (placed.size < elements.length) {
    const current: string[] = [];
    let idle = cycleLimitSec;
    for (;;) {
      const next = ranked.find((e) => !placed.has(e.id) && e.timeSec <= idle + EPS && e.predecessors.every((p) => placed.has(p)));
      if (!next) break;
      current.push(next.id);
      placed.add(next.id);
      idle -= next.timeSec;
    }
    stations.push(current);
  }
  return { ok: true, stations, weights };
}

const round1 = (v: number) => Math.round(v * 10) / 10;

export interface BalanceApplication {
  line: LineConfig;
  added: string[];
  removed: string[];
  cycleChanges: { name: string; from: number | null; to: number }[];
}

/**
 * Apply a station-by-station assignment to the line. Station k reuses the line's k-th station
 * (keeping its ID, name, resources and time study); extra stations are added, surplus stations
 * removed. Each station's cycle time becomes its work content.
 */
export function applyAssignment(line: LineConfig, assignment: string[][]): BalanceApplication {
  const elements = line.elements ?? [];
  const time = new Map(elements.map((e) => [e.id, e.timeSec]));
  const stations: Station[] = assignment.map((ids, k) => {
    const work = round1(ids.reduce((a, id) => a + (time.get(id) ?? 0), 0));
    const existing = line.stations[k];
    return existing
      ? { ...existing, cycleTimeSec: work }
      : { id: `st-bal-${k + 1}`, name: `Station ${k + 1}`, cycleTimeSec: work, resources: 1 };
  });
  // Ensure IDs of new stations don't collide with existing ones.
  const taken = new Set(line.stations.map((s) => s.id));
  for (const s of stations.slice(line.stations.length)) {
    let n = 1;
    const base = s.id;
    while (taken.has(s.id)) s.id = `${base}-${n++}`;
    taken.add(s.id);
  }
  const stationOf = new Map<string, string>();
  assignment.forEach((ids, k) => ids.forEach((id) => stationOf.set(id, stations[k].id)));
  return {
    line: { ...line, stations, elements: elements.map((e) => ({ ...e, stationId: stationOf.get(e.id) ?? null })) },
    added: stations.slice(line.stations.length).map((s) => s.name),
    removed: line.stations.slice(assignment.length).map((s) => s.name),
    cycleChanges: stations
      .map((s, k) => ({ name: s.name, from: line.stations[k]?.cycleTimeSec ?? null, to: s.cycleTimeSec }))
      .filter((c) => c.from !== c.to),
  };
}

/** The current assignment as station → element IDs, in line order. */
export function currentAssignment(line: LineConfig): string[][] {
  const loads = stationLoads(line.elements ?? [], line.stations);
  return loads.map((l) => l.elements.map((e) => e.id));
}

/** Next free element code: E1, E2, ... */
export function nextElementId(elements: WorkElement[]): string {
  let n = elements.length + 1;
  const ids = new Set(elements.map((e) => e.id));
  while (ids.has(`E${n}`)) n++;
  return `E${n}`;
}

/**
 * Why moving an element to a station would break precedence, or null if the move is allowed.
 * Only problems the move creates are reported, not ones the line already has.
 */
export function moveViolation(elements: WorkElement[], stations: Station[], elementId: string, toStationId: string): string | null {
  const before = new Set(assignmentIssues(elements, stations).map((i) => i.message));
  const moved = elements.map((e) => (e.id === elementId ? { ...e, stationId: toStationId } : e));
  const created = assignmentIssues(moved, stations).filter((i) => !before.has(i.message));
  return created[0]?.message ?? null;
}

/**
 * Move one element to another station. A station whose cycle time equalled its work content before
 * the move is kept in sync (so capacity responds at once); other cycle times are left alone.
 */
export function moveElement(line: LineConfig, elementId: string, toStationId: string): LineConfig {
  const elements = line.elements ?? [];
  const el = elements.find((e) => e.id === elementId);
  if (!el || el.stationId === toStationId) return line;
  const work = (els: WorkElement[], sid: string) => round1(els.filter((e) => e.stationId === sid).reduce((a, e) => a + e.timeSec, 0));
  const moved = elements.map((e) => (e.id === elementId ? { ...e, stationId: toStationId } : e));
  const touched = new Set([el.stationId, toStationId]);
  return {
    ...line,
    elements: moved,
    stations: line.stations.map((s) => {
      if (!touched.has(s.id) || Math.abs(s.cycleTimeSec - work(elements, s.id)) > 1e-9) return s;
      const next = work(moved, s.id);
      return next > 0 ? { ...s, cycleTimeSec: next } : s;
    }),
  };
}
