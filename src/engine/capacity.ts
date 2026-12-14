import type { ConstraintChange, GapStatus, LineAnalysis, LineConfig, ScenarioComparison, StationResult, ValidationIssue } from './types';

/** Relative tolerance for comparing unrounded capacity rates (floating-point noise only). */
const TIE_TOLERANCE = 1e-9;

const isFiniteNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function ratesTie(a: number, b: number): boolean {
  return Math.abs(a - b) <= TIE_TOLERANCE * Math.max(1, Math.abs(a), Math.abs(b));
}

/** Rule 1: net production time in seconds. */
export function netProductionSeconds(line: Pick<LineConfig, 'shiftMinutes' | 'breakMinutes' | 'otherPlannedMinutes'>): number {
  return (line.shiftMinutes - line.breakMinutes - line.otherPlannedMinutes) * 60;
}

/** Rule 2: takt time, seconds per unit. Null when demand is zero. */
export function taktSeconds(netSeconds: number, demandUnits: number): number | null {
  if (demandUnits <= 0) return null;
  return netSeconds / demandUnits;
}

/** Rule 3: unrounded station capacity, units per shift. */
export function stationCapacityRate(availableSeconds: number, cycleTimeSec: number, resources = 1): number {
  return (availableSeconds / cycleTimeSec) * resources;
}

/** Rule 7: input validation. */
export function validateLine(line: LineConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const nonNegative = (field: keyof LineConfig, label: string) => {
    const v = line[field];
    if (!isFiniteNumber(v)) issues.push({ field, message: `${label} must be a number.` });
    else if (v < 0) issues.push({ field, message: `${label} cannot be negative.` });
  };

  if (!isFiniteNumber(line.shiftMinutes) || line.shiftMinutes <= 0) {
    issues.push({ field: 'shiftMinutes', message: 'Shift length must be greater than 0 minutes.' });
  }
  nonNegative('breakMinutes', 'Scheduled breaks');
  nonNegative('otherPlannedMinutes', 'Other planned non-production time');
  nonNegative('demandUnits', 'Demand');
  if (isFiniteNumber(line.demandUnits) && line.demandUnits >= 0 && !Number.isInteger(line.demandUnits)) {
    issues.push({ field: 'demandUnits', message: 'Demand must be a whole number of units.' });
  }

  if (issues.length === 0 && netProductionSeconds(line) <= 0) {
    issues.push({
      field: 'otherPlannedMinutes',
      message: `Breaks and planned non-production time (${line.breakMinutes + line.otherPlannedMinutes} min) leave no production time in a ${line.shiftMinutes}-min shift.`,
    });
  }

  const seen = new Set<string>();
  line.stations.forEach((s, i) => {
    const label = s.name?.trim() || `Station ${i + 1}`;
    const base = `stations.${s.id}`;
    if (!s.id) issues.push({ field: `${base}.id`, message: `${label}: missing station ID.` });
    else if (seen.has(s.id)) issues.push({ field: `${base}.id`, message: `${label}: duplicate station ID "${s.id}".` });
    seen.add(s.id);
    if (!s.name?.trim()) issues.push({ field: `${base}.name`, message: `Station ${i + 1}: name is required.` });
    if (!isFiniteNumber(s.cycleTimeSec) || s.cycleTimeSec <= 0) {
      issues.push({ field: `${base}.cycleTimeSec`, message: `${label}: cycle time must be greater than 0 seconds.` });
    }
    if (!isFiniteNumber(s.resources) || !Number.isInteger(s.resources) || s.resources < 1) {
      issues.push({ field: `${base}.resources`, message: `${label}: parallel resources must be a whole number of at least 1.` });
    }
  });
  return issues;
}

const fmt = (n: number, digits = 1) =>
  Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

export function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

function gapStatusOf(gap: number): GapStatus {
  if (gap < 0) return 'shortfall';
  if (gap > 0) return 'spare';
  return 'meets';
}

export function describeGap(gap: number, demand: number): string {
  if (gap < 0) return `Demand is ${fmt(demand)}, leaving a shortfall of ${fmt(-gap)} units.`;
  if (gap > 0) return `Demand is ${fmt(demand)}, leaving ${fmt(gap)} units of spare capacity.`;
  return `This exactly meets demand of ${fmt(demand)} units.`;
}

