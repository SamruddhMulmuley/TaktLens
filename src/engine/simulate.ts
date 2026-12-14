/**
 * Monte Carlo simulation of a serial line with variable cycle times and finite buffers.
 * Pure functions, seeded random numbers: the same inputs always give the same results.
 *
 * Model (a tandem line with blocking after service):
 *   - Station 1 never starves (raw material is always there); the last station never blocks.
 *   - Between stations i and i+1 there are B places; a finished part waits at station i
 *     (blocking it) until there is room downstream.
 *   - Each cycle is drawn from a lognormal distribution with the station's cycle time as its mean
 *     and the station's coefficient of variation (CV). Parallel resources divide the time.
 *   - Each shift is measured in steady state: the line is warmed up first, so it starts with WIP.
 *   - Optional losses per station: breakdowns (operating time between failures and repair time both
 *     exponential, with means MTBF and MTTR) and scrap (each finished part is scrapped with
 *     probability p; it leaves the line and frees the station without needing room downstream).
 *
 * Recursion, for the k-th part station i works on (D = departure, C = completion, S = start):
 *   S = max(arrival, D[i][k−1])                arrival = departure of that part from station i−1
 *   C = S + cycle + any repairs during it
 *   D = max(C, D[i+1][j−B−1])                  j = the part's place among station i's good parts
 * Parts never overtake, so following each part down the line in order always finds the downstream
 * departure it waits for already computed.
 */
import { analyzeLine } from './capacity';
import { analyzeTimeStudy } from './timestudy';
import type { LineConfig } from './types';

/** Small, fast, seedable PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lognormal sampler with a given mean and CV (Box–Muller for the normal draw). */
export function lognormal(mean: number, cv: number, rand: () => number): number {
  if (cv <= 0) return mean;
  const s2 = Math.log(1 + cv * cv);
  const mu = Math.log(mean) - s2 / 2;
  const u = Math.max(rand(), 1e-12);
  const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  return Math.exp(mu + Math.sqrt(s2) * z);
}

export interface SimStation {
  id: string;
  name: string;
  /** Mean time per unit (cycle time ÷ resources), seconds. */
  meanSec: number;
  cv: number;
  /** Where the CV came from, for display. */
  cvSource: 'study' | 'default' | 'custom';
  /** Mean operating time between failures, seconds (0 = never fails). */
  mtbfSec: number;
  /** Mean time to repair, seconds. */
  mttrSec: number;
  /** Probability that a finished part is scrapped. */
  scrap: number;
}

export interface SimConfig {
  stations: SimStation[];
  /** Places between consecutive stations (same everywhere). */
  buffer: number;
  shiftSec: number;
  demandUnits: number;
  runs: number;
  seed: number;
}

/**
 * The simulation inputs for a line. A station's CV comes from `overrides`, else from its time study
 * (the variation of the readings used, while the cycle time still matches the study), else `defaultCv`.
 */
export function simStations(
  line: LineConfig,
  defaultCv: number,
  overrides: Record<string, number> = {},
  losses: { breakdowns: boolean; scrap: boolean } = { breakdowns: true, scrap: true },
): SimStation[] {
  return line.stations.map((s) => {
    const res = Math.max(1, s.resources || 1);
    // A study describes the station's current method: use its variation only while the cycle time
    // still matches its standard time (after a process change, the study no longer applies).
    const study = s.timeStudy ? analyzeTimeStudy(s.timeStudy) : null;
    const matches = study?.standardTime != null && Math.abs(Math.round(study.standardTime * 10) / 10 - s.cycleTimeSec) < 0.05;
    const studyCv = study?.valid && matches && study.n >= 2 && study.cv !== null ? study.cv : null;
    const custom = overrides[s.id];
    const cv = custom ?? studyCv ?? defaultCv;
    const rel = s.reliability;
    const fails = losses.breakdowns && rel !== undefined && rel.mtbfMin > 0 && rel.mttrMin > 0;
    return {
      id: s.id,
      name: s.name,
      meanSec: s.cycleTimeSec / res,
      cv,
      cvSource: custom !== undefined ? 'custom' : studyCv !== null ? 'study' : 'default',
      mtbfSec: fails ? rel.mtbfMin * 60 : 0,
      mttrSec: fails ? rel.mttrMin * 60 : 0,
      scrap: losses.scrap && rel ? Math.min(Math.max(rel.scrapPct, 0), 99) / 100 : 0,
    };
  });
}

export interface StationTimeShares {
  busy: number;
  /** Broken down, under repair. */
  down: number;
  blocked: number;
  starved: number;
}

export interface ShiftResult {
  /** Good units leaving the last station. */
  units: number;
  /** Parts scrapped anywhere on the line. */
  scrapped: number;
  /** Share of the shift each station spent working, down, blocked by a full buffer, or starved. */
  shares: StationTimeShares[];
}

const expo = (mean: number, rand: () => number) => -mean * Math.log(1 - rand());

/**
 * Simulate one shift in steady state. Breakdowns and scrap draw from their own random streams, so
 * adding a loss leaves the cycle times unchanged and runs with and without it compare like for like.
 */
