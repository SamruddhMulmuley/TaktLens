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
 *
 * Recursion, for part n at station i (D = departure, C = completion, S = start, t = cycle):
 *   S[i][n] = max(D[i−1][n], D[i][n−1])        arrival, and station free
 *   C[i][n] = S[i][n] + t
 *   D[i][n] = max(C[i][n], D[i+1][n−B−1])      wait for room downstream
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
export function simStations(line: LineConfig, defaultCv: number, overrides: Record<string, number> = {}): SimStation[] {
  return line.stations.map((s) => {
    const res = Math.max(1, s.resources || 1);
    // A study describes the station's current method: use its variation only while the cycle time
    // still matches its standard time (after a process change, the study no longer applies).
    const study = s.timeStudy ? analyzeTimeStudy(s.timeStudy) : null;
    const matches = study?.standardTime != null && Math.abs(Math.round(study.standardTime * 10) / 10 - s.cycleTimeSec) < 0.05;
    const studyCv = study?.valid && matches && study.n >= 2 && study.cv !== null ? study.cv : null;
    const custom = overrides[s.id];
    const cv = custom ?? studyCv ?? defaultCv;
    return {
      id: s.id,
      name: s.name,
      meanSec: s.cycleTimeSec / res,
      cv,
      cvSource: custom !== undefined ? 'custom' : studyCv !== null ? 'study' : 'default',
    };
  });
}

export interface StationTimeShares {
  busy: number;
  blocked: number;
  starved: number;
}

export interface ShiftResult {
  units: number;
  /** Share of the shift each station spent working, blocked by a full buffer, or starved. */
  shares: StationTimeShares[];
}

/** Simulate one shift in steady state. */
export function simulateShift(stations: SimStation[], buffer: number, shiftSec: number, rand: () => number): ShiftResult {
  const m = stations.length;
  if (m === 0 || !(shiftSec > 0)) return { units: 0, shares: [] };
  const slowest = Math.max(...stations.map((s) => s.meanSec));
  // Warm-up long enough to fill the buffers; the 0.37 offset keeps the window from lining up with a
  // perfectly regular cycle, where a part landing exactly on the boundary would be counted inconsistently.
  const warmup = slowest * (m * (buffer + 1) + 20.37);
  const end = warmup + shiftSec;
  const B = Math.max(0, Math.floor(buffer));

  // D[i] holds departure times of all parts so far at station i.
  const D: number[][] = stations.map(() => []);
  const busy = new Array(m).fill(0);
  const blocked = new Array(m).fill(0);
  const clip = (a: number, b: number) => Math.max(0, Math.min(b, end) - Math.max(a, warmup));
  let units = 0;

  for (let n = 0; ; n++) {
    const C: number[] = [];
    // Forward pass: start and completion times.
    for (let i = 0; i < m; i++) {
      const arrive = i === 0 ? 0 : D[i - 1][n];
      const free = n === 0 ? 0 : D[i][n - 1];
      const start = Math.max(arrive, free);
      const t = lognormal(stations[i].meanSec, stations[i].cv, rand);
      C[i] = start + t;
      busy[i] += clip(start, C[i]);
      // Departure needs room downstream: part n−B−1 must have left station i+1.
      let dep = C[i];
      if (i < m - 1) {
        const k = n - B - 1;
        if (k >= 0) dep = Math.max(dep, D[i + 1][k]);
      }
      D[i][n] = dep;
      blocked[i] += clip(C[i], dep);
    }
    // Station i's departure for part n depends on station i+1's departure for part n−B−1,
    // which is already known, so one forward pass per part is enough.
    const out = D[m - 1][n];
    if (out > warmup && out <= end) units++;
    if (D[0][n] > end) break;
  }

  const shares = stations.map((_, i) => {
    const b = busy[i] / shiftSec;
    const bl = blocked[i] / shiftSec;
    return { busy: b, blocked: bl, starved: Math.max(0, 1 - b - bl) };
  });
  return { units, shares };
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
  const units: number[] = [];
  const m = cfg.stations.length;
  const acc: StationTimeShares[] = cfg.stations.map(() => ({ busy: 0, blocked: 0, starved: 0 }));
  for (let r = 0; r < cfg.runs; r++) {
    const res = simulateShift(cfg.stations, cfg.buffer, cfg.shiftSec, rand);
    units.push(res.units);
    res.shares.forEach((s, i) => {
      acc[i].busy += s.busy;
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
    shares: acc.map((a) => ({ busy: a.busy / runs, blocked: a.blocked / runs, starved: a.starved / runs })),
    deterministic: slowest > 0 ? Math.floor(cfg.shiftSec / slowest + 1e-9) : 0,
  };
}

/** Simulation inputs for a line with a given default CV and buffer. */
export function simConfigFor(
  line: LineConfig,
  opts: { defaultCv: number; buffer: number; runs: number; seed?: number; overrides?: Record<string, number> },
): SimConfig | null {
  const a = analyzeLine(line);
  if (!a.valid || line.stations.length === 0) return null;
  return {
    stations: simStations(line, opts.defaultCv, opts.overrides),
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
