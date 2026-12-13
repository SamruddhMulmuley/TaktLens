import { describe, expect, it } from 'vitest';
import {
  applyAssignment,
  moveElement,
  moveViolation,
  assignmentIssues,
  balanceMetrics,
  currentAssignment,
  findCycle,
  nextElementId,
  positionalWeights,
  rpwBalance,
  stationLoads,
  topoOrder,
  validateElements,
  type WorkElement,
} from './balance';
import { analyzeLine } from './capacity';
import { demoElements, demoLine } from './demo';

const el = (id: string, timeSec: number, predecessors: string[] = [], stationId: string | null = null): WorkElement => ({
  id,
  name: id,
  timeSec,
  type: 'VA',
  predecessors,
  stationId,
});

describe('demo work elements', () => {
  const line = demoLine();
  const loads = stationLoads(line.elements!, line.stations);

  it('sum to the demo cycle times at each station', () => {
    expect(loads.map((l) => l.workSec)).toEqual([55, 65, 84, 72, 60]);
    expect(loads.map((l) => l.workSec)).toEqual(line.stations.map((s) => s.cycleTimeSec));
  });

  it('are a valid, precedence-feasible assignment', () => {
    expect(validateElements(line.elements!)).toEqual([]);
    expect(assignmentIssues(line.elements!, line.stations)).toEqual([]);
  });

  it('current balance: 336 s of work, 80% efficient, needs at least 5 stations at a 70 s takt', () => {
    const m = balanceMetrics(loads, 70)!;
    expect(m.totalWorkSec).toBe(336);
    expect(m.minStations).toBe(5);
    expect(m.maxStationSec).toBe(84);
    expect(m.efficiency).toBeCloseTo(0.8, 10);
    expect(m.balanceDelay).toBeCloseTo(0.2, 10);
    expect(m.smoothnessIndex).toBeCloseTo(Math.sqrt(1922), 10);
    expect(m.byType).toEqual({ VA: 133, NNVA: 142, NVA: 61 });
  });

  it('splits Assembly work by type for the Yamazumi chart', () => {
    expect(loads[2].byType).toEqual({ VA: 68, NNVA: 0, NVA: 16 });
  });
});

describe('ranked positional weight', () => {
  it('weights each element by its own time plus all successors', () => {
    const w = positionalWeights(demoElements());
    expect(w.E18).toBe(20);
    expect(w.E12).toBe(152);
    expect(w.E1).toBe(296);
  });

  it('rebalances the demo into 5 stations of at most 70 s', () => {
    const r = rpwBalance(demoElements(), 70);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.stations).toEqual([
      ['E1', 'E2', 'E3', 'E4', 'E5'],
      ['E6', 'E7', 'E8', 'E9'],
      ['E10', 'E11', 'E12'],
      ['E13', 'E14', 'E16'],
      ['E15', 'E17', 'E18'],
    ]);
  });

  it('applying the proposal lifts the line to 360 units with no new stations', () => {
    const r = rpwBalance(demoElements(), 70);
    if (!r.ok) throw new Error(r.error);
    const app = applyAssignment(demoLine(), r.stations);
    expect(app.line.stations.map((s) => s.cycleTimeSec)).toEqual([67, 67, 70, 70, 62]);
    expect(app.added).toEqual([]);
    expect(app.removed).toEqual([]);
    expect(app.line.stations.map((s) => s.id)).toEqual(demoLine().stations.map((s) => s.id));
    expect(assignmentIssues(app.line.elements!, app.line.stations)).toEqual([]);

    const a = analyzeLine(app.line);
    expect(a.lineCapacityUnits).toBe(360);
    expect(a.demandGap).toBe(0);
    const m = balanceMetrics(stationLoads(app.line.elements!, app.line.stations), 70)!;
    expect(m.efficiency).toBeCloseTo(0.96, 10);
    expect(m.smoothnessIndex).toBeCloseTo(Math.sqrt(82), 10);
  });

  it('a tighter limit needs more stations, and the extra stations are added', () => {
    const r = rpwBalance(demoElements(), 60);
    if (!r.ok) throw new Error(r.error);
    expect(r.stations.length).toBeGreaterThanOrEqual(6);
    const app = applyAssignment(demoLine(), r.stations);
    expect(app.added.length).toBe(r.stations.length - 5);
    expect(new Set(app.line.stations.map((s) => s.id)).size).toBe(app.line.stations.length);
    expect(Math.max(...app.line.stations.map((s) => s.cycleTimeSec))).toBeLessThanOrEqual(60);
  });

  it('never places an element before its predecessors', () => {
    for (const limit of [40, 50, 60, 70, 90, 150]) {
      const r = rpwBalance(demoElements(), limit);
      if (!r.ok) throw new Error(r.error);
      const at = new Map(r.stations.flatMap((ids, k) => ids.map((id) => [id, k] as const)));
      for (const e of demoElements()) for (const p of e.predecessors) expect(at.get(p)!).toBeLessThanOrEqual(at.get(e.id)!);
    }
  });

  it('reports elements longer than the limit', () => {
    const r = rpwBalance(demoElements(), 30);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('E13 (40 s) is longer than the 30 s limit. Split it into smaller elements or add a parallel resource.');
  });
});

