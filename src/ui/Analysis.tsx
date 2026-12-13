import { Fragment, useState } from 'react';
import { gapTrace, lineCapacityTrace, n, netTimeTrace, stationTrace, taktTrace, type Trace } from '../engine/explain';
import type { LineAnalysis, LineConfig } from '../engine/types';
import { StationChart } from './StationChart';

export function TraceBox({ t }: { t: Trace }) {
  return (
    <div className="trace">
      <div>
        <span className="muted">Formula:</span> {t.formula}
      </div>
      <div className="mono">= {t.substitution}</div>
      <div className="mono">
        = <strong>{t.result}</strong>
      </div>
    </div>
  );
}

export function GapText({ gap }: { gap: number | null }) {
  if (gap === null) return <>—</>;
  if (gap < 0) return <span className="status-critical">▼ {n(-gap, 0)} short</span>;
  if (gap > 0) return <span className="status-good">▲ {n(gap, 0)} spare</span>;
  return <span className="status-good">✓ Meets demand</span>;
}

export function Kpi({ label, value, sub, trace }: { label: string; value: React.ReactNode; sub?: React.ReactNode; trace?: Trace }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
      {trace && (
        <>
          <button className="link-btn" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? 'Hide calculation' : 'Show calculation'}
          </button>
          {open && <TraceBox t={trace} />}
        </>
      )}
    </div>
  );
}

export function Assumptions({ line }: { line: LineConfig }) {
  return (
    <aside className="panel assumptions">
      <h3>Model assumptions</h3>
      <p className="small">
        These results are <strong>modeled steady-state capacity</strong>, not a forecast of actual shift output.
      </p>
      <ul className="small">
        <li>One product flows through the stations in sequence.</li>
        <li>Steady flow: enough upstream material; no blocking, starvation, or buffer effects.</li>
        <li>Each cycle time is a representative (deterministic) value; no variation, scrap, or rework.</li>
        <li>Every station works the same net production time.</li>
        <li>Unplanned downtime and speed losses are not modeled — real output will typically be lower.</li>
        <li>Parallel resources (if any) are identical and can genuinely run concurrently.</li>
        <li>
          Planned losses are applied once.{' '}
          {line.cycleTimesIncludeAllowances
            ? 'Cycle times are marked as already including a setup/downtime allowance.'
            : 'Cycle times are pure per-unit work time; setup/changeover is deducted as planned non-production time.'}
        </li>
        <li>Capacities are rounded down to whole units for reporting; bottlenecks are compared on unrounded rates.</li>
      </ul>
    </aside>
  );
}

export function AnalysisView({ line, analysis }: { line: LineConfig; analysis: LineAnalysis }) {
  const [openRow, setOpenRow] = useState<string | null>(null);
  const a = analysis;

  if (!a.valid) {
    return (
      <div className="alert alert-error">
        <strong>⚠ Results are paused.</strong> {a.summary}
        <ul>
          {a.issues.map((i) => (
            <li key={i.field + i.message}>{i.message}</li>
          ))}
        </ul>
        Go to <strong>Line Setup</strong> to fix the inputs.
      </div>
    );
  }

  return (
    <div className="analysis-layout">
      <div className="analysis-main">
        <div className={`summary-banner ${a.gapStatus === 'shortfall' ? 'is-short' : 'is-ok'}`}>
          <span className="summary-icon">{a.gapStatus === 'shortfall' ? '⚠' : a.gapStatus ? '✓' : 'ℹ'}</span>
          <p>{a.summary}</p>
        </div>
        {a.warnings.map((w) => (
          <div key={w} className="alert alert-warn">
            ⚠ {w}
          </div>
        ))}

        <div className="kpi-row">
          <Kpi label="Net production time" value={`${n(a.netMinutes)} min`} sub={`${n(a.netSeconds)} s`} trace={netTimeTrace(line, a)} />
          <Kpi
            label="Takt time"
            value={a.taktSec === null ? 'Unavailable' : `${n(a.taktSec, 1)} s/unit`}
            sub={a.taktSec === null ? 'Demand is 0' : `Demand ${n(line.demandUnits)} units`}
            trace={taktTrace(line, a)}
          />
          <Kpi
            label="Est. line capacity"
            value={a.lineCapacityUnits === null ? '—' : `${n(a.lineCapacityUnits, 0)} units`}
            sub={
              a.lineCapacityUnits === null
                ? 'No stations'
                : `per shift · ◆ ${a.stations
                    .filter((s) => s.isBottleneck)
                    .map((s) => s.name)
                    .join(' + ')}`
            }
            trace={a.lineCapacityUnits === null ? undefined : lineCapacityTrace(a)}
          />
          <Kpi
            label="Demand gap"
            value={<GapText gap={a.demandGap} />}
            sub={a.demandGap === null ? undefined : `${a.demandGap > 0 ? '+' : ''}${n(a.demandGap, 0)} units vs demand`}
            trace={a.demandGap === null ? undefined : gapTrace(line, a)}
          />
        </div>

        {a.stations.length === 0 ? (
          <div className="panel empty">No stations defined. Add stations or import a CSV in Line Setup to see the analysis.</div>
        ) : (
          <>
            <section className="panel">
              <StationChart series={[{ label: 'Current line', analysis: a }]} title="Station load vs takt" />
              <p className="small muted">
                Bars above the dashed takt line cannot keep pace with demand. The tallest bar is the constraint (◆).
              </p>
            </section>

            <section className="panel">
              <h3>Station capacity</h3>
              <table className="grid-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Station</th>
                    <th className="num-col">Cycle, 1 resource (s)</th>
                    <th className="num-col">Resources</th>
                    <th className="num-col">Effective cycle (s)</th>
                    <th className="num-col">Load vs takt</th>
                    <th className="num-col">Capacity (units/shift)</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {a.stations.map((s) => (
                    <Fragment key={s.id}>
                      <tr className={s.isBottleneck ? 'row-constraint' : ''}>
                        <td className="muted">{s.position}</td>
                        <td>{s.name}</td>
                        <td className="num-col mono">{n(s.cycleTimeSec)}</td>
                        <td className="num-col mono">{s.resources}</td>
                        <td className="num-col mono">{n(s.effectiveCycleSec, 1)}</td>
                        <td className="num-col mono">{s.loadVsTakt === null ? '—' : `${n(s.loadVsTakt * 100, 0)}%`}</td>
                        <td className="num-col mono">{n(s.capacityUnits, 0)}</td>
                        <td>
                          {s.isBottleneck ? (
                            <span className="tag tag-critical">◆ Constraint{a.bottleneckIds.length > 1 ? ' (tied)' : ''}</span>
                          ) : s.loadVsTakt !== null && s.loadVsTakt > 1 ? (
                            <span className="tag tag-warn">▲ Over takt</span>
                          ) : (
                            <span className="tag">OK</span>
                          )}
                        </td>
                        <td>
                          <button
                            className="link-btn"
                            onClick={() => setOpenRow(openRow === s.id ? null : s.id)}
                            aria-expanded={openRow === s.id}
                          >
                            {openRow === s.id ? 'Hide' : 'Formula'}
                          </button>
                        </td>
                      </tr>
                      {openRow === s.id && (
                        <tr className="trace-row">
                          <td />
                          <td colSpan={8}>
                            <TraceBox t={stationTrace(a, s)} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </section>
          </>
        )}
      </div>
      <Assumptions line={line} />
    </div>
  );
}