/** Analyze one line: rules 1–7. Pure function, no UI dependencies. */
export function analyzeLine(line: LineConfig): LineAnalysis {
  const issues = validateLine(line);
  const warnings: string[] = [];
  const empty: LineAnalysis = {
    valid: false,
    issues,
    warnings,
    netSeconds: 0,
    netMinutes: 0,
    taktSec: null,
    stations: [],
    lineCapacityRate: null,
    lineCapacityUnits: null,
    bottleneckIds: [],
    demandGap: null,
    gapStatus: null,
    summary: '',
  };
  if (issues.length > 0) {
    return { ...empty, summary: `Fix ${issues.length} input ${issues.length === 1 ? 'issue' : 'issues'} to calculate capacity.` };
  }

  // Rule 6: apply each planned loss once; warn about possible double counting.
  if (line.cycleTimesIncludeAllowances && line.otherPlannedMinutes > 0) {
    warnings.push(
      'Cycle times are marked as already including setup/downtime allowances, and other planned non-production time is also deducted. Confirm the same loss is not counted twice.',
    );
  }

  const netSeconds = netProductionSeconds(line);
  const taktSec = taktSeconds(netSeconds, line.demandUnits);
  const base: LineAnalysis = { ...empty, valid: true, netSeconds, netMinutes: netSeconds / 60, taktSec };

  if (line.stations.length === 0) {
    return { ...base, summary: 'Add at least one station to estimate line capacity.' };
  }

  const stations: StationResult[] = line.stations.map((s, i) => {
    const effectiveCycleSec = s.cycleTimeSec / s.resources;
    const capacityRate = stationCapacityRate(netSeconds, s.cycleTimeSec, s.resources);
    return {
      id: s.id,
      name: s.name.trim(),
      position: i + 1,
      cycleTimeSec: s.cycleTimeSec,
      resources: s.resources,
      effectiveCycleSec,
      capacityRate,
      capacityUnits: Math.floor(capacityRate + TIE_TOLERANCE * capacityRate),
      loadVsTakt: taktSec === null ? null : effectiveCycleSec / taktSec,
      isBottleneck: false,
    };
  });

  // Rule 4: line capacity is the minimum unrounded station rate; ties use unrounded rates.
  const lineCapacityRate = Math.min(...stations.map((s) => s.capacityRate));
  const bottleneckIds = stations.filter((s) => ratesTie(s.capacityRate, lineCapacityRate)).map((s) => s.id);
  for (const s of stations) s.isBottleneck = bottleneckIds.includes(s.id);
  const lineCapacityUnits = Math.floor(lineCapacityRate + TIE_TOLERANCE * lineCapacityRate);

  // Rule 5: demand gap.
  const demandGap = lineCapacityUnits - line.demandUnits;
  const gapStatus = gapStatusOf(demandGap);

  const names = stations.filter((s) => s.isBottleneck).map((s) => s.name);
  const limiter =
    names.length === 1
      ? `${names[0]} limits the line to ${fmt(lineCapacityUnits)} units per shift.`
      : `${joinNames(names)} are tied as the constraint, limiting the line to ${fmt(lineCapacityUnits)} units per shift.`;
  const summary =
    line.demandUnits === 0
      ? `${limiter} No demand is set, so takt time is unavailable.`
      : `${limiter} ${describeGap(demandGap, line.demandUnits)}`;

  return {
    ...base,
    stations,
    lineCapacityRate,
    lineCapacityUnits,
    bottleneckIds,
    demandGap,
    gapStatus,
    summary,
  };
}

/** Human-readable list of input differences between two line configs. */
export function diffLines(a: LineConfig, b: LineConfig): string[] {
  const out: string[] = [];
  const num = (label: string, x: number, y: number, unit: string) => {
    if (x !== y) out.push(`${label}: ${fmt(x)} → ${fmt(y)} ${unit}`);
  };
  num('Shift length', a.shiftMinutes, b.shiftMinutes, 'min');
  num('Scheduled breaks', a.breakMinutes, b.breakMinutes, 'min');
  num('Other planned non-production', a.otherPlannedMinutes, b.otherPlannedMinutes, 'min');
  num('Demand', a.demandUnits, b.demandUnits, 'units');
  const aById = new Map(a.stations.map((s) => [s.id, s]));
  const bById = new Map(b.stations.map((s) => [s.id, s]));
  for (const s of b.stations) {
    const prev = aById.get(s.id);
    if (!prev) {
      out.push(`Added station ${s.name} (${fmt(s.cycleTimeSec)} s)`);
      continue;
    }
    if (prev.name !== s.name) out.push(`Renamed ${prev.name} → ${s.name}`);
    num(`${s.name} cycle time`, prev.cycleTimeSec, s.cycleTimeSec, 's');
    num(`${s.name} parallel resources`, prev.resources, s.resources, '');
  }
  for (const s of a.stations) if (!bById.has(s.id)) out.push(`Removed station ${s.name}`);
  const order = (l: LineConfig) =>
    l.stations
      .filter((s) => aById.has(s.id) && bById.has(s.id))
      .map((s) => s.id)
      .join('|');
  if (order(a) !== order(b)) out.push('Station sequence changed');
  return out.map((s) => s.replace(/ +$/, ''));
}

