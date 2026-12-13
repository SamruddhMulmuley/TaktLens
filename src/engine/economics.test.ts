import { describe, expect, it } from 'vitest';
import { analyzeLine } from './capacity';
import { demoLine, demoScenarios } from './demo';
import { DEFAULT_ECONOMICS, describePayback, money, scenarioValue } from './economics';

describe('scenario value', () => {
  const econ = DEFAULT_ECONOMICS; // $6 margin per unit, 480 shifts a year

  it('demo: rebalancing pays back in days, the fixture in months', () => {
    const base = analyzeLine(demoLine()).lineCapacityUnits;
    const rows = demoScenarios().map((s) => ({
      name: s.name[0],
      v: scenarioValue(base, analyzeLine(s.line).lineCapacityUnits, 360, econ, s.investment),
    }));
    const by = Object.fromEntries(rows.map((r) => [r.name, r.v]));
    expect(by.A.unitsGained).toBe(50);
    expect(by.A.annualValue).toBe(144000);
    expect(describePayback(by.A.paybackMonths)).toBe('3.3 months');
    expect(describePayback(by.B.paybackMonths)).toBe('3.8 months');
    expect(describePayback(by.T.paybackMonths)).toBe('1.3 months');
    expect(describePayback(by.C.paybackMonths)).toBe('4 days');
    expect(by.C.costPerUnitGained).toBeCloseTo(2000 / (60 * 480), 6);
  });

  it('only counts units that can be sold', () => {
    const v = scenarioValue(300, 420, 360, econ, { capex: 0, costPerShift: 0 });
    expect(v.unitsGained).toBe(60);
    expect(v.paybackMonths).toBe(0);
    expect(describePayback(v.paybackMonths)).toBe('Immediately');
  });

  it('running costs reduce the benefit; no net benefit means it never pays back', () => {
    // A second operator: +60 units but $400 a shift.
    const v = scenarioValue(300, 360, 360, econ, { capex: 5000, costPerShift: 400 });
    expect(v.netAnnual).toBe(60 * 6 * 480 - 400 * 480);
    expect(v.paybackMonths).toBeNull();
    expect(describePayback(v.paybackMonths)).toBe('Never');
    expect(scenarioValue(300, 290, 360, econ, undefined).unitsGained).toBe(-10);
  });

  it('formats money and long paybacks', () => {
    expect(money(144000)).toBe('$144,000');
    expect(money(0.14)).toBe('$0.14');
    expect(describePayback(30)).toBe('2.5 years');
  });
});