export function simulateShift(
  stations: SimStation[],
  buffer: number,
  shiftSec: number,
  rand: () => number,
  failRand: () => number = rand,
  scrapRand: () => number = rand,
): ShiftResult {
  const m = stations.length;
  if (m === 0 || !(shiftSec > 0)) return { units: 0, scrapped: 0, shares: [] };
  const slowest = Math.max(...stations.map((s) => s.meanSec));
  const longestRepair = Math.max(...stations.map((s) => s.mttrSec));
  // Warm-up long enough to fill the buffers; the 0.37 offset keeps the window from lining up with a
  // perfectly regular cycle, where a part landing exactly on the boundary would be counted inconsistently.
  const warmup = slowest * (m * (buffer + 1) + 20.37) + 3 * longestRepair;
  const end = warmup + shiftSec;
  const B = Math.max(0, Math.floor(buffer));

  // dep[i]: departure of every part station i has worked on; good[i]: departures of its good parts.
  const dep: number[][] = stations.map(() => []);
  const good: number[][] = stations.map(() => []);
  // Operating time left until each station's next failure.
  const ttf = stations.map((s) => (s.mtbfSec > 0 ? expo(s.mtbfSec, failRand) : Infinity));
  const busy = new Array(m).fill(0);
  const down = new Array(m).fill(0);
  const blocked = new Array(m).fill(0);
  const clip = (a: number, b: number) => Math.max(0, Math.min(b, end) - Math.max(a, warmup));
  let units = 0;
  let scrapped = 0;

  for (;;) {
    // Follow one new part down the line until it leaves or is scrapped.
    for (let i = 0; i < m; i++) {
      const st = stations[i];
      const k = dep[i].length;
      const arrive = i === 0 ? 0 : good[i - 1][good[i - 1].length - 1];
      const start = Math.max(arrive, k === 0 ? 0 : dep[i][k - 1]);
      let left = lognormal(st.meanSec, st.cv, rand);
      let t = start;
      while (ttf[i] < left) {
        busy[i] += clip(t, t + ttf[i]);
        t += ttf[i];
        left -= ttf[i];
        const repair = expo(st.mttrSec, failRand);
        down[i] += clip(t, t + repair);
        t += repair;
        ttf[i] = expo(st.mtbfSec, failRand);
      }
      busy[i] += clip(t, t + left);
      ttf[i] -= left;
      const done = t + left;

      if (st.scrap > 0 && scrapRand() < st.scrap) {
        dep[i].push(done);
        if (done > warmup && done <= end) scrapped++;
        break;
      }
      // Leaving needs room downstream: the part B+1 ahead of this one must have left station i+1.
      let out = done;
      if (i < m - 1) {
        const j = good[i].length - B - 1;
        if (j >= 0) out = Math.max(out, dep[i + 1][j]);
      }
      blocked[i] += clip(done, out);
      dep[i].push(out);
      good[i].push(out);
      if (i === m - 1 && out > warmup && out <= end) units++;
    }
    if (dep[0][dep[0].length - 1] > end) break;
  }

  const shares = stations.map((_, i) => {
    const b = busy[i] / shiftSec;
    const d = down[i] / shiftSec;
    const bl = blocked[i] / shiftSec;
    return { busy: b, down: d, blocked: bl, starved: Math.max(0, 1 - b - d - bl) };
  });
  return { units, scrapped, shares };
}

export interface SimResult {
  runs: number;
  units: number[];
  mean: number;
  p10: number;
  p50: number;
  p90: number;
  min: number;
  max: number;
  /** Share of shifts that meet demand. */
  pMeetDemand: number;
  /** Average parts scrapped per shift. */
  scrapped: number;
  /** Average share of time per station. */
  shares: StationTimeShares[];
  /** Deterministic capacity for comparison (no variation). */
  deterministic: number;
}

const quantile = (sorted: number[], q: number) => {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};

/** Run many independent shifts. */
export function simulate(cfg: SimConfig): SimResult {
  const rand = rng(cfg.seed);
  const failRand = rng(cfg.seed ^ 0x5bd1e995);
  const scrapRand = rng(cfg.seed ^ 0x27d4eb2f);
  const units: number[] = [];
  const m = cfg.stations.length;
  const acc: StationTimeShares[] = cfg.stations.map(() => ({ busy: 0, down: 0, blocked: 0, starved: 0 }));
  let scrapped = 0;
  for (let r = 0; r < cfg.runs; r++) {
    const res = simulateShift(cfg.stations, cfg.buffer, cfg.shiftSec, rand, failRand, scrapRand);
    units.push(res.units);
    scrapped += res.scrapped;
    res.shares.forEach((s, i) => {
      acc[i].busy += s.busy;
      acc[i].down += s.down;
      acc[i].blocked += s.blocked;
      acc[i].starved += s.starved;
    });
  }
  const sorted = [...units].sort((a, b) => a - b);
  const runs = Math.max(cfg.runs, 1);
  const slowest = m ? Math.max(...cfg.stations.map((s) => s.meanSec)) : 0;
  return {
    runs: cfg.runs,
    units,
    mean: units.reduce((a, b) => a + b, 0) / runs,
    p10: quantile(sorted, 0.1),
    p50: quantile(sorted, 0.5),
    p90: quantile(sorted, 0.9),
    min: sorted[0] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    pMeetDemand: units.filter((u) => u >= cfg.demandUnits).length / runs,
    scrapped: scrapped / runs,
    shares: acc.map((a) => ({ busy: a.busy / runs, down: a.down / runs, blocked: a.blocked / runs, starved: a.starved / runs })),
    deterministic: slowest > 0 ? Math.floor(cfg.shiftSec / slowest + 1e-9) : 0,
  };
}

