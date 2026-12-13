import { cloneLine } from './capacity';
import type { LineConfig, Scenario } from './types';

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
    ],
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
