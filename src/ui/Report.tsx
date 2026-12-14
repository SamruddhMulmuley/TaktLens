import { useEffect, useMemo, useRef } from 'react';
import { analyzeLine, compareLines } from '../engine/capacity';
import { DEFAULT_ECONOMICS, describePayback, money, valueOf } from '../engine/economics';
import { n } from '../engine/explain';
import { oeeBreakdown } from '../engine/simulate';
import type { LineConfig, Scenario } from '../engine/types';
import { StationChart } from './StationChart';

const SIM = { defaultCv: 0.1, buffer: 2, runs: 300 };
const pct = (v: number, d = 0) => `${(v * 100).toFixed(d)}%`;

/**
 * One-page line report for printing or saving as PDF: verdict and key figures, station loads,
 * scenarios ranked by payback, and the OEE / simulation result for the current line.
 */
export function Report({ line, scenarios, onClose }: { line: LineConfig; scenarios: Scenario[]; onClose: () => void }) {
  const a = useMemo(() => analyzeLine(line), [line]);
  const oee = useMemo(() => (a.valid ? oeeBreakdown(line, SIM) : null), [a.valid, line]);
  const econ = line.economics ?? DEFAULT_ECONOMICS;
  const ranked = useMemo(
    () =>
      scenarios
        .map((s) => ({ s, c: compareLines(s.baseline, s.line), v: valueOf(s, econ) }))
        .sort((x, y) => (x.v.paybackMonths ?? Infinity) - (y.v.paybackMonths ?? Infinity)),
    [scenarios, econ],
  );
  const printRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    printRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.classList.add('report-open');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('report-open');
    };
  }, [onClose]);

  const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <div className="report-overlay" role="dialog" aria-modal="true" aria-label="Line report">
      <div className="report-toolbar">
        <span className="small muted">One page, ready to print or save as PDF.</span>
        <div className="btn-row">
          <button ref={printRef} className="btn btn-primary" onClick={() => window.print()}>
            Print / Save as PDF
          </button>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      <article className="report-page">
        <header className="report-head">
          <div>
            <div className="report-kicker">Line capacity report</div>
            <h1>{line.name || 'Untitled line'}</h1>
          </div>
          <div className="report-date">{today}</div>
        </header>

        {!a.valid ? (
          <p className="alert alert-error">The line has input problems, so there are no results to report. {a.summary}</p>
        ) : (
          <>
            <p className={`report-verdict ${a.gapStatus === 'shortfall' ? 'is-short' : 'is-ok'}`}>{a.summary}</p>

            <div className="report-kpis">
              <Figure label="Net production time" value={`${n(a.netSeconds / 60)} min`} />
              <Figure label="Takt time" value={a.taktSec !== null ? `${n(a.taktSec, 1)} s/unit` : '—'} />
              <Figure label="Line capacity" value={`${n(a.lineCapacityUnits ?? 0)} units`} sub="per shift, no losses" />
              <Figure
                label="Demand gap"
                value={
                  a.demandGap === null
                    ? '—'
                    : a.demandGap < 0
                      ? `${n(-a.demandGap)} short`
                      : a.demandGap > 0
                        ? `${n(a.demandGap)} spare`
                        : 'meets demand'
                }
                sub={`demand ${n(line.demandUnits)} units`}
              />
              {oee && <Figure label="OEE (predicted)" value={pct(oee.oee)} sub={`${n(oee.good, 0)} good units per shift`} />}
            </div>

            <section className="report-section report-two">
              <div>
                <h2>Station load against takt</h2>
                <StationChart series={[{ label: 'Current line', analysis: a }]} title="" />
              </div>
              <div>
                <h2>Stations</h2>
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>Station</th>
                      <th className="num-col">Cycle (s)</th>
                      <th className="num-col">Units / shift</th>
                      <th className="num-col">vs takt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.stations.map((s) => (
                      <tr key={s.id} className={s.isBottleneck ? 'is-constraint' : ''}>
                        <td>
                          {s.isBottleneck ? '◆ ' : ''}
                          {s.name}
                          {s.resources > 1 ? ` ×${s.resources}` : ''}
                        </td>
                        <td className="num-col">{n(s.effectiveCycleSec, 1)}</td>
                        <td className="num-col">{n(s.capacityUnits)}</td>
                        <td className="num-col">{s.loadVsTakt === null ? '—' : pct(s.loadVsTakt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="report-note">◆ constraint. Over 100% of takt can't keep pace with demand.</p>
              </div>
            </section>

            {oee && (
              <section className="report-section">
                <h2>Expected output with losses</h2>
                <p>
                  Ideal output {n(oee.ideal)} units per shift. Breakdowns cost {n(oee.ideal - oee.afterAvailability, 0)}, cycle-time
                  variation {n(oee.afterAvailability - oee.afterPerformance, 1)} and scrap {n(oee.afterPerformance - oee.good, 1)}, leaving{' '}
                  <strong>{n(oee.good, 0)} good units</strong> (most shifts {n(oee.full.p10, 0)}–{n(oee.full.p90, 0)}). OEE{' '}
                  {pct(oee.oee, 1)} = availability {pct(oee.availability, 1)} × performance {pct(oee.performance, 1)} × quality{' '}
                  {pct(oee.quality, 1)}. Demand is met on {pct(oee.full.pMeetDemand)} of simulated shifts
                  {oee.oee > 0 && oee.good < line.demandUnits && (
                    <>; meeting it at this OEE needs an ideal capacity of {n(Math.ceil(line.demandUnits / oee.oee))} units</>
                  )}
                  .
                </p>
              </section>
            )}

            {ranked.length > 0 && (
              <section className="report-section">
                <h2>Improvement options, ranked by payback</h2>
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>Scenario</th>
                      <th className="num-col">Capacity</th>
                      <th>Constraint after</th>
                      <th className="num-col">One-time cost</th>
                      <th className="num-col">Net / year</th>
                      <th className="num-col">Payback</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ranked.map(({ s, c, v }) => (
                      <tr key={s.id}>
                        <td>
                          <strong>{s.name}</strong>
                          {s.processChange && <div className="report-note">{s.processChange}</div>}
                        </td>
                        <td className="num-col">
                          {c.baseline.lineCapacityUnits ?? '—'} → {c.scenario.lineCapacityUnits ?? '—'}
                        </td>
                        <td>
                          {c.scenario.stations
                            .filter((x) => x.isBottleneck)
                            .map((x) => x.name)
                            .join(' + ') || '—'}
                        </td>
                        <td className="num-col">{money(s.investment?.capex ?? 0)}</td>
                        <td className="num-col">{money(v.netAnnual)}</td>
                        <td className="num-col">
                          <strong>{describePayback(v.paybackMonths)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="report-note">
                  Value at {money(econ.unitMargin)} margin per extra unit sold and {n(econ.shiftsPerYear)} shifts a year; capacity above
                  demand isn't counted.
                </p>
              </section>
            )}
          </>
        )}

        <footer className="report-foot">
          Made with TaktLens. Capacity figures are deterministic (slowest station over net production time). Expected output comes from{' '}
          {SIM.runs} simulated shifts per step with 10% default cycle-time variation, {SIM.buffer} buffer places between stations, and each
          station's breakdown and scrap data.
        </footer>
      </article>
    </div>
  );
}

function Figure({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="report-figure">
      <div className="report-figure-label">{label}</div>
      <div className="report-figure-value">{value}</div>
      {sub && <div className="report-figure-sub">{sub}</div>}
    </div>
  );
}
