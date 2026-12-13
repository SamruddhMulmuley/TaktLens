import { describe, expect, it } from 'vitest';
import { analyzeLine, cloneLine, compareLines, diffLines, ratesTie } from './capacity';
import { demoLine, demoScenarioALine, demoScenarioBLine, demoScenarios, demoTimeRecoveryLine } from './demo';
import type { LineConfig } from './types';

const byName = (a: ReturnType<typeof analyzeLine>, name: string) => a.stations.find((s) => s.name === name)!;
const bottleneckNames = (a: ReturnType<typeof analyzeLine>) => a.stations.filter((s) => s.isBottleneck).map((s) => s.name);

describe('seeded demo — baseline', () => {
  const a = analyzeLine(demoLine());

  it('computes net time and takt', () => {
    expect(a.valid).toBe(true);
    expect(a.netMinutes).toBe(420);
    expect(a.netSeconds).toBe(25200);
    expect(a.taktSec).toBe(70);
  });

  it('computes every station capacity in whole units', () => {
    expect(a.stations.map((s) => [s.name, s.capacityUnits])).toEqual([
      ['Prep', 458],
      ['Load', 387],
      ['Assembly', 300],
      ['Inspection', 350],
      ['Pack', 420],
    ]);
  });

  it('identifies Assembly as the constraint at 300 units, 60 short', () => {
    expect(bottleneckNames(a)).toEqual(['Assembly']);
    expect(a.lineCapacityUnits).toBe(300);
    expect(a.demandGap).toBe(-60);
    expect(a.gapStatus).toBe('shortfall');
    expect(a.summary).toBe('Assembly limits the line to 300 units per shift. Demand is 360, leaving a shortfall of 60 units.');
  });

  it('reports load versus takt', () => {
    expect(byName(a, 'Assembly').loadVsTakt).toBeCloseTo(1.2);
    expect(byName(a, 'Prep').loadVsTakt).toBeCloseTo(55 / 70);
  });
});

describe('seeded demo — Scenario A (Assembly 84 → 70 s)', () => {
  const c = compareLines(demoLine(), demoScenarioALine());

  it('moves the constraint to Inspection at 350 units', () => {
    expect(bottleneckNames(c.scenario)).toEqual(['Inspection']);
    expect(c.scenario.lineCapacityUnits).toBe(350);
    expect(c.constraintChange).toBe('moved');
    expect(c.constraintSummary).toBe('The constraint moved from Assembly to Inspection.');
  });

  it('gains 50 units and is still 10 short', () => {
    expect(c.deltaUnits).toBe(50);
    expect(c.scenario.demandGap).toBe(-10);
    expect(c.verdict).toContain('increases by 50 units');
    expect(c.verdict).toContain('misses demand by 10 units; Inspection is the remaining limiting station');
  });

  it('lists the input change', () => {
    expect(c.changes).toEqual(['Assembly cycle time: 84 → 70 s']);
  });
});

describe('seeded demo — Scenario B (A + Inspection 72 → 70 s)', () => {
  it('ties Assembly and Inspection at 360 and meets demand (vs Scenario A)', () => {
    const c = compareLines(demoScenarioALine(), demoScenarioBLine());
    expect(bottleneckNames(c.scenario)).toEqual(['Assembly', 'Inspection']);
    expect(c.scenario.lineCapacityUnits).toBe(360);
    expect(c.scenario.demandGap).toBe(0);
    expect(c.scenario.gapStatus).toBe('meets');
    expect(c.deltaUnits).toBe(10);
    expect(c.constraintChange).toBe('shared');
    expect(c.constraintSummary).toBe('The constraint is now shared by Assembly and Inspection (was Inspection).');
  });

  it('gains 60 units versus the original baseline', () => {
    const c = compareLines(demoLine(), demoScenarioBLine());
    expect(c.deltaUnits).toBe(60);
    expect(c.constraintChange).toBe('shared');
    expect(c.verdict).toContain('meets demand with no spare capacity');
  });
});

describe('seeded demo — time recovery (15 min)', () => {
  const c = compareLines(demoLine(), demoTimeRecoveryLine());

  it('raises net time to 435 min and output to 310 whole units, Assembly still limiting', () => {
    expect(c.scenario.netMinutes).toBe(435);
    expect(bottleneckNames(c.scenario)).toEqual(['Assembly']);
    expect(c.scenario.lineCapacityRate).toBeCloseTo(310.714, 3);
    expect(c.scenario.lineCapacityUnits).toBe(310);
    expect(c.deltaUnits).toBe(10);
    expect(c.constraintChange).toBe('stayed');
    expect(c.scenario.demandGap).toBe(-50);
  });

  it('changes takt because available time changed', () => {
    expect(c.scenario.taktSec).toBeCloseTo(26100 / 360);
  });
});

describe('demo scenarios fixture', () => {
  it('ships four scenarios with frozen baselines', () => {
    const sc = demoScenarios('2026-01-01T00:00:00Z');
    expect(sc.map((s) => compareLines(s.baseline, s.line).scenario.lineCapacityUnits)).toEqual([350, 360, 310, 360]);
  });
});