describe('precedence validation', () => {
  it('finds loops', () => {
    const els = [el('A', 1, ['C']), el('B', 1, ['A']), el('C', 1, ['B'])];
    const loop = findCycle(els)!;
    expect(loop[0]).toBe(loop[loop.length - 1]);
    expect([...new Set(loop)].sort()).toEqual(['A', 'B', 'C']);
    expect(findCycle([el('A', 1), el('B', 1, ['A'])])).toBeNull();
    expect(validateElements(els).map((i) => i.message)).toContainEqual(expect.stringContaining('Precedence loop'));
    expect(rpwBalance(els, 10).ok).toBe(false);
  });

  it('reports missing and self dependencies, duplicate IDs and bad times', () => {
    const msgs = validateElements([el('A', 0, ['A']), el('A', 2, ['Z'])]).map((i) => i.message);
    expect(msgs).toEqual(
      expect.arrayContaining([
        'ID A is used more than once.',
        'A: time must be greater than 0 seconds.',
        "A can't depend on itself.",
        "A depends on Z, which doesn't exist.",
      ]),
    );
  });

  it('flags work assigned before its predecessor and unassigned work', () => {
    const stations = [
      { id: 's1', name: 'One', cycleTimeSec: 1, resources: 1 },
      { id: 's2', name: 'Two', cycleTimeSec: 1, resources: 1 },
    ];
    const issues = assignmentIssues([el('A', 5, [], 's2'), el('B', 5, ['A'], 's1'), el('C', 5)], stations).map((i) => i.message);
    expect(issues).toEqual(['1 element is not assigned: C.', 'B (One) needs A first, but A is at a later station (Two).']);
  });

  it('orders elements so predecessors come first', () => {
    expect(topoOrder([el('B', 1, ['A']), el('A', 1)]).map((e) => e.id)).toEqual(['A', 'B']);
  });
});

describe('helpers', () => {
  it('reads the current assignment in station order', () => {
    expect(currentAssignment(demoLine())[2]).toEqual(['E9', 'E10', 'E11', 'E12']);
  });

  it('generates the next free element ID', () => {
    expect(nextElementId([el('E1', 1), el('E3', 1)])).toBe('E4');
    expect(nextElementId([el('E1', 1), el('E2', 1)])).toBe('E3');
  });

  it('metrics need assigned work and a positive limit', () => {
    expect(balanceMetrics([], 70)).toBeNull();
    expect(balanceMetrics(stationLoads(demoElements(), demoLine().stations), 0)).toBeNull();
  });
});

describe('moving an element', () => {
  it('moves E9 (O-ring pre-fit) from Assembly to Load and keeps cycle times in sync', () => {
    const line = demoLine();
    expect(moveViolation(line.elements!, line.stations, 'E9', 'st-load')).toBeNull();
    const next = moveElement(line, 'E9', 'st-load');
    expect(next.elements!.find((e) => e.id === 'E9')!.stationId).toBe('st-load');
    expect(next.stations.map((s) => s.cycleTimeSec)).toEqual([55, 79, 70, 72, 60]);
    expect(analyzeLine(next).lineCapacityUnits).toBe(318); // Load (79 s) is now the constraint
  });

  it('blocks moves that put work before its predecessors', () => {
    const line = demoLine();
    expect(moveViolation(line.elements!, line.stations, 'E10', 'st-prep')).toBe(
      'E10 (Prep) needs E7 first, but E7 is at a later station (Load).',
    );
    // Moving work later can strand its successors too.
    expect(moveViolation(line.elements!, line.stations, 'E6', 'st-assembly')).toBe(
      'E7 (Load) needs E6 first, but E6 is at a later station (Assembly).',
    );
    expect(moveViolation(line.elements!, line.stations, 'E7', 'st-assembly')).toBeNull();
  });

  it('leaves cycle times that came from elsewhere alone', () => {
    const line = { ...demoLine(), stations: demoLine().stations.map((s) => (s.id === 'st-assembly' ? { ...s, cycleTimeSec: 90 } : s)) };
    const next = moveElement(line, 'E9', 'st-load');
    expect(next.stations.find((s) => s.id === 'st-assembly')!.cycleTimeSec).toBe(90);
    expect(next.stations.find((s) => s.id === 'st-load')!.cycleTimeSec).toBe(79);
  });

  it('is a no-op for the same station or an unknown element', () => {
    const line = demoLine();
    expect(moveElement(line, 'E9', 'st-assembly')).toBe(line);
    expect(moveElement(line, 'nope', 'st-load')).toBe(line);
  });
});