/** Compare a baseline line with a scenario line. */
export function compareLines(baselineLine: LineConfig, scenarioLine: LineConfig): ScenarioComparison {
  const baseline = analyzeLine(baselineLine);
  const scenario = analyzeLine(scenarioLine);
  const changes = diffLines(baselineLine, scenarioLine);

  const ok = baseline.lineCapacityUnits !== null && scenario.lineCapacityUnits !== null;
  const deltaUnits = ok ? scenario.lineCapacityUnits! - baseline.lineCapacityUnits! : null;

  const nameOf = (a: LineAnalysis, id: string) => a.stations.find((s) => s.id === id)?.name ?? id;
  const bNames = baseline.bottleneckIds.map((id) => nameOf(baseline, id));
  const sNames = scenario.bottleneckIds.map((id) => nameOf(scenario, id));

  let constraintChange: ConstraintChange = 'none';
  let constraintSummary = 'Constraint comparison is unavailable until both lines can be calculated.';
  if (ok) {
    const same =
      baseline.bottleneckIds.length === scenario.bottleneckIds.length &&
      baseline.bottleneckIds.every((id) => scenario.bottleneckIds.includes(id));
    if (scenario.bottleneckIds.length > 1) {
      constraintChange = 'shared';
      constraintSummary = same
        ? `The constraint is still shared by ${joinNames(sNames)}.`
        : `The constraint is now shared by ${joinNames(sNames)} (was ${joinNames(bNames)}).`;
    } else if (same) {
      constraintChange = 'stayed';
      constraintSummary = `The constraint stayed at ${sNames[0]}.`;
    } else {
      constraintChange = 'moved';
      constraintSummary = `The constraint moved from ${joinNames(bNames)} to ${sNames[0]}.`;
    }
  }

  let verdict = scenario.summary;
  if (ok && scenario.demandGap !== null) {
    const deltaText =
      deltaUnits === 0
        ? 'Output capacity does not change.'
        : `Output capacity ${deltaUnits! > 0 ? 'increases' : 'decreases'} by ${fmt(Math.abs(deltaUnits!))} units per shift (${fmt(baseline.lineCapacityUnits!)} → ${fmt(scenario.lineCapacityUnits!)}).`;
    const demand = scenarioLine.demandUnits;
    let outcome: string;
    if (demand === 0) outcome = 'No demand is set for the scenario.';
    else if (scenario.demandGap < 0)
      outcome = `The line still misses demand by ${fmt(-scenario.demandGap)} units; ${joinNames(sNames)} ${sNames.length > 1 ? 'remain the limiting stations' : 'is the remaining limiting station'}.`;
    else if (scenario.demandGap === 0) outcome = 'The line meets demand with no spare capacity.';
    else outcome = `The line meets demand with ${fmt(scenario.demandGap)} units of spare capacity.`;
    verdict = `${deltaText} ${constraintSummary} ${outcome}`;
  }

  return { baseline, scenario, deltaUnits, constraintChange, constraintSummary, changes, verdict };
}

/** Deep copy a line so a snapshot cannot be mutated through shared references. */
export function cloneLine(line: LineConfig): LineConfig {
  return {
    ...line,
    stations: line.stations.map((s) => ({
      ...s,
      ...(s.timeStudy ? { timeStudy: structuredClone(s.timeStudy) } : {}),
      ...(s.reliability ? { reliability: { ...s.reliability } } : {}),
    })),
    ...(line.elements ? { elements: line.elements.map((e) => ({ ...e, predecessors: [...e.predecessors] })) } : {}),
  };
}
