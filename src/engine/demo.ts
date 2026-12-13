import { cloneLine } from './capacity';
import type { TimeStudy } from './timestudy';
import type { LineConfig, Scenario } from './types';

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
      { id: 'st-load', name: 'Load', cycleTimeSec: 65, resources: 1 },
      { id: 'st-assembly', name: 'Assembly', cycleTimeSec: 84, resources: 1 },
      { id: 'st-inspection', name: 'Inspection', cycleTimeSec: 72, resources: 1 },
      { id: 'st-pack', name: 'Pack', cycleTimeSec: 60, resources: 1 },
    ].map((s) => {
      const study = demoStudies()[s.id];
      return study ? { ...s, timeStudy: study } : s;
    }),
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
export function demoScenarios(now = new Date().toISOString()): Scenario[] {
  const mk = (id: string, name: string, processChange: string, line: LineConfig): Scenario => ({
    id,
    name,
    processChange,
    baseline: demoLine(),
    line,
    createdAt: now,
    updatedAt: now,
  });
  return [
    mk(
      'sc-demo-a',
      'A — Assembly fixture upgrade',
      'Quick-clamp fixture and pre-kitted fasteners cut Assembly from 84 s to 70 s per unit.',
      demoScenarioALine(),
    ),
    mk(
      'sc-demo-b',
      'B — Fixture upgrade + inspection gauge',
      'Scenario A plus a go/no-go gauge that cuts Inspection from 72 s to 70 s per unit.',
      demoScenarioBLine(),
    ),
    mk(
      'sc-demo-time',
      'Time recovery — SMED changeover',
      'SMED on the start-of-shift changeover recovers 15 minutes of planned non-production time (30 → 15 min).',
      demoTimeRecoveryLine(),
    ),
  ];
}
