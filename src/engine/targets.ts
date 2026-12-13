import { analyzeLine, cloneLine, joinNames } from './capacity';
import type { ConstraintChange, LineAnalysis, LineConfig } from './types';

const EPS = 1e-9;

/** What each station needs in order for the line to meet demand. */
export interface StationTarget {
  id: string;
  name: string;
  /** Max single-resource cycle time that still keeps pace with takt: takt × resources. */
  targetCycleSec: number;
  /** Seconds to remove from the single-resource cycle (0 if already at or under target). */
  reductionSec: number;
  /** Identical parallel resources needed at the current cycle time: ⌈cycle ÷ takt⌉. */
  resourcesNeeded: number;
  meetsTakt: boolean;
}

/** Per-station targets. Empty when takt is unavailable (demand 0) or the analysis is invalid. */
export function stationTargets(a: LineAnalysis): StationTarget[] {
  if (!a.valid || a.taktSec === null) return [];
  const takt = a.taktSec;
  return a.stations.map((s) => {
    const targetCycleSec = takt * s.resources;
    const over = s.cycleTimeSec - targetCycleSec;
    return {
      id: s.id,
      name: s.name,
      targetCycleSec,
      reductionSec: over > EPS * targetCycleSec ? over : 0,
      resourcesNeeded: Math.max(1, Math.ceil(s.cycleTimeSec / takt - EPS)),
      meetsTakt: over <= EPS * targetCycleSec,
    };
  });
}

/**
 * Extra production minutes the current line would need to make `demand` units
 * at the constraint's rate (e.g. overtime). 0 when demand is already met.
 */
export function extraMinutesToMeetDemand(a: LineAnalysis, demand: number): number | null {
  if (!a.valid || a.stations.length === 0 || demand <= 0) return null;
  const slowest = Math.max(...a.stations.map((s) => s.effectiveCycleSec));
  const needed = (demand * slowest - a.netSeconds) / 60;
  return needed > EPS ? needed : 0;
}

/** Return a copy of the line with single-resource cycle times overridden by station ID. Unknown IDs are ignored. */
export function applyCycleOverrides(line: LineConfig, overrides: Record<string, number>): LineConfig {
  const next = cloneLine(line);
  next.stations = next.stations.map((s) => (s.id in overrides ? { ...s, cycleTimeSec: overrides[s.id] } : s));
  return next;
}

export interface PathStep {
  label: string;
  analysis: LineAnalysis;
  capacityUnits: number | null;
  /** Change from the previous step in whole units (null for the first step or invalid lines). */
  deltaUnits: number | null;
  constraintNames: string[];
  /** How the constraint changed from the previous step. 'none' for the first step. */
  constraintChange: ConstraintChange;
  demandGap: number | null;
}

/**
 * Improvement path: a sequence of line states (baseline first). Each step is a full line,
 * not an increment, so steps are never summed. Deltas compare consecutive steps.
 */
export function improvementPath(steps: { label: string; line: LineConfig }[]): PathStep[] {
  const out: PathStep[] = [];
  steps.forEach((st, i) => {
    const a = analyzeLine(st.line);
    const prev = out[i - 1];
    const names = a.stations.filter((s) => s.isBottleneck).map((s) => s.name);
    let change: ConstraintChange = 'none';
    if (prev && a.lineCapacityUnits !== null && prev.capacityUnits !== null) {
      const prevIds = prev.analysis.bottleneckIds;
      const same = prevIds.length === a.bottleneckIds.length && prevIds.every((id) => a.bottleneckIds.includes(id));
      change = a.bottleneckIds.length > 1 ? 'shared' : same ? 'stayed' : 'moved';
    }
    out.push({
      label: st.label,
      analysis: a,
      capacityUnits: a.lineCapacityUnits,
      deltaUnits: prev && prev.capacityUnits !== null && a.lineCapacityUnits !== null ? a.lineCapacityUnits - prev.capacityUnits : null,
      constraintNames: names,
      constraintChange: change,
      demandGap: a.demandGap,
    });
  });
  return out;
}

/** One-sentence story of a path, e.g. "300 → 350 → 360 units: Assembly, then Inspection, then Assembly + Inspection." */
export function describePath(path: PathStep[]): string {
  const valid = path.filter((p) => p.capacityUnits !== null);
  if (valid.length < 2) return 'Add at least one scenario to the path to see how the constraint moves.';
  const caps = valid.map((p) => p.capacityUnits).join(' → ');
  const constraints = valid.map((p) => joinNames(p.constraintNames)).join(', then ');
  const last = valid[valid.length - 1];
  const end =
    last.demandGap === null
      ? ''
      : last.demandGap < 0
        ? ` The last step is still ${-last.demandGap} units short.`
        : ' The last step meets demand.';
  return `${caps} units per shift. Constraint: ${constraints}.${end}`;
}
