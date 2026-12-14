import { cloneLine } from './capacity';
import { applyAssignment, rpwBalance, type WorkElement } from './balance';
import { DEFAULT_ECONOMICS } from './economics';
import type { TimeStudy } from './timestudy';
import type { LineConfig, Scenario, Station } from './types';

const reading = (value: number, note?: string, excluded = false) => ({ value, excluded, ...(note ? { note } : {}) });
const studyOf = (observations: TimeStudy['observations'], patch: Partial<TimeStudy> = {}): TimeStudy => ({
  observations,
  ratingPct: 100,
  allowancePct: 12,
  allowanceBasis: 'normal',
  confidencePct: 95,
  accuracyPct: 5,
  ...patch,
});

/**
 * Demo time studies. Their standard times equal the demo cycle times, so the seeded
 * acceptance results are unchanged:
 * - Assembly: mean 75 s × 100% × 1.12 = 84 s, with one abnormal cycle excluded
 * - Inspection: mean 64 s × 100% × 1.125 = 72 s
 * - Pack: mean 50 s × 100% × 1.20 = 60 s, but only 5 noisy readings, so the sample is too small
 */
export function demoStudies(): Record<string, TimeStudy> {
  return {
    'st-assembly': studyOf([
      ...[74, 76, 75, 73, 77, 75].map((v) => reading(v)),
      reading(92, 'Dropped a fastener and re-picked', true),
      ...[74, 76, 75, 75].map((v) => reading(v)),
    ]),
    'st-inspection': studyOf(
      [63, 65, 64, 66, 62, 64, 65, 63, 64, 64].map((v) => reading(v)),
      { allowancePct: 12.5 },
    ),
    'st-pack': studyOf(
      [44, 57, 49, 52, 48].map((v) => reading(v)),
      { allowancePct: 20 },
    ),
  };
}

/**
 * Demo work elements. Their totals per station equal the demo cycle times (55, 65, 84, 72, 60 s).
 * With a 70 s takt, ranked positional weight rebalances them into 5 stations of at most 70 s,
 * reaching 360 units per shift without new equipment.
 */
export function demoElements(): WorkElement[] {
  const el = (
    id: string,
    name: string,
    timeSec: number,
    type: WorkElement['type'],
    predecessors: string[],
    stationId: string,
  ): WorkElement => ({
    id,
    name,
    timeSec,
    type,
    predecessors,
    stationId,
  });
  return [
    el('E1', 'Pick housing from tote', 8, 'NNVA', [], 'st-prep'),
    el('E2', 'Deburr housing', 22, 'VA', ['E1'], 'st-prep'),
    el('E3', 'Blow off chips', 10, 'NNVA', ['E2'], 'st-prep'),
    el('E4', 'Walk housing to load cell', 15, 'NVA', ['E3'], 'st-prep'),
    el('E5', 'Load housing into fixture', 12, 'NNVA', ['E4'], 'st-load'),
    el('E6', 'Wait for fixture clamp', 10, 'NVA', ['E5'], 'st-load'),
    el('E7', 'Install valve seat', 25, 'VA', ['E6'], 'st-load'),
    el('E8', 'Install spring', 18, 'VA', ['E6'], 'st-load'),
    el('E9', 'Pre-fit O-ring on stem', 14, 'VA', [], 'st-assembly'),
    el('E10', 'Fit valve stem', 24, 'VA', ['E7', 'E8', 'E9'], 'st-assembly'),
    el('E11', 'Search for cover fasteners', 16, 'NVA', [], 'st-assembly'),
    el('E12', 'Torque cover bolts', 30, 'VA', ['E10', 'E11'], 'st-assembly'),
    el('E13', 'Leak test', 40, 'NNVA', ['E12'], 'st-inspection'),
    el('E14', 'Visual inspection', 20, 'NNVA', ['E12'], 'st-inspection'),
    el('E15', 'Record results', 12, 'NNVA', ['E13', 'E14'], 'st-inspection'),
    el('E16', 'Print label', 10, 'NNVA', [], 'st-pack'),
    el('E17', 'Bag and box', 30, 'NNVA', ['E15'], 'st-pack'),
    el('E18', 'Label and move to pallet', 20, 'NVA', ['E16', 'E17'], 'st-pack'),
  ];
}

