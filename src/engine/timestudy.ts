/**
 * Stopwatch time study: observed readings → normal time → standard time,
 * with outlier flags and a sample-size adequacy check. Pure functions, no UI.
 *
 *   Normal time   = mean observed time × performance rating
 *   Standard time = normal time × (1 + allowance)        (allowance as % of normal time), or
 *                   normal time ÷ (1 − allowance)        (allowance as % of the working shift)
 *   Readings needed n' = (t · s ÷ (e · x̄))²              (t with n − 1 degrees of freedom)
 */

export interface Observation {
  /** Observed time for one cycle, seconds. */
  value: number;
  /** Excluded from the mean (e.g. an abnormal cycle with a foreign element). */
  excluded: boolean;
  note?: string;
}

export type AllowanceBasis = 'normal' | 'shift';
export type Confidence = 90 | 95 | 99;

export interface TimeStudy {
  observations: Observation[];
  /** Performance rating, % (100 = normal pace). */
  ratingPct: number;
  /** Personal, fatigue and delay (PF&D) allowance, %. */
  allowancePct: number;
  allowanceBasis: AllowanceBasis;
  confidencePct: Confidence;
  /** Desired accuracy, ± % of the mean. */
  accuracyPct: number;
}

export interface TimeStudyResult {
  valid: boolean;
  issues: string[];
  warnings: string[];
  /** Readings used (not excluded). */
  n: number;
  nTotal: number;
  mean: number | null;
  median: number | null;
  /** Sample standard deviation (n − 1). */
  stdDev: number | null;
  /** Coefficient of variation, stdDev ÷ mean. */
  cv: number | null;
  min: number | null;
  max: number | null;
  /** Tukey fences (Q1 − 1.5·IQR, Q3 + 1.5·IQR) over all readings. Null with fewer than 4 readings. */
  fences: { low: number; high: number } | null;
  /** Indices of readings outside the fences. */
  outlierIndices: number[];
  normalTime: number | null;
  standardTime: number | null;
  /** t (or z) value used for the sample-size check. */
  tValue: number | null;
  /** Estimated readings needed for the chosen confidence and accuracy (rounded up). */
  requiredN: number | null;
  adequate: boolean | null;
}

export function defaultTimeStudy(): TimeStudy {
  return { observations: [], ratingPct: 100, allowancePct: 12, allowanceBasis: 'normal', confidencePct: 95, accuracyPct: 5 };
}

// Two-sided Student t critical values by degrees of freedom (1–30); larger df use the normal z.
const T_TABLE: Record<Confidence, number[]> = {
  90: [
    6.314, 2.92, 2.353, 2.132, 2.015, 1.943, 1.895, 1.86, 1.833, 1.812, 1.796, 1.782, 1.771, 1.761, 1.753, 1.746, 1.74, 1.734, 1.729, 1.725,
    1.721, 1.717, 1.714, 1.711, 1.708, 1.706, 1.703, 1.701, 1.699, 1.697,
  ],
  95: [
    12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093,
    2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
  ],
  99: [
    63.657, 9.925, 5.841, 4.604, 4.032, 3.707, 3.499, 3.355, 3.25, 3.169, 3.106, 3.055, 3.012, 2.977, 2.947, 2.921, 2.898, 2.878, 2.861,
    2.845, 2.831, 2.819, 2.807, 2.797, 2.787, 2.779, 2.771, 2.763, 2.756, 2.75,
  ],
};
const Z: Record<Confidence, number> = { 90: 1.645, 95: 1.96, 99: 2.576 };

export function tCritical(confidence: Confidence, df: number): number {
  if (df < 1) return NaN;
  return df <= 30 ? T_TABLE[confidence][df - 1] : Z[confidence];
}

