/**
 * Domain types for the line capacity model.
 * All durations entered by users are in the units named on each field;
 * the engine converts to seconds internally.
 */

import type { WorkElement } from './balance';
import type { TimeStudy } from './timestudy';

export interface Station {
  /** Stable identifier. Survives renames and reordering. */
  id: string;
  name: string;
  /** Representative cycle time of ONE resource, in seconds per unit. */
  cycleTimeSec: number;
  /**
   * Identical parallel resources that can run concurrently (default 1).
   * Assumes the work, staffing and material can actually support them.
   */
  resources: number;
  /** Optional stopwatch time study backing the cycle time. */
  timeStudy?: TimeStudy;
  /** Optional breakdown and scrap data, for simulation and OEE. */
  reliability?: Reliability;
}

export interface Reliability {
  /** Mean operating time between failures, minutes (0 = not tracked). */
  mtbfMin: number;
  /** Mean time to repair, minutes. */
  mttrMin: number;
  /** Share of parts scrapped at this station, %. */
  scrapPct: number;
}

export interface LineConfig {
  name: string;
  shiftMinutes: number;
  breakMinutes: number;
  /** Other planned non-production time: meetings, planned setup/changeover, cleanup. */
  otherPlannedMinutes: number;
  /** Target units per shift. */
  demandUnits: number;
  /**
   * True if the cycle-time inputs already include an allowance for setup or
   * downtime. Used to warn about double counting planned losses.
   */
  cycleTimesIncludeAllowances: boolean;
  /** Sequential order: index 0 is the first station. */
  stations: Station[];
  /** Optional work elements for line balancing, each assigned to a station. */
  elements?: WorkElement[];
  /** What a unit is worth and how often the line runs, for valuing scenarios. */
  economics?: Economics;
}

export interface ValidationIssue {
  /** Field path, e.g. "shiftMinutes" or "stations.st-3.cycleTimeSec". */
  field: string;
  message: string;
}

export interface StationResult {
  id: string;
  name: string;
  position: number;
  cycleTimeSec: number;
  resources: number;
  /** Combined effective cycle time of the station: cycle / resources. */
  effectiveCycleSec: number;
  /** Unrounded capacity in units per shift. Used for bottleneck detection. */
  capacityRate: number;
  /** Whole units per shift (rounded down). Used for reporting. */
  capacityUnits: number;
  /** Effective cycle / takt. >1 means the station cannot keep pace with demand. Null when takt is unavailable. */
  loadVsTakt: number | null;
  isBottleneck: boolean;
}

export type GapStatus = 'shortfall' | 'meets' | 'spare';

export interface LineAnalysis {
  valid: boolean;
  issues: ValidationIssue[];
  warnings: string[];
  netSeconds: number;
  netMinutes: number;
  /** Seconds per unit, or null when demand is zero (takt unavailable). */
  taktSec: number | null;
  stations: StationResult[];
  /** Null when the line has no stations. */
  lineCapacityRate: number | null;
  lineCapacityUnits: number | null;
  bottleneckIds: string[];
  /** lineCapacityUnits - demandUnits. Null when there are no stations. */
  demandGap: number | null;
  gapStatus: GapStatus | null;
  /** Plain-language explanation of the result. */
  summary: string;
}

export type ConstraintChange = 'stayed' | 'moved' | 'shared' | 'none';

export interface ScenarioComparison {
  baseline: LineAnalysis;
  scenario: LineAnalysis;
  /** Change in whole units per shift. Null if either side cannot be calculated. */
  deltaUnits: number | null;
  constraintChange: ConstraintChange;
  constraintSummary: string;
  /** Station-level differences in inputs between baseline and scenario. */
  changes: string[];
  /** Plain-language verdict. */
  verdict: string;
}

export interface Economics {
  /** Contribution margin per extra unit sold. */
  unitMargin: number;
  shiftsPerYear: number;
}

export interface Investment {
  /** One-time cost of the change (equipment, tooling, training). */
  capex: number;
  /** Extra running cost per shift (e.g. an added operator). */
  costPerShift: number;
}

export interface Scenario {
  id: string;
  name: string;
  /** The proposed process change, in the user's words. */
  processChange: string;
  /** Frozen copy of the line this scenario was created from. */
  baseline: LineConfig;
  /** The edited line. */
  line: LineConfig;
  /** What the change costs; optional. */
  investment?: Investment;
  createdAt: string;
  updatedAt: string;
}
