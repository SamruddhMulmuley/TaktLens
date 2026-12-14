import { describe, expect, it } from 'vitest';
import { analyzeLine, cloneLine } from './capacity';
import { demoLine, demoScenarioALine, demoScenarioBLine, demoScenarios } from './demo';
import { decodeScenario, encodeScenario, shareUrl, tokenFromHash } from './share';
import type { LineConfig } from './types';
import { applyCycleOverrides, describePath, extraMinutesToMeetDemand, improvementPath, stationTargets } from './targets';

describe('station targets', () => {
  const t = stationTargets(analyzeLine(demoLine()));
  const by = (name: string) => t.find((x) => x.name === name)!;

  it('sets every target to takt × resources', () => {
    expect(t.every((x) => x.targetCycleSec === 70)).toBe(true);
  });

  it('reports the reduction needed at stations above takt', () => {
    expect(by('Assembly').reductionSec).toBe(14);
    expect(by('Inspection').reductionSec).toBe(2);
    expect(by('Pack').reductionSec).toBe(0);
    expect(t.filter((x) => !x.meetsTakt).map((x) => x.name)).toEqual(['Assembly', 'Inspection']);
  });

  it('reports parallel resources needed at the current cycle time', () => {
    expect(by('Assembly').resourcesNeeded).toBe(2);
    expect(by('Prep').resourcesNeeded).toBe(1);
  });

  it('a station exactly at takt meets it (Scenario B)', () => {
    const b = stationTargets(analyzeLine(demoScenarioBLine()));
    expect(b.every((x) => x.meetsTakt)).toBe(true);
    expect(b.find((x) => x.name === 'Assembly')!.resourcesNeeded).toBe(1);
  });

  it('scales the target with parallel resources', () => {
    const line = cloneLine(demoLine());
    line.stations[2].resources = 2;
    const asm = stationTargets(analyzeLine(line)).find((x) => x.name === 'Assembly')!;
    expect(asm.targetCycleSec).toBe(140);
    expect(asm.meetsTakt).toBe(true);
  });

  it('is empty when takt is unavailable', () => {
    expect(stationTargets(analyzeLine({ ...demoLine(), demandUnits: 0 }))).toEqual([]);
  });
});

describe('extra minutes to meet demand', () => {
  it('baseline needs 84 more minutes at the Assembly rate', () => {
    expect(extraMinutesToMeetDemand(analyzeLine(demoLine()), 360)).toBe(84);
  });
  it('Scenario A needs 12 more minutes at the Inspection rate', () => {
    expect(extraMinutesToMeetDemand(analyzeLine(demoScenarioALine()), 360)).toBe(12);
  });
  it('is 0 when demand is met and null without demand', () => {
    expect(extraMinutesToMeetDemand(analyzeLine(demoScenarioBLine()), 360)).toBe(0);
    expect(extraMinutesToMeetDemand(analyzeLine(demoLine()), 0)).toBeNull();
  });
});

describe('cycle overrides (what-if)', () => {
  it('overrides by ID without mutating the original', () => {
    const base = demoLine();
    const next = applyCycleOverrides(base, { 'st-assembly': 70, 'st-missing': 1 });
    expect(next.stations[2].cycleTimeSec).toBe(70);
    expect(base.stations[2].cycleTimeSec).toBe(84);
    expect(analyzeLine(next).bottleneckIds).toEqual(['st-inspection']);
  });
});

describe('improvement path', () => {
  const path = improvementPath([
    { label: 'Baseline', line: demoLine() },
    { label: 'A', line: demoScenarioALine() },
    { label: 'B', line: demoScenarioBLine() },
  ]);

  it('tracks capacity, deltas and constraint movement step by step', () => {
    expect(path.map((p) => p.capacityUnits)).toEqual([300, 350, 360]);
    expect(path.map((p) => p.deltaUnits)).toEqual([null, 50, 10]);
    expect(path.map((p) => p.constraintChange)).toEqual(['none', 'moved', 'shared']);
    expect(path.map((p) => p.constraintNames)).toEqual([['Assembly'], ['Inspection'], ['Assembly', 'Inspection']]);
  });

  it('tells the story in one sentence', () => {
    expect(describePath(path)).toBe(
      '300 → 350 → 360 units per shift. Constraint: Assembly, then Inspection, then Assembly and Inspection. The last step meets demand.',
    );
    expect(describePath(path.slice(0, 1))).toContain('Add at least one scenario');
  });
});

describe('share links', () => {
  const sc = demoScenarios('2026-01-01T00:00:00Z')[0];
  // Share links carry capacity and loss inputs; time studies and work elements stay in the sender's browser.
  const strip = (l: LineConfig): LineConfig => ({
    name: l.name,
    shiftMinutes: l.shiftMinutes,
    breakMinutes: l.breakMinutes,
    otherPlannedMinutes: l.otherPlannedMinutes,
    demandUnits: l.demandUnits,
    cycleTimesIncludeAllowances: l.cycleTimesIncludeAllowances,
    stations: l.stations.map((s) => ({
      id: s.id,
      name: s.name,
      cycleTimeSec: s.cycleTimeSec,
      resources: s.resources,
      ...(s.reliability ? { reliability: s.reliability } : {}),
    })),
  });
  const shared = { name: sc.name, processChange: sc.processChange, baseline: strip(sc.baseline), line: strip(sc.line) };

  it('leaves time studies out of the link', () => {
    const r = decodeScenario(encodeScenario({ ...shared, baseline: sc.baseline, line: sc.line }));
    expect(r.ok && r.scenario.line.stations.some((s) => s.timeStudy)).toBe(false);
    expect(r.ok && r.scenario.line.elements).toBeUndefined();
  });

  it('keeps breakdown and scrap data', () => {
    const r = decodeScenario(encodeScenario(shared));
    expect(r.ok && r.scenario.line.stations[2].reliability).toEqual({ mtbfMin: 120, mttrMin: 15, scrapPct: 1.5 });
    expect(r.ok && r.scenario.line.stations[0].reliability).toBeUndefined();
  });

  it('round-trips a scenario, including non-ASCII text', () => {
    const withUnicode = { ...shared, name: 'Ü — fixture “v2” 工位' };
    const r = decodeScenario(encodeScenario(withUnicode));
    expect(r).toEqual({ ok: true, scenario: withUnicode });
  });

  it('produces a URL-safe token in the fragment', () => {
    const url = shareUrl(shared, 'https://example.test/TaktLens/#old');
    expect(url.startsWith('https://example.test/TaktLens/#s=')).toBe(true);
    const token = tokenFromHash(url.slice(url.indexOf('#')));
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(url.length).toBeLessThan(1200);
  });

  it('rejects damaged or foreign tokens with a readable error', () => {
    expect(decodeScenario('not-a-token!!').ok).toBe(false);
    const bad = decodeScenario(btoa(JSON.stringify({ v: 99 })));
    expect(bad).toEqual({ ok: false, error: 'This shared link was made by a different version of TaktLens.' });
    expect(tokenFromHash('#other=1')).toBeNull();
  });
});
