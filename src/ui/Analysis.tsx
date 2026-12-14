import { Fragment, useState } from 'react';
import { gapTrace, lineCapacityTrace, n, netTimeTrace, stationTrace, taktTrace, type Trace } from '../engine/explain';
import { analyzeLine, compareLines } from '../engine/capacity';
import { applyCycleOverrides, extraMinutesToMeetDemand, stationTargets, type StationTarget } from '../engine/targets';
import type { LineAnalysis, LineConfig } from '../engine/types';
import { StationChart } from './StationChart';
import { AnimatedNumber } from './motion';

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
        <li>
          Unplanned downtime and speed losses are not in these figures. The Simulation and OEE tabs add variation, breakdowns and scrap.
        </li>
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

export interface WhatIfProps {
  overrides: Record<string, number>;
  onOverridesChange: (o: Record<string, number>) => void;
  onSaveWhatIf: (whatIfLine: LineConfig) => void;
}

export function AnalysisView({
  line,
  analysis,
  overrides,
  onOverridesChange,
  onSaveWhatIf,
}: { line: LineConfig; analysis: LineAnalysis } & WhatIfProps) {
  const [openRow, setOpenRow] = useState<string | null>(null);

  // What-if: cycle-time overrides layered on the live line, never saved into it.
  const activeOverrides = Object.fromEntries(
    Object.entries(overrides).filter(([id, v]) => line.stations.some((s) => s.id === id && s.cycleTimeSec !== v)),
  );
  const whatIfActive = Object.keys(activeOverrides).length > 0;
  const shownLine = whatIfActive ? applyCycleOverrides(line, activeOverrides) : line;
  const a = whatIfActive ? analyzeLine(shownLine) : analysis;
  const comparison = whatIfActive ? compareLines(line, shownLine) : null;
  const targets = stationTargets(a);
  const extraMin = extraMinutesToMeetDemand(a, line.demandUnits);

  if (!analysis.valid) {
    return (
      <div className="alert alert-error">
        <strong>⚠ Results are paused.</strong> {analysis.summary}
        <ul>
          {analysis.issues.map((i) => (
            <li key={i.field + i.message}>{i.message}</li>
          ))}
        </ul>
        Go to <strong>Line Setup</strong> to fix the inputs.
      </div>
    );
  }

  const setCycle = (id: string, v: number) => {
    const original = line.stations.find((s) => s.id === id)?.cycleTimeSec;
    const next = { ...activeOverrides };
    if (v === original) delete next[id];
    else next[id] = v;
    onOverridesChange(next);
  };
  const was = (current: number | null, before: number | null, unit = '') =>
    whatIfActive && current !== before && before !== null ? `was ${n(before, 1)}${unit}` : undefined;

  return (
    <div className="analysis-layout">
      <div className="analysis-main">
        {whatIfActive && comparison ? (
          <div className={`summary-banner whatif-banner ${a.gapStatus === 'shortfall' ? 'is-short' : 'is-ok'}`} aria-live="polite">
            <span className="tag tag-whatif">What-if</span>
            <p>{comparison.verdict}</p>
            <div className="btn-row banner-actions">
              <button className="btn btn-primary" onClick={() => onSaveWhatIf(shownLine)}>
                Save as scenario
              </button>
              <button className="btn" onClick={() => onOverridesChange({})}>
                Clear what-if
              </button>
            </div>
          </div>
        ) : (
          <div className={`summary-banner ${a.gapStatus === 'shortfall' ? 'is-short' : 'is-ok'}`} aria-live="polite">
            <span className="summary-icon">{a.gapStatus === 'shortfall' ? '⚠' : a.gapStatus ? '✓' : 'ℹ'}</span>
            <p>{a.summary}</p>
          </div>
        )}
        {a.warnings.map((w) => (
          <div key={w} className="alert alert-warn">
            ⚠ {w}
          </div>
        ))}

        <div className="kpi-row">
          <Kpi
            label="Net production time"
            value={<AnimatedNumber value={a.netMinutes} format={(v) => `${n(Math.round(v))} min`} />}
            sub={`${n(a.netSeconds)} s`}
            trace={netTimeTrace(shownLine, a)}
          />
          <Kpi
            label="Takt time"
            value={a.taktSec === null ? 'Unavailable' : <AnimatedNumber value={a.taktSec} format={(v) => `${n(v, 1)} s/unit`} />}
            sub={a.taktSec === null ? 'Demand is 0' : `Demand ${n(line.demandUnits)} units`}
            trace={taktTrace(shownLine, a)}
          />
          <Kpi
            label="Est. line capacity"
            value={
              a.lineCapacityUnits === null ? (
                '—'
              ) : (
                <AnimatedNumber value={a.lineCapacityUnits} format={(v) => `${n(Math.round(v), 0)} units`} />
              )
            }
            sub={
              a.lineCapacityUnits === null
                ? 'No stations'
                : (was(a.lineCapacityUnits, analysis.lineCapacityUnits) ?? 'per shift') +
                  ` · ◆ ${a.stations
                    .filter((s) => s.isBottleneck)
                    .map((s) => s.name)
                    .join(' + ')}`
            }
            trace={a.lineCapacityUnits === null ? undefined : lineCapacityTrace(a)}
          />
          <Kpi
            label="Demand gap"
            value={<GapText gap={a.demandGap} />}
            sub={
              a.demandGap === null
                ? undefined
                : whatIfActive && a.demandGap !== analysis.demandGap && analysis.demandGap !== null
                  ? `was ${gapWords(analysis.demandGap)}`
                  : `${a.demandGap > 0 ? '+' : ''}${n(a.demandGap, 0)} units vs demand`
            }
            trace={a.demandGap === null ? undefined : gapTrace(shownLine, a)}
          />
        </div>

        {a.stations.length === 0 ? (
          <div className="panel empty">No stations defined. Add stations or import a CSV in Line Setup to see the analysis.</div>
        ) : (
          <>
            <section className="panel">
              <StationChart
                series={[{ label: whatIfActive ? 'What-if' : 'Current line', analysis: a }]}
                title={whatIfActive ? 'Station load vs takt — what-if' : 'Station load vs takt'}
                editing={{ seriesIndex: 0, onChange: setCycle }}
                ghost={whatIfActive ? analysis : undefined}
              />
              <p className="small muted chart-hint">
                <strong>Try it:</strong> drag a bar down (or focus it and press ↑/↓) to test a faster cycle time. Watch where the constraint
                ◆ moves. Your line isn't changed unless you save the what-if as a scenario.
              </p>
            </section>

            {targets.length > 0 && <WhatItTakes a={a} targets={targets} extraMin={extraMin} />}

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
                    <th className="num-col">Target cycle (s)</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {a.stations.map((s) => {
                    const t = targets.find((x) => x.id === s.id);
                    return (
                      <Fragment key={s.id}>
                        <tr className={s.isBottleneck ? 'row-constraint' : ''}>
                          <td className="muted">{s.position}</td>
                          <td>{s.name}</td>
                          <td className="num-col mono">
                            {n(s.cycleTimeSec)}
                            {s.id in activeOverrides && <span className="was">what-if</span>}
                          </td>
                          <td className="num-col mono">{s.resources}</td>
                          <td className="num-col mono">{n(s.effectiveCycleSec, 1)}</td>
                          <td className="num-col mono">{s.loadVsTakt === null ? '—' : `${n(s.loadVsTakt * 100, 0)}%`}</td>
                          <td className="num-col mono">{n(s.capacityUnits, 0)}</td>
                          <td className="num-col mono">
                            {t ? `≤ ${n(t.targetCycleSec, 1)}` : '—'}
                            {t && t.reductionSec > 0 && <span className="need"> −{n(t.reductionSec, 1)}</span>}
                          </td>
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
                            <td colSpan={9}>
                              <TraceBox t={stationTrace(a, s)} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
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

const gapWords = (g: number) => (g < 0 ? `${n(-g, 0)} short` : g > 0 ? `${n(g, 0)} spare` : 'meeting demand');

function WhatItTakes({ a, targets, extraMin }: { a: LineAnalysis; targets: StationTarget[]; extraMin: number | null }) {
  const over = targets.filter((t) => !t.meetsTakt);
  return (
    <section className="panel what-it-takes">
      <h3>What it would take to meet demand</h3>
      {over.length === 0 ? (
        <p>
          ✓ Every station's effective cycle is at or under takt ({n(a.taktSec!, 1)} s), so the line meets demand
          {a.demandGap !== null && a.demandGap > 0 ? ` with ${a.demandGap} units to spare` : ''}.
        </p>
      ) : (
        <>
          <p className="small muted">
            Every station must keep pace with takt ({n(a.taktSec!, 1)} s/unit).{' '}
            {over.length === 1 ? 'One station is' : `${over.length} stations are`} too slow. Fixing only the first one moves the constraint
            to the next.
          </p>
          <ol className="needs">
            {over
              .slice()
              .sort((x, y) => y.reductionSec - x.reductionSec)
              .map((t) => {
                const s = a.stations.find((x) => x.id === t.id)!;
                return (
                  <li key={t.id}>
                    <strong>{t.name}</strong>: cut <strong>{n(t.reductionSec, 1)} s</strong> ({n(s.cycleTimeSec, 1)} →{' '}
                    {n(t.targetCycleSec, 1)} s per unit)
                    {t.resourcesNeeded > s.resources && <>, or run {t.resourcesNeeded} identical resources in parallel</>}.
                  </li>
                );
              })}
          </ol>
          {extraMin !== null && extraMin > 0 && (
            <p className="small">
              Or, without process changes: about <strong>{Math.ceil(extraMin)} extra minutes</strong> of production time (e.g. overtime) at
              the current constraint's pace.
            </p>
          )}
        </>
      )}
    </section>
  );
}