/** Simulation inputs for a line with a given default CV and buffer. */
export function simConfigFor(
  line: LineConfig,
  opts: {
    defaultCv: number;
    buffer: number;
    runs: number;
    seed?: number;
    overrides?: Record<string, number>;
    losses?: { breakdowns: boolean; scrap: boolean };
  },
): SimConfig | null {
  const a = analyzeLine(line);
  if (!a.valid || line.stations.length === 0) return null;
  return {
    stations: simStations(line, opts.defaultCv, opts.overrides, opts.losses),
    buffer: opts.buffer,
    shiftSec: a.netSeconds,
    demandUnits: line.demandUnits,
    runs: opts.runs,
    seed: opts.seed ?? 42,
  };
}

/** Mean output and chance of meeting demand for buffer sizes 0..maxBuffer. */
export function bufferSweep(cfg: SimConfig, maxBuffer: number): { buffer: number; mean: number; pMeetDemand: number }[] {
  return Array.from({ length: maxBuffer + 1 }, (_, b) => {
    const r = simulate({ ...cfg, buffer: b });
    return { buffer: b, mean: r.mean, pMeetDemand: r.pMeetDemand };
  });
}

/** Histogram bins of whole units. */
export function histogram(values: number[], maxBins = 24): { from: number; to: number; count: number }[] {
  if (values.length === 0) return [];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const width = Math.max(1, Math.ceil((hi - lo + 1) / maxBins));
  const bins: { from: number; to: number; count: number }[] = [];
  for (let f = lo; f <= hi; f += width) bins.push({ from: f, to: f + width - 1, count: 0 });
  for (const v of values) bins[Math.min(bins.length - 1, Math.floor((v - lo) / width))].count++;
  return bins;
}

/** True when any station has breakdown or scrap data. */
export function hasLossData(line: LineConfig): boolean {
  return line.stations.some(
    (s) => s.reliability && ((s.reliability.mtbfMin > 0 && s.reliability.mttrMin > 0) || s.reliability.scrapPct > 0),
  );
}

export interface OeeBreakdown {
  /** Ideal output: the slowest station's rate over net production time, with no losses. */
  ideal: number;
  /** After breakdowns (no variation, no scrap). */
  afterAvailability: number;
  /** After breakdowns and cycle-time variation, with blocking and starvation. */
  afterPerformance: number;
  /** Good units: after scrap too. */
  good: number;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
  /** The full run (all losses), for the distribution and station states. */
  full: SimResult;
}

/**
 * OEE of the line from its inputs, by adding losses one at a time on the same random numbers:
 *   Availability = output with breakdowns ÷ ideal
 *   Performance  = output with breakdowns and variation ÷ output with breakdowns
 *   Quality      = good output ÷ output with breakdowns and variation
 * so OEE = A × P × Q = good ÷ ideal exactly. Ideal uses the slowest station, so OEE is the line's.
 */
export function oeeBreakdown(
  line: LineConfig,
  opts: { defaultCv: number; buffer: number; runs: number; seed?: number; overrides?: Record<string, number> },
): OeeBreakdown | null {
  const base = simConfigFor(line, opts);
  if (!base) return null;
  const run = (breakdowns: boolean, variation: boolean, scrap: boolean) => {
    const stations = simStations(line, opts.defaultCv, opts.overrides, { breakdowns, scrap }).map((s) => (variation ? s : { ...s, cv: 0 }));
    return simulate({ ...base, stations });
  };
  const ideal = simulate({
    ...base,
    stations: base.stations.map((s) => ({ ...s, cv: 0, mtbfSec: 0, mttrSec: 0, scrap: 0 })),
    runs: 1,
  }).deterministic;
  const a = run(true, false, false).mean;
  const p = run(true, true, false).mean;
  const full = run(true, true, true);
  const ratio = (x: number, y: number) => (y > 0 ? Math.min(1, x / y) : 0);
  const availability = ratio(a, ideal);
  const performance = ratio(p, a);
  const quality = ratio(full.mean, p);
  return {
    ideal,
    afterAvailability: a,
    afterPerformance: p,
    good: full.mean,
    availability,
    performance,
    quality,
    oee: availability * performance * quality,
    full,
  };
}

/** A station's inherent availability, MTBF ÷ (MTBF + MTTR). */
export function inherentAvailability(mtbfMin: number, mttrMin: number): number {
  return mtbfMin > 0 && mttrMin > 0 ? mtbfMin / (mtbfMin + mttrMin) : 1;
}