describe('parallel resources', () => {
  it('halves effective cycle time and doubles station capacity', () => {
    const line = cloneLine(demoLine());
    line.stations[2].resources = 2; // Assembly x2
    const a = analyzeLine(line);
    const asm = byName(a, 'Assembly');
    expect(asm.cycleTimeSec).toBe(84);
    expect(asm.effectiveCycleSec).toBe(42);
    expect(asm.capacityUnits).toBe(600);
    expect(bottleneckNames(a)).toEqual(['Inspection']);
    expect(a.lineCapacityUnits).toBe(350);
  });
});

describe('tie detection uses unrounded rates', () => {
  it('does not report a false tie when rounding makes capacities equal', () => {
    const line: LineConfig = {
      ...demoLine(),
      stations: [
        { id: 'a', name: 'A', cycleTimeSec: 70, resources: 1 }, // 360.000
        { id: 'b', name: 'B', cycleTimeSec: 69.9, resources: 1 }, // 360.515 -> 360 when rounded
      ],
    };
    const a = analyzeLine(line);
    expect(a.stations.map((s) => s.capacityUnits)).toEqual([360, 360]);
    expect(bottleneckNames(a)).toEqual(['A']);
  });

  it('treats floating-point noise as a tie', () => {
    expect(ratesTie(0.1 + 0.2, 0.3)).toBe(true);
    expect(ratesTie(360, 360.5)).toBe(false);
  });
});

describe('validation and edge cases', () => {
  const base = demoLine();

  it('rejects negative durations', () => {
    const a = analyzeLine({ ...base, breakMinutes: -5 });
    expect(a.valid).toBe(false);
    expect(a.issues.map((i) => i.field)).toContain('breakMinutes');
  });

  it('rejects cycle times at or below zero', () => {
    for (const ct of [0, -10]) {
      const line = cloneLine(base);
      line.stations[1].cycleTimeSec = ct;
      const a = analyzeLine(line);
      expect(a.valid).toBe(false);
      expect(a.issues[0].message).toBe('Load: cycle time must be greater than 0 seconds.');
    }
  });

  it('rejects deductions that exceed the shift', () => {
    const a = analyzeLine({ ...base, breakMinutes: 300, otherPlannedMinutes: 200 });
    expect(a.valid).toBe(false);
    expect(a.issues[0].message).toContain('leave no production time');
  });

  it('rejects deductions that consume the whole shift', () => {
    expect(analyzeLine({ ...base, breakMinutes: 240, otherPlannedMinutes: 240 }).valid).toBe(false);
  });

  it('rejects non-integer parallel resources and duplicate IDs', () => {
    const line = cloneLine(base);
    line.stations[0].resources = 1.5;
    line.stations[1].id = line.stations[2].id;
    const msgs = analyzeLine(line).issues.map((i) => i.message);
    expect(msgs.some((m) => m.includes('parallel resources'))).toBe(true);
    expect(msgs.some((m) => m.includes('duplicate station ID'))).toBe(true);
  });

  it('with zero demand, takt is unavailable but capacity is still calculated', () => {
    const a = analyzeLine({ ...base, demandUnits: 0 });
    expect(a.valid).toBe(true);
    expect(a.taktSec).toBeNull();
    expect(a.lineCapacityUnits).toBe(300);
    expect(a.stations.every((s) => s.loadVsTakt === null)).toBe(true);
    expect(a.summary).toContain('takt time is unavailable');
  });

  it('with no stations, returns an empty state', () => {
    const a = analyzeLine({ ...base, stations: [] });
    expect(a.valid).toBe(true);
    expect(a.lineCapacityUnits).toBeNull();
    expect(a.demandGap).toBeNull();
    expect(a.summary).toBe('Add at least one station to estimate line capacity.');
  });

  it('labels spare capacity', () => {
    const a = analyzeLine({ ...base, demandUnits: 250 });
    expect(a.demandGap).toBe(50);
    expect(a.gapStatus).toBe('spare');
    expect(a.summary).toContain('50 units of spare capacity');
  });

  it('warns about possible double counting of planned losses', () => {
    const a = analyzeLine({ ...base, cycleTimesIncludeAllowances: true });
    expect(a.warnings).toHaveLength(1);
    expect(analyzeLine(base).warnings).toHaveLength(0);
  });
});

describe('snapshots are independent', () => {
  it('cloneLine does not share station objects', () => {
    const a = demoLine();
    const b = cloneLine(a);
    b.stations[0].cycleTimeSec = 1;
    expect(a.stations[0].cycleTimeSec).toBe(55);
  });

  it('diffLines reports added, removed and reordered stations', () => {
    const a = demoLine();
    const b = cloneLine(a);
    b.stations = [b.stations[1], b.stations[0], ...b.stations.slice(2, 4), { id: 'x', name: 'Label', cycleTimeSec: 40, resources: 1 }];
    expect(diffLines(a, b)).toEqual(['Added station Label (40 s)', 'Removed station Pack', 'Station sequence changed']);
  });
});
