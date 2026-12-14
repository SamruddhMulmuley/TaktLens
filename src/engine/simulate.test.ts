import { describe, expect, it } from 'vitest';
import { demoLine, demoScenarios } from './demo';
import {
  bufferSweep,
  hasLossData,
  histogram,
  inherentAvailability,
  lognormal,
  oeeBreakdown,
  rng,
  simConfigFor,
  simStations,
  simulate,
  simulateShift,
  type SimStation,
} from './simulate';

const st = (meanSec: number, cv = 0): SimStation => ({
  id: `s${meanSec}`,
  name: `S${meanSec}`,
  meanSec,
  cv,
  cvSource: 'default',
  mtbfSec: 0,
  mttrSec: 0,
  scrap: 0,
});

describe('random numbers', () => {
  it('are reproducible for a seed and uniform in [0, 1)', () => {
    const a = rng(7);
    const b = rng(7);
    const xs = Array.from({ length: 2000 }, () => a());
    expect(xs.slice(0, 5)).toEqual(Array.from({ length: 5 }, () => b()));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(xs.reduce((s, x) => s + x, 0) / xs.length).toBeCloseTo(0.5, 1);
  });

  it('lognormal draws have the requested mean and CV', () => {
    const r = rng(1);
    const xs = Array.from({ length: 40000 }, () => lognormal(70, 0.1, r));
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1));
    expect(mean).toBeCloseTo(70, 0);
    expect(sd / mean).toBeCloseTo(0.1, 2);
    expect(Math.min(...xs)).toBeGreaterThan(0);
    expect(lognormal(70, 0, r)).toBe(70);
  });
});

describe('one shift', () => {
  it('without variation, output equals the deterministic capacity', () => {
    const r = simulateShift([st(55), st(65), st(84), st(72), st(60)], 0, 25200, rng(1));
    expect(r.units).toBe(300);
    // The bottleneck never stops; stations before it are blocked, stations after it starve.
    expect(r.shares[2].busy).toBeCloseTo(1, 2);
    expect(r.shares[0].blocked).toBeGreaterThan(0.3);
    expect(r.shares[4].starved).toBeGreaterThan(0.25);
  });

  it('a line at exactly takt makes exactly 360 when nothing varies', () => {
    expect(simulateShift([st(70), st(70), st(70)], 0, 25200, rng(3)).units).toBe(360);
  });

  it('time shares add up to 100% for every station', () => {
    const r = simulateShift([st(60, 0.2), st(70, 0.2), st(65, 0.2)], 1, 25200, rng(9));
    for (const s of r.shares) expect(s.busy + s.blocked + s.starved).toBeCloseTo(1, 6);
  });
});

describe('demo: variation and buffers', () => {
  const [a, b] = demoScenarios();
  const noLosses = { breakdowns: false, scrap: false };

  it('uses a study CV only while the cycle time still matches the study', () => {
    const base = simStations(demoLine(), 0.1);
    expect(base.map((s) => s.cvSource)).toEqual(['default', 'default', 'study', 'study', 'study']);
    expect(base[2].cv).toBeCloseTo(0.0154, 3);
    // Scenario B changed Assembly (84 → 70 s) and Inspection (72 → 70 s): their studies no longer apply.
    expect(simStations(b.line, 0.1).map((s) => s.cvSource)).toEqual(['default', 'default', 'default', 'default', 'study']);
    expect(simStations(b.line, 0.1, { 'st-pack': 0.3 })[4]).toMatchObject({ cv: 0.3, cvSource: 'custom' });
  });

  it('the baseline barely notices variation: Assembly is far slower than everything else', () => {
    const r = simulate(simConfigFor(demoLine(), { defaultCv: 0.1, buffer: 2, runs: 300, losses: noLosses })!);
    expect(r.deterministic).toBe(300);
    expect(r.mean).toBeGreaterThan(299);
    expect(r.mean).toBeLessThanOrEqual(300.5);
  });

  it('scenario B meets demand on paper, but not reliably once cycle times vary', () => {
    const cfg = simConfigFor(b.line, { defaultCv: 0.1, buffer: 0, runs: 300, losses: noLosses })!;
    const noBuffer = simulate(cfg);
    expect(noBuffer.deterministic).toBe(360);
    expect(noBuffer.mean).toBeLessThan(345);
    expect(noBuffer.pMeetDemand).toBe(0);

    const sweep = bufferSweep(cfg, 4);
    expect(sweep.map((s) => s.buffer)).toEqual([0, 1, 2, 3, 4]);
    // Buffers recover most of the loss, with diminishing returns, but never all of it.
    expect(sweep[1].mean - sweep[0].mean).toBeGreaterThan(10);
    expect(sweep[4].mean - sweep[2].mean).toBeLessThan(2);
    expect(sweep[4].mean).toBeLessThan(360);
    expect(sweep[4].pMeetDemand).toBeLessThan(0.5);
  });

  it('is reproducible: the same seed gives the same shifts', () => {
    const cfg = simConfigFor(a.line, { defaultCv: 0.1, buffer: 1, runs: 50, seed: 5 })!;
    expect(simulate(cfg).units).toEqual(simulate(cfg).units);
    expect(simulate({ ...cfg, seed: 6 }).units).not.toEqual(simulate(cfg).units);
  });

  it('returns nothing for a line that has no valid results', () => {
    expect(simConfigFor({ ...demoLine(), stations: [] }, { defaultCv: 0.1, buffer: 0, runs: 10 })).toBeNull();
  });
});

