import { analyzeLine } from '../engine/capacity';
import { describePayback, money, valueOf } from '../engine/economics';
import { n } from '../engine/explain';
import type { Economics, Investment, Scenario } from '../engine/types';
import { NumberField } from './fields';

/** Cost of one scenario and what it earns back. */
export function InvestmentPanel({
  scenario,
  econ,
  onInvestmentChange,
  onEconomicsChange,
}: {
  scenario: Scenario;
  econ: Economics;
  onInvestmentChange: (inv: Investment) => void;
  onEconomicsChange: (e: Economics) => void;
}) {
  const inv = scenario.investment ?? { capex: 0, costPerShift: 0 };
  const v = valueOf(scenario, econ);
  const capped = (analyzeLine(scenario.line).lineCapacityUnits ?? 0) > scenario.line.demandUnits;

  return (
    <section className="panel value-panel">
      <h3>Cost and payback</h3>
      <div className="value-grid">
        <div className="value-inputs">
          <p className="field-group-label">This change</p>
          <label className="field">
            <span className="field-label">One-time cost ($)</span>
            <NumberField
              ariaLabel="One-time cost in dollars"
              value={inv.capex}
              min={0}
              step={500}
              width={120}
              onChange={(c) => Number.isFinite(c) && onInvestmentChange({ ...inv, capex: Math.max(0, c) })}
            />
          </label>
          <label className="field">
            <span className="field-label">Added cost per shift ($)</span>
            <NumberField
              ariaLabel="Extra running cost per shift in dollars"
              value={inv.costPerShift}
              min={0}
              step={10}
              width={120}
              onChange={(c) => Number.isFinite(c) && onInvestmentChange({ ...inv, costPerShift: Math.max(0, c) })}
            />
          </label>
          <p className="field-group-label">All scenarios</p>
          <label className="field">
            <span className="field-label">Margin per unit sold ($)</span>
            <NumberField
              ariaLabel="Margin per extra unit in dollars"
              value={econ.unitMargin}
              min={0}
              step={0.5}
              width={120}
              onChange={(m) => Number.isFinite(m) && onEconomicsChange({ ...econ, unitMargin: Math.max(0, m) })}
            />
          </label>
          <label className="field">
            <span className="field-label">Shifts per year</span>
            <NumberField
              ariaLabel="Shifts per year"
              value={econ.shiftsPerYear}
              min={0}
              step={10}
              width={120}
              onChange={(s) => Number.isFinite(s) && onEconomicsChange({ ...econ, shiftsPerYear: Math.max(0, Math.round(s)) })}
            />
          </label>
        </div>
        <div>
          <div className="kpi-row kpi-row-2">
            <div className="kpi">
              <div className="kpi-label">Payback</div>
              <div className={`kpi-value ${v.paybackMonths === null ? 'is-bad' : ''}`} data-testid="payback">
                {describePayback(v.paybackMonths)}
              </div>
              <div className="kpi-sub">
                {v.paybackMonths === null ? 'No net gain to recover the cost' : `on ${money(inv.capex)} up front`}
              </div>
            </div>
            <div className="kpi">
              <div className="kpi-label">Net benefit per year</div>
              <div className={`kpi-value ${v.netAnnual < 0 ? 'is-bad' : ''}`}>{money(v.netAnnual)}</div>
              <div className="kpi-sub">
                {v.unitsGained >= 0 ? '+' : ''}
                {n(v.unitsGained)} sellable units per shift
              </div>
            </div>
          </div>
          <table className="calc-table">
            <tbody>
              <tr>
                <td>Sellable units gained per shift</td>
                <td className="mono num-col">{n(v.unitsGained)}</td>
              </tr>
              <tr>
                <td>× margin × shifts per year</td>
                <td className="mono num-col">
                  × {money(econ.unitMargin)} × {n(econ.shiftsPerYear)}
                </td>
              </tr>
              <tr>
                <td>= Value of extra output per year</td>
                <td className="mono num-col">{money(v.annualValue)}</td>
              </tr>
              <tr>
                <td>− Running cost per year</td>
                <td className="mono num-col">{money(v.annualRunningCost)}</td>
              </tr>
              <tr className="calc-total">
                <td>= Net benefit per year</td>
                <td className="mono num-col">{money(v.netAnnual)}</td>
              </tr>
              <tr>
                <td>Payback = one-time cost ÷ net benefit × 12</td>
                <td className="mono num-col">{describePayback(v.paybackMonths)}</td>
              </tr>
              {v.costPerUnitGained !== null && (
                <tr>
                  <td>First-year cost per extra unit</td>
                  <td className="mono num-col">{money(v.costPerUnitGained)}</td>
                </tr>
              )}
            </tbody>
          </table>
          {capped && (
            <p className="small muted">Capacity above demand ({scenario.line.demandUnits} units) isn't counted: it can't be sold.</p>
          )}
        </div>
      </div>
    </section>
  );
}

/** All saved scenarios ranked by how quickly they pay back. */
export function PaybackRanking({ scenarios, econ, onOpen }: { scenarios: Scenario[]; econ: Economics; onOpen: (s: Scenario) => void }) {
  if (scenarios.length === 0) return null;
  const rows = scenarios
    .map((s) => ({ s, v: valueOf(s, econ) }))
    .sort((a, b) => (a.v.paybackMonths ?? Infinity) - (b.v.paybackMonths ?? Infinity) || b.v.netAnnual - a.v.netAnnual);
  const maxNet = Math.max(1, ...rows.map((r) => Math.abs(r.v.netAnnual)));
  return (
    <details className="panel payback-panel" open>
      <summary>
        <h3 className="inline">Which change pays back first?</h3>{' '}
        <span className="small muted">
          — saved scenarios ranked by payback, at {money(econ.unitMargin)} margin per unit and {n(econ.shiftsPerYear)} shifts a year
        </span>
      </summary>
      <table className="grid-table compact payback-table">
        <thead>
          <tr>
            <th>Scenario</th>
            <th className="num-col">Units gained / shift</th>
            <th className="num-col">One-time cost</th>
            <th className="num-col">Payback</th>
            <th>Net benefit per year</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ s, v }, i) => (
            <tr key={s.id}>
              <td>
                <button className="link-btn" onClick={() => onOpen(s)}>
                  {i === 0 && v.paybackMonths !== null && <span className="tag tag-ok">Fastest</span>} {s.name}
                </button>
              </td>
              <td className="num-col mono">
                {v.unitsGained > 0 ? '+' : ''}
                {n(v.unitsGained)}
              </td>
              <td className="num-col mono">{money(s.investment?.capex ?? 0)}</td>
              <td className="num-col mono">
                <strong>{describePayback(v.paybackMonths)}</strong>
              </td>
              <td>
                <span className="net-bar-wrap" title={money(v.netAnnual)}>
                  <span
                    className={`net-bar ${v.netAnnual < 0 ? 'is-neg' : ''}`}
                    style={{ width: `${(Math.abs(v.netAnnual) / maxNet) * 100}%` }}
                  />
                </span>
                <span className="mono small">{money(v.netAnnual)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
