import { useEffect, useState } from 'react';
import {
  applyAssignment,
  moveElement,
  moveViolation,
  assignmentIssues,
  balanceMetrics,
  nextElementId,
  rpwBalance,
  stationLoads,
  validateElements,
  WORK_TYPES,
  type BalanceMetrics,
  type WorkElement,
  type WorkType,
} from '../engine/balance';
import { analyzeLine } from '../engine/capacity';
import { demoElements } from '../engine/demo';
import { n, type Trace } from '../engine/explain';
import type { LineConfig } from '../engine/types';
import { Kpi } from './Analysis';
import { NumberField } from './fields';
import { useFeedback } from './feedback';
import { useUndo } from './undo';
import { AnimatedNumber } from './motion';
import type { ChangeOptions } from '../store';
import { YamazumiChart } from './YamazumiChart';
import { TYPE_FILL } from './workTypeColors';

interface Props {
  line: LineConfig;
  onLineChange: (line: LineConfig, opts?: ChangeOptions) => void;
}

const pct = (v: number) => `${n(v * 100, 1)}%`;
const round1 = (v: number) => Math.round(v * 10) / 10;

export function BalancingView({ line, onLineChange }: Props) {
  const { toast } = useFeedback();
  const undo = useUndo();
  const analysis = analyzeLine(line);
  const takt = analysis.taktSec;
  const [limitOverride, setLimitOverride] = useState<number | null>(null);
  const limit = limitOverride ?? takt ?? NaN;
  const limitLabel = limitOverride === null ? 'Takt' : 'Limit';

  const elements = line.elements ?? [];
  const setElements = (els: WorkElement[]) => onLineChange({ ...line, elements: els });
  const setElement = (id: string, patch: Partial<WorkElement>) => setElements(elements.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  if (line.stations.length === 0) return <div className="panel empty">Add stations in Line Setup before balancing work across them.</div>;

  if (elements.length === 0) {
    const demoFits = demoElements().every((e) => line.stations.some((s) => s.id === e.stationId));
    return (
      <section className="panel empty-study">
        <h3>No work elements yet</h3>
        <p className="muted">
          Break each station's job into work elements: small, timed tasks with the tasks that must come before them. TaktLens shows the work
          stacked against takt (a Yamazumi chart) and proposes a balance that respects every precedence constraint.
        </p>
        <div className="btn-row">
          <button
            className="btn btn-primary"
            onClick={() =>
              setElements([{ id: 'E1', name: 'New element', timeSec: 10, type: 'VA', predecessors: [], stationId: line.stations[0].id }])
            }
          >
            + Add first element
          </button>
          {demoFits && (
            <button className="btn" onClick={() => setElements(demoElements())}>
              Load demo elements
            </button>
          )}
        </div>
      </section>
    );
  }

  const structural = validateElements(elements);
  const placement = assignmentIssues(elements, line.stations);
  const loads = stationLoads(elements, line.stations);
  const metrics = Number.isFinite(limit) ? balanceMetrics(loads, limit) : null;
  const proposal = structural.length === 0 && Number.isFinite(limit) ? rpwBalance(elements, limit) : null;
  const applied = proposal?.ok ? applyAssignment(line, proposal.stations) : null;
  const proposedLoads = applied ? stationLoads(applied.line.elements!, applied.line.stations) : null;
  const proposedMetrics = proposedLoads ? balanceMetrics(proposedLoads, limit) : null;
  const proposedAnalysis = applied ? analyzeLine(applied.line) : null;
  const sameAsCurrent = applied ? JSON.stringify(applied.line.stations) === JSON.stringify(line.stations) && placement.length === 0 : false;

  const mismatched = loads.filter((l) => {
    const s = line.stations.find((x) => x.id === l.stationId)!;
    return l.workSec > 0 && Math.abs(round1(l.workSec) - s.cycleTimeSec) > 1e-9;
  });
  const scaleMaxSec = Math.max(...loads.map((l) => l.workSec), ...(proposedLoads ?? []).map((l) => l.workSec));
  const heaviest = loads.reduce((a, b) => (b.workSec > a.workSec ? b : a), loads[0]);

  const applyProposal = () => {
    if (!applied || !proposedAnalysis) return;
    onLineChange(applied.line, { label: 'Apply balance' });
    toast(
      `Line rebalanced: ${analysis.lineCapacityUnits ?? '—'} → ${proposedAnalysis.lineCapacityUnits} units per shift across ${applied.line.stations.length} stations.`,
      'success',
      { label: 'Undo', onClick: undo },
    );
  };

  return (
    <div className="balance-view">
      <section className="panel">
        <div className={`summary-banner ${metrics && metrics.maxStationSec > limit + 1e-9 ? 'is-short' : 'is-ok'}`} aria-live="polite">
          <span className="summary-icon">{metrics && metrics.maxStationSec > limit + 1e-9 ? '⚠' : '✓'}</span>
          <p className="balance-summary">
            {metrics ? (
              <>
                The current balance is {pct(metrics.efficiency)} efficient.{' '}
                {metrics.maxStationSec > limit + 1e-9
                  ? `${heaviest.name} carries ${n(heaviest.workSec, 1)} s of work against a ${n(limit, 1)} s ${limitLabel.toLowerCase()}.`
                  : `Every station is within the ${n(limit, 1)} s ${limitLabel.toLowerCase()}.`}{' '}
                {n(metrics.totalWorkSec, 1)} s of work needs at least {metrics.minStations} station{metrics.minStations === 1 ? '' : 's'}.
              </>
            ) : takt === null && limitOverride === null ? (
              'Demand is 0, so there is no takt. Set a cycle-time limit to balance against.'
            ) : (
              'Assign work elements to stations to see the balance.'
            )}
          </p>
        </div>
        <div className="limit-field">
          <label className="field">
            <span className="field-label">Balance against (s/unit)</span>
            <span className="field-input">
              <NumberField
                ariaLabel="Cycle-time limit in seconds"
                value={limit}
                onChange={(v) => setLimitOverride(Number.isFinite(v) && v > 0 ? v : null)}
                min={1}
                width={80}
              />
              <span className="unit">{limitOverride === null ? `takt (${takt === null ? '—' : n(takt, 1)} s)` : 'custom limit'}</span>
            </span>
          </label>
          {limitOverride !== null && takt !== null && (
            <button className="btn" onClick={() => setLimitOverride(null)}>
              Use takt ({n(takt, 1)} s)
            </button>
          )}
        </div>
        {[...structural, ...placement].map((i) => (
          <div key={i.message} className="alert alert-error">
            ⚠ {i.message}
          </div>
        ))}
        {mismatched.length > 0 && (
          <div className="alert alert-warn shared-banner">
            <span>
              ⚠ Cycle times in Line Setup don't match the assigned work at{' '}
              {mismatched
                .map(
                  (l) =>
                    `${l.name} (${n(line.stations.find((s) => s.id === l.stationId)!.cycleTimeSec, 1)} s vs ${n(l.workSec, 1)} s of work)`,
                )
                .join(', ')}
              . Capacity Analysis uses the cycle times.
            </span>
            <button
              className="btn"
              onClick={() => {
                onLineChange(
                  {
                    ...line,
                    stations: line.stations.map((s) => {
                      const l = loads.find((x) => x.stationId === s.id)!;
                      return l.workSec > 0 ? { ...s, cycleTimeSec: round1(l.workSec) } : s;
                    }),
                  },
                  { label: 'Use work content as cycle times' },
                );
                toast('Cycle times updated to match the assigned work.', 'success', { label: 'Undo', onClick: undo });
              }}
            >
              Use work content as cycle times
            </button>
          </div>
        )}
        {metrics && <BalanceKpis m={metrics} limitLabel={limitLabel} />}
      </section>

      <div className="balance-compare">
        <section className="panel">
          <YamazumiChart
            loads={loads}
            limitSec={limit}
            limitLabel={limitLabel}
            title="Current balance — drag blocks between stations"
            scaleMaxSec={scaleMaxSec}
            editing={{
              check: (id, to) => moveViolation(elements, line.stations, id, to),
              onMove: (id, to) => {
                const el = elements.find((e) => e.id === id)!;
                const toName = line.stations.find((s) => s.id === to)?.name ?? 'station';
                const next = moveElement(line, id, to);
                onLineChange(next, { label: `Move ${id} to ${toName}` });
                const cap = analyzeLine(next).lineCapacityUnits;
                toast(`Moved ${id} (${el.name}) to ${toName}. Line capacity: ${cap ?? '—'} units per shift.`, 'success', {
                  label: 'Undo',
                  onClick: undo,
                });
              },
              onBlocked: (msg) => toast(`Can't move there: ${msg}`, 'error'),
            }}
          />
        </section>
        <section className="panel">
          {proposal && !proposal.ok && (
            <>
              <h3>Proposed balance</h3>
              <div className="alert alert-error">⚠ {proposal.error}</div>
            </>
          )}
          {proposedLoads && proposedMetrics && proposedAnalysis && applied && metrics && (
            <>
              <YamazumiChart
                loads={proposedLoads}
                limitSec={limit}
                limitLabel={limitLabel}
                title="Proposed balance (ranked positional weight)"
                scaleMaxSec={scaleMaxSec}
              />
              <table className="grid-table compact metric-table">
                <thead>
                  <tr>
                    <th />
                    <th className="num-col">Current</th>
                    <th className="num-col">Proposed</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Stations with work</td>
                    <td className="num-col mono">{metrics.stationsUsed}</td>
                    <td className="num-col mono">{proposedMetrics.stationsUsed}</td>
                  </tr>
                  <tr>
                    <td>Slowest station</td>
                    <td className="num-col mono">{n(metrics.maxStationSec, 1)} s</td>
                    <td className="num-col mono">{n(proposedMetrics.maxStationSec, 1)} s</td>
                  </tr>
                  <tr>
                    <td>Balance efficiency</td>
                    <td className="num-col mono">{pct(metrics.efficiency)}</td>
                    <td className="num-col mono">{pct(proposedMetrics.efficiency)}</td>
                  </tr>
                  <tr>
                    <td>Smoothness index</td>
                    <td className="num-col mono">{n(metrics.smoothnessIndex, 1)}</td>
                    <td className="num-col mono">{n(proposedMetrics.smoothnessIndex, 1)}</td>
                  </tr>
                  <tr className="emph">
                    <td>Line capacity (units/shift)</td>
                    <td className="num-col mono">{analysis.lineCapacityUnits ?? '—'}</td>
                    <td className="num-col mono">{proposedAnalysis.lineCapacityUnits ?? '—'}</td>
                  </tr>
                </tbody>
              </table>
              {(applied.added.length > 0 || applied.removed.length > 0) && (
                <p className="note">
                  {applied.added.length > 0 && `Adds ${applied.added.join(', ')}. `}
                  {applied.removed.length > 0 && `Removes ${applied.removed.join(', ')}. `}
                </p>
              )}
              <div className="btn-row">
                <button className="btn btn-primary" onClick={applyProposal} disabled={sameAsCurrent}>
                  {sameAsCurrent ? 'Already applied' : 'Apply proposal to line'}
                </button>
                <span className="small muted">
                  Stations keep their names and IDs in order; their cycle times become their new work content. You can undo it.
                </span>
              </div>
            </>
          )}
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h3>Work elements ({elements.length})</h3>
          <button
            className="btn"
            onClick={() =>
              setElements([
                ...elements,
                {
                  id: nextElementId(elements),
                  name: 'New element',
                  timeSec: 10,
                  type: 'VA',
                  predecessors: [],
                  stationId: line.stations[line.stations.length - 1].id,
                },
              ])
            }
          >
            + Add element
          </button>
        </div>
        <table className="grid-table compact elements-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Element</th>
              <th className="num-col">Time (s)</th>
              <th>Type</th>
              <th>Must follow</th>
              <th>Station</th>
              <th className="num-col" title="Ranked positional weight: own time + all successors">
                RPW
              </th>
              <th />
            </tr>
          </thead>
          <tbody>
            {elements.map((e) => (
              <tr key={e.id} className={[...structural, ...placement].some((i) => i.elementId === e.id) ? 'row-constraint' : ''}>
                <td className="mono">{e.id}</td>
                <td>
                  <input
                    type="text"
                    className="el-name"
                    value={e.name}
                    aria-label={`${e.id} name`}
                    onChange={(ev) => setElement(e.id, { name: ev.target.value })}
                  />
                </td>
                <td className="num-col">
                  <NumberField
                    ariaLabel={`${e.id} time in seconds`}
                    value={e.timeSec}
                    onChange={(v) => setElement(e.id, { timeSec: v })}
                    min={0}
                    step={0.5}
                    width={70}
                  />
                </td>
                <td>
                  <span className="type-dot" style={{ background: TYPE_FILL[e.type] }} aria-hidden />
                  <select
                    value={e.type}
                    aria-label={`${e.id} type`}
                    onChange={(ev) => setElement(e.id, { type: ev.target.value as WorkType })}
                  >
                    {WORK_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.id}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <PredecessorInput value={e.predecessors} id={e.id} onChange={(predecessors) => setElement(e.id, { predecessors })} />
                </td>
                <td>
                  <select
                    value={e.stationId ?? ''}
                    aria-label={`${e.id} station`}
                    onChange={(ev) => setElement(e.id, { stationId: ev.target.value || null })}
                  >
                    <option value="">Unassigned</option>
                    {line.stations.map((s, i) => (
                      <option key={s.id} value={s.id}>
                        {i + 1}. {s.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="num-col mono muted">{proposal ? n(proposal.weights[e.id] ?? 0, 1) : '—'}</td>
                <td>
                  <button
                    className="icon-btn danger"
                    aria-label={`Remove ${e.id}`}
                    onClick={() =>
                      setElements(
                        elements
                          .filter((x) => x.id !== e.id)
                          .map((x) => ({ ...x, predecessors: x.predecessors.filter((p) => p !== e.id) })),
                      )
                    }
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="small muted">
          "Must follow" lists the elements that have to be finished first, e.g. <code>E7, E8</code>. Removing an element also removes it
          from others' lists.
        </p>
      </section>
    </div>
  );
}

/** Comma/space-separated predecessor IDs, committed as you type. Keeps the raw text while editing. */
function PredecessorInput({ value, id, onChange }: { value: string[]; id: string; onChange: (v: string[]) => void }) {
  const joined = value.join(', ');
  const [text, setText] = useState(joined);
  useEffect(() => {
    const parsed = text
      .split(/[\s,]+/)
      .filter(Boolean)
      .join(', ');
    if (parsed !== joined) setText(joined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined]);
  return (
    <input
      type="text"
      className="preds"
      value={text}
      placeholder="—"
      aria-label={`${id} must follow`}
      onChange={(ev) => {
        setText(ev.target.value);
        onChange(
          ev.target.value
            .split(/[\s,]+/)
            .map((t) => t.trim().toUpperCase())
            .filter(Boolean),
        );
      }}
    />
  );
}

function BalanceKpis({ m, limitLabel }: { m: BalanceMetrics; limitLabel: string }) {
  const minTrace: Trace = {
    label: 'Theoretical minimum stations',
    formula: `⌈total work content ÷ ${limitLabel.toLowerCase()}⌉`,
    substitution: `⌈${n(m.totalWorkSec, 1)} s ÷ ${n(m.cycleLimitSec, 2)} s⌉ = ⌈${n(m.totalWorkSec / m.cycleLimitSec, 2)}⌉`,
    result: `${m.minStations} stations`,
  };
  const effTrace: Trace = {
    label: 'Balance efficiency',
    formula: 'total work content ÷ (stations × slowest station)',
    substitution: `${n(m.totalWorkSec, 1)} ÷ (${m.stationsUsed} × ${n(m.maxStationSec, 1)})`,
    result: `${pct(m.efficiency)} · balance delay ${pct(m.balanceDelay)}`,
  };
  const siTrace: Trace = {
    label: 'Smoothness index',
    formula: '√Σ(slowest station − station time)²',
    substitution: `slowest station ${n(m.maxStationSec, 1)} s`,
    result: n(m.smoothnessIndex, 2),
  };
  return (
    <div className="kpi-row">
      <Kpi
        label="Total work content"
        value={`${n(m.totalWorkSec, 1)} s`}
        sub={`VA ${n(m.byType.VA, 1)} · NNVA ${n(m.byType.NNVA, 1)} · NVA ${n(m.byType.NVA, 1)} s`}
      />
      <Kpi label="Theoretical min. stations" value={`${m.minStations}`} sub={`using ${m.stationsUsed} now`} trace={minTrace} />
      <Kpi
        label="Balance efficiency"
        value={<AnimatedNumber value={m.efficiency} format={pct} />}
        sub={`Balance delay ${pct(m.balanceDelay)}`}
        trace={effTrace}
      />
      <Kpi
        label="Smoothness index"
        value={<AnimatedNumber value={m.smoothnessIndex} format={(v) => n(v, 1)} />}
        sub="0 = perfectly even"
        trace={siTrace}
      />
    </div>
  );
}