/** Quantile with linear interpolation between order statistics (same as Excel QUARTILE.INC). */
export function quantile(sorted: number[], p: number): number {
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  return sorted[lo] + (h - lo) * ((sorted[lo + 1] ?? sorted[lo]) - sorted[lo]);
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function analyzeTimeStudy(study: TimeStudy): TimeStudyResult {
  const issues: string[] = [];
  const warnings: string[] = [];
  const all = study.observations;

  all.forEach((o, i) => {
    if (!finite(o.value) || o.value <= 0) issues.push(`Reading ${i + 1} must be a time greater than 0 seconds.`);
  });
  if (!finite(study.ratingPct) || study.ratingPct <= 0) issues.push('Performance rating must be greater than 0%.');
  else if (study.ratingPct < 60 || study.ratingPct > 150)
    warnings.push(`A ${study.ratingPct}% performance rating is unusual. Most ratings fall between 80% and 120%.`);
  if (!finite(study.allowancePct) || study.allowancePct < 0) issues.push('Allowance cannot be negative.');
  else if (study.allowanceBasis === 'shift' && study.allowancePct >= 100) issues.push('A shift-based allowance must be below 100%.');
  if (!finite(study.accuracyPct) || study.accuracyPct <= 0) issues.push('Accuracy must be greater than 0%.');

  const used = all.filter((o) => !o.excluded).map((o) => o.value);
  const n = used.length;
  const empty: TimeStudyResult = {
    valid: false,
    issues,
    warnings,
    n,
    nTotal: all.length,
    mean: null,
    median: null,
    stdDev: null,
    cv: null,
    min: null,
    max: null,
    fences: null,
    outlierIndices: [],
    normalTime: null,
    standardTime: null,
    tValue: null,
    requiredN: null,
    adequate: null,
  };
  if (issues.length) return empty;
  if (n === 0) return { ...empty, issues: ['Add at least one reading to calculate a standard time.'] };

  const mean = used.reduce((a, b) => a + b, 0) / n;
  const sortedUsed = [...used].sort((a, b) => a - b);
  const median = quantile(sortedUsed, 0.5);
  const stdDev = n >= 2 ? Math.sqrt(used.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1)) : null;

  // Outlier flags use every reading, so an excluded reading still shows why it was excluded.
  let fences: TimeStudyResult['fences'] = null;
  let outlierIndices: number[] = [];
  if (all.length >= 4) {
    const sortedAll = all.map((o) => o.value).sort((a, b) => a - b);
    const q1 = quantile(sortedAll, 0.25);
    const q3 = quantile(sortedAll, 0.75);
    const iqr = q3 - q1;
    fences = { low: q1 - 1.5 * iqr, high: q3 + 1.5 * iqr };
    outlierIndices = all.flatMap((o, i) => (o.value < fences!.low || o.value > fences!.high ? [i] : []));
  }
  const unhandled = outlierIndices.filter((i) => !all[i].excluded).length;
  if (unhandled > 0)
    warnings.push(
      `${unhandled} reading${unhandled > 1 ? 's look' : ' looks'} abnormal. If the cycle included a foreign element (a dropped part, a fault), exclude it; if it's normal variation, keep it.`,
    );

  const normalTime = mean * (study.ratingPct / 100);
  const a = study.allowancePct / 100;
  const standardTime = study.allowanceBasis === 'normal' ? normalTime * (1 + a) : normalTime / (1 - a);

  let tValue: number | null = null;
  let requiredN: number | null = null;
  let adequate: boolean | null = null;
  if (stdDev !== null) {
    tValue = tCritical(study.confidencePct, n - 1);
    const e = study.accuracyPct / 100;
    requiredN = Math.max(1, Math.ceil(((tValue * stdDev) / (e * mean)) ** 2 - 1e-9));
    adequate = n >= requiredN;
  } else {
    warnings.push('Take at least 2 readings to check whether the sample is large enough.');
  }

  return {
    valid: true,
    issues,
    warnings,
    n,
    nTotal: all.length,
    mean,
    median,
    stdDev,
    cv: stdDev === null ? null : stdDev / mean,
    min: sortedUsed[0],
    max: sortedUsed[n - 1],
    fences,
    outlierIndices,
    normalTime,
    standardTime,
    tValue,
    requiredN,
    adequate,
  };
}

/** Parse pasted readings: numbers separated by spaces, commas, semicolons, tabs or new lines. */
export function parseReadings(text: string): { values: number[]; rejected: string[] } {
  const tokens = text
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const values: number[] = [];
  const rejected: string[] = [];
  for (const t of tokens) {
    const v = Number(t);
    if (Number.isFinite(v) && v > 0) values.push(v);
    else rejected.push(t);
  }
  return { values, rejected };
}

/** Standard time rounded to 0.1 s, the precision applied to a station's cycle time. */
export const roundCycle = (v: number) => Math.round(v * 10) / 10;