describe('histogram', () => {
  it('bins whole units and counts every value', () => {
    const bins = histogram([336, 337, 337, 340, 345]);
    expect(bins[0]).toEqual({ from: 336, to: 336, count: 1 });
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(5);
    expect(histogram([])).toEqual([]);
  });
});

describe('breakdowns and scrap', () => {
  const one = (extra: Partial<SimStation>): SimStation => ({ ...st(60), ...extra });
  const cfg = (stations: SimStation[]) => ({ stations, buffer: 0, shiftSec: 25200, demandUnits: 400, runs: 400, seed: 11 });

  it('breakdowns cut output by the inherent availability, MTBF ÷ (MTBF + MTTR)', () => {
    const r = simulate(cfg([one({ mtbfSec: 3600, mttrSec: 360 })]));
    expect(inherentAvailability(60, 6)).toBeCloseTo(0.909, 3);
    expect(r.mean / 420).toBeCloseTo(0.909, 1);
    expect(Math.abs(r.mean / 420 - 0.909)).toBeLessThan(0.015);
    expect(r.shares[0].down).toBeGreaterThan(0.07);
    expect(r.shares[0].down).toBeLessThan(0.11);
  });

  it('scrap removes its share of parts from good output', () => {
    const r = simulate(cfg([one({ scrap: 0.02 })]));
    expect(r.mean + r.scrapped).toBeCloseTo(420, 0);
    expect(Math.abs(r.scrapped - 8.4)).toBeLessThan(1);
  });

  it('a scrapped part frees its station without waiting for room downstream', () => {
    // A fast station that scraps half its parts feeds a slow one: scrap never blocks it.
    const r = simulateShift([one({ meanSec: 10, scrap: 0.5 }), one({ meanSec: 60 })], 1, 25200, rng(2), rng(3), rng(4));
    expect(r.units).toBeGreaterThanOrEqual(419);
    expect(r.shares[1].starved).toBeLessThan(0.01);
    for (const s of r.shares) expect(s.busy + s.down + s.blocked + s.starved).toBeCloseTo(1, 6);
  });

  it('adding losses leaves the cycle-time draws unchanged', () => {
    const plain = simulate(cfg([one({ cv: 0.2 })]));
    const withScrap = simulate(cfg([one({ cv: 0.2, scrap: 0.03 })]));
    expect(plain.mean).toBeCloseTo(withScrap.mean + withScrap.scrapped, 6);
  });
});

describe('OEE', () => {
  const line = demoLine();

  it('the demo line carries breakdown and scrap data', () => {
    expect(hasLossData(line)).toBe(true);
    expect(hasLossData({ ...line, stations: line.stations.map((s) => ({ ...s, reliability: undefined })) })).toBe(false);
  });

  it('splits the gap between ideal and good output into availability, performance and quality', () => {
    const o = oeeBreakdown(line, { defaultCv: 0.1, buffer: 2, runs: 300 })!;
    expect(o.ideal).toBe(300);
    expect(o.oee).toBeCloseTo(o.availability * o.performance * o.quality, 10);
    expect(o.oee).toBeCloseTo(o.good / o.ideal, 10);
    // Breakdowns at Assembly, the constraint, are by far the largest loss.
    expect(o.availability).toBeLessThan(0.9);
    expect(o.availability).toBeLessThan(o.performance);
    expect(o.availability).toBeLessThan(o.quality);
    expect(o.oee).toBeGreaterThan(0.78);
    expect(o.oee).toBeLessThan(0.88);
    expect(o.full.scrapped).toBeGreaterThan(4);
  });

  it('with no losses, OEE is 100%', () => {
    const clean = { ...line, stations: line.stations.map((s) => ({ ...s, reliability: undefined, timeStudy: undefined })) };
    const o = oeeBreakdown(clean, { defaultCv: 0, buffer: 2, runs: 20 })!;
    expect(o.oee).toBe(1);
    expect(o.good).toBe(300);
  });
});