/**
 * Seeded demo line: 480-min shift, 60 min planned non-production
 * (30 min scheduled breaks + 30 min start-up meeting, planned changeover and cleanup),
 * demand 360 units -> net 420 min, takt 70 s/unit.
 */
export function demoLine(): LineConfig {
  return {
    name: 'Line 2 — Valve Housing Assembly',
    shiftMinutes: 480,
    breakMinutes: 30,
    otherPlannedMinutes: 30,
    demandUnits: 360,
    cycleTimesIncludeAllowances: false,
    stations: [
      { id: 'st-prep', name: 'Prep', cycleTimeSec: 55, resources: 1 },
      { id: 'st-load', name: 'Load', cycleTimeSec: 65, resources: 1, reliability: { mtbfMin: 600, mttrMin: 6, scrapPct: 0 } },
      // Clamp jams on the manual fixture; mis-seated O-rings found at the leak test.
      { id: 'st-assembly', name: 'Assembly', cycleTimeSec: 84, resources: 1, reliability: { mtbfMin: 120, mttrMin: 15, scrapPct: 1.5 } },
      { id: 'st-inspection', name: 'Inspection', cycleTimeSec: 72, resources: 1, reliability: { mtbfMin: 240, mttrMin: 10, scrapPct: 1 } },
      // Label printer jams.
      { id: 'st-pack', name: 'Pack', cycleTimeSec: 60, resources: 1, reliability: { mtbfMin: 240, mttrMin: 5, scrapPct: 0 } },
    ].map((s): Station => {
      const study = demoStudies()[s.id];
      return study ? { ...s, timeStudy: study } : s;
    }),
    elements: demoElements(),
    economics: { ...DEFAULT_ECONOMICS },
  };
}

function withCycle(line: LineConfig, id: string, cycleTimeSec: number): LineConfig {
  const next = cloneLine(line);
  next.stations = next.stations.map((s) => (s.id === id ? { ...s, cycleTimeSec } : s));
  return next;
}

export function demoScenarioALine(): LineConfig {
  return withCycle(demoLine(), 'st-assembly', 70);
}

export function demoScenarioBLine(): LineConfig {
  return withCycle(demoScenarioALine(), 'st-inspection', 70);
}

export function demoTimeRecoveryLine(): LineConfig {
  return { ...cloneLine(demoLine()), otherPlannedMinutes: 15 };
}

/** Demo scenarios saved alongside the demo line. All compare against the original baseline. */
/** Scenario C: the demo line rebalanced by ranked positional weight against takt. */
export function demoRebalancedLine(): LineConfig {
  const line = demoLine();
  const r = rpwBalance(line.elements!, 70);
  if (!r.ok) throw new Error(r.error);
  return applyAssignment(line, r.stations).line;
}

export function demoScenarios(now = new Date().toISOString()): Scenario[] {
  const mk = (id: string, name: string, processChange: string, line: LineConfig, capex: number): Scenario => ({
    id,
    name,
    processChange,
    baseline: demoLine(),
    line,
    investment: { capex, costPerShift: 0 },
    createdAt: now,
    updatedAt: now,
  });
  return [
    mk(
      'sc-demo-a',
      'A — Assembly fixture upgrade',
      'Quick-clamp fixture and pre-kitted fasteners cut Assembly from 84 s to 70 s per unit.',
      demoScenarioALine(),
      40000,
    ),
    mk(
      'sc-demo-b',
      'B — Fixture upgrade + inspection gauge',
      'Scenario A plus a go/no-go gauge that cuts Inspection from 72 s to 70 s per unit.',
      demoScenarioBLine(),
      55000,
    ),
    mk(
      'sc-demo-time',
      'Time recovery — SMED changeover',
      'SMED on the start-of-shift changeover recovers 15 minutes of planned non-production time (30 → 15 min).',
      demoTimeRecoveryLine(),
      3000,
    ),
    mk(
      'sc-demo-c',
      'C — Rebalance work across stations',
      'Move work elements between stations (ranked positional weight): 67 / 67 / 70 / 70 / 62 s. No new equipment; a day of retraining.',
      demoRebalancedLine(),
      2000,
    ),
  ];
}
