/**
 * Value of a scenario: what the extra output is worth against what the change costs.
 *
 *   Sellable units      = min(capacity, demand)   (output above demand can't be sold)
 *   Units gained        = sellable(scenario) − sellable(baseline), per shift
 *   Annual value        = units gained × margin per unit × shifts per year
 *   Annual running cost = extra cost per shift × shifts per year
 *   Net annual benefit  = annual value − annual running cost
 *   Payback (months)    = one-time cost ÷ net annual benefit × 12
 */
import { analyzeLine } from './capacity';
import type { Economics, Investment, Scenario } from './types';

export const DEFAULT_ECONOMICS: Economics = { unitMargin: 6, shiftsPerYear: 480 };

export interface ScenarioValue {
  unitsGained: number;
  annualValue: number;
  annualRunningCost: number;
  netAnnual: number;
  /** Null when the change never pays back (no net benefit). 0 when it costs nothing up front. */
  paybackMonths: number | null;
  /** First-year cost per extra unit sold. Null with no units gained. */
  costPerUnitGained: number | null;
}

export function scenarioValue(
  baselineCapacity: number | null,
  scenarioCapacity: number | null,
  demand: number,
  econ: Economics,
  inv: Investment | undefined,
): ScenarioValue {
  const sellable = (cap: number | null) => Math.max(0, Math.min(cap ?? 0, demand));
  const unitsGained = sellable(scenarioCapacity) - sellable(baselineCapacity);
  const capex = Math.max(0, inv?.capex ?? 0);
  const perShift = Math.max(0, inv?.costPerShift ?? 0);
  const annualValue = unitsGained * econ.unitMargin * econ.shiftsPerYear;
  const annualRunningCost = perShift * econ.shiftsPerYear;
  const netAnnual = annualValue - annualRunningCost;
  const paybackMonths = netAnnual > 0 ? (capex / netAnnual) * 12 : null;
  const yearUnits = unitsGained * econ.shiftsPerYear;
  return {
    unitsGained,
    annualValue,
    annualRunningCost,
    netAnnual,
    paybackMonths,
    costPerUnitGained: yearUnits > 0 ? (capex + annualRunningCost) / yearUnits : null,
  };
}

/** "2.6 months", "11 days", "Immediately", "Never". */
export function describePayback(months: number | null): string {
  if (months === null) return 'Never';
  if (months === 0) return 'Immediately';
  if (months < 1) return `${Math.max(1, Math.round(months * 30.4))} days`;
  if (months < 24) return `${(Math.round(months * 10) / 10).toFixed(1)} months`;
  return `${(Math.round((months / 12) * 10) / 10).toFixed(1)} years`;
}

export const money = (v: number) =>
  v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 });

/** Value of a saved scenario against its own frozen baseline. */
export function valueOf(s: Pick<Scenario, 'baseline' | 'line' | 'investment'>, econ: Economics): ScenarioValue {
  return scenarioValue(
    analyzeLine(s.baseline).lineCapacityUnits,
    analyzeLine(s.line).lineCapacityUnits,
    s.line.demandUnits,
    econ,
    s.investment,
  );
}
