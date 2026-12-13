import type { LineAnalysis, LineConfig, StationResult } from './types';

/** Formula traces shown in "Show calculation" panels. Kept out of the UI so they can be tested. */

export const n = (v: number, digits = 2) => v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

export interface Trace {
  label: string;
  formula: string;
  substitution: string;
  result: string;
}

export function netTimeTrace(line: LineConfig, a: LineAnalysis): Trace {
  return {
    label: 'Net production time',
    formula: 'shift length − scheduled breaks − other planned non-production',
    substitution: `${n(line.shiftMinutes)} − ${n(line.breakMinutes)} − ${n(line.otherPlannedMinutes)} min`,
    result: `${n(a.netMinutes)} min = ${n(a.netSeconds)} s`,
  };
}

export function taktTrace(line: LineConfig, a: LineAnalysis): Trace {
  return {
    label: 'Takt time',
    formula: 'net production seconds ÷ demand',
    substitution: `${n(a.netSeconds)} s ÷ ${n(line.demandUnits)} units`,
    result: a.taktSec === null ? 'Unavailable (demand is 0)' : `${n(a.taktSec)} s/unit`,
  };
}

export function stationTrace(a: LineAnalysis, s: StationResult): Trace {
  const res = s.resources > 1 ? ` × ${s.resources} resources` : '';
  return {
    label: `${s.name} capacity`,
    formula: s.resources > 1 ? 'net seconds ÷ single-resource cycle time × parallel resources' : 'net seconds ÷ cycle time',
    substitution: `${n(a.netSeconds)} s ÷ ${n(s.cycleTimeSec)} s/unit${res}`,
    result: `${n(s.capacityRate)} units → ${n(s.capacityUnits)} whole units`,
  };
}

export function lineCapacityTrace(a: LineAnalysis): Trace {
  const limiting = a.stations.filter((s) => s.isBottleneck);
  return {
    label: 'Line capacity',
    formula: 'minimum station capacity (compared unrounded)',
    substitution: `min(${a.stations.map((s) => n(s.capacityRate)).join(', ')})`,
    result:
      a.lineCapacityRate === null
        ? '—'
        : `${n(a.lineCapacityRate)} units → ${n(a.lineCapacityUnits!)} whole units, set by ${limiting.map((s) => s.name).join(' + ')}`,
  };
}

export function gapTrace(line: LineConfig, a: LineAnalysis): Trace {
  const g = a.demandGap;
  return {
    label: 'Demand gap',
    formula: 'line capacity (whole units) − demand',
    substitution: `${n(a.lineCapacityUnits ?? 0)} − ${n(line.demandUnits)}`,
    result: g === null ? '—' : g < 0 ? `${n(g)} (shortfall)` : g > 0 ? `+${n(g)} (spare capacity)` : '0 (meets demand)',
  };
}
