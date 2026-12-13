import { useEffect, useMemo, useState } from 'react';
import { cloneLine, compareLines, diffLines } from '../engine/capacity';
import { gapTrace, lineCapacityTrace, n } from '../engine/explain';
import type { LineConfig, Scenario, ScenarioComparison } from '../engine/types';
import { newId } from '../store';
import { GapText, TraceBox } from './Analysis';
import { LineEditor } from './LineEditor';
import { StationChart } from './StationChart';
import { useFeedback } from './feedback';
import { PathPanel } from './PathPanel';
import { shareUrl } from '../engine/share';
import { DEFAULT_ECONOMICS, describePayback, valueOf } from '../engine/economics';
import type { Economics } from '../engine/types';
import { InvestmentPanel, PaybackRanking } from './ValuePanel';

interface Props {
  line: LineConfig;
  scenarios: Scenario[];
  onSave: (s: Scenario) => void;
  onDelete: (id: string, name: string) => void;
  path: string[];
  onPathChange: (ids: string[]) => void;
  /** Scenario to open first (e.g. one just saved from a what-if). */
  initialId?: string | null;
  /** Unsaved scenario opened from a shared link. */
  incoming?: Scenario | null;
  /** Change the margin and shifts-per-year used to value every scenario. */
  onEconomicsChange: (e: Economics) => void;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function ScenariosView({ line, scenarios, onSave, onDelete, path, onPathChange, initialId, incoming, onEconomicsChange }: Props) {
  const econ = line.economics ?? DEFAULT_ECONOMICS;
  const initial = incoming ?? scenarios.find((s) => s.id === initialId) ?? scenarios[0] ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(initial?.id ?? null);
  const [draft, setDraft] = useState<Scenario | null>(() => (initial ? structuredClone(initial) : null));
  const fromLink = !!incoming && draft?.id === incoming.id && !scenarios.some((s) => s.id === incoming.id);

  const saved = scenarios.find((s) => s.id === draft?.id) ?? null;
  const dirty = draft !== null && (!saved || !sameJson({ ...saved, updatedAt: '' }, { ...draft, updatedAt: '' }));

  // Keep the selection valid if scenarios are reset or deleted.
  useEffect(() => {
    if (draft && !scenarios.some((s) => s.id === draft.id) && draft.id === selectedId && !dirty) {
      const first = scenarios[0] ?? null;
      setSelectedId(first?.id ?? null);
      setDraft(first ? structuredClone(first) : null);
    }
  }, [scenarios]); // eslint-disable-line react-hooks/exhaustive-deps

  const { confirm, toast } = useFeedback();
  const confirmDiscard = async () =>
    !dirty ||
    confirm({
      title: 'Discard unsaved changes?',
      message: `"${draft?.name || 'Untitled'}" has changes that are not saved.`,
      confirmLabel: 'Discard changes',
      cancelLabel: 'Keep editing',
      danger: true,
    });

  const open = async (s: Scenario) => {
    if (s.id === draft?.id) return;
    if (!(await confirmDiscard())) return;
    setSelectedId(s.id);
    setDraft(structuredClone(s));
  };

  const createFrom = async (base: LineConfig, start: LineConfig, name: string, processChange = '') => {
    if (!(await confirmDiscard())) return;
    const now = new Date().toISOString();
    const sc: Scenario = {
      id: newId('sc'),
      name,
      processChange,
      baseline: cloneLine(base),
      line: cloneLine(start),
      createdAt: now,
      updatedAt: now,
    };
    setSelectedId(sc.id);
    setDraft(sc);
  };

  const comparison = useMemo(() => (draft ? compareLines(draft.baseline, draft.line) : null), [draft]);
  const baselineDrift = draft ? diffLines(draft.baseline, line) : [];

  const copyLink = async () => {
    if (!draft) return;
    const url = shareUrl(
      { name: draft.name, processChange: draft.processChange, baseline: draft.baseline, line: draft.line },
      window.location.href,
    );
    try {
      await navigator.clipboard.writeText(url);
      toast('Share link copied. Anyone with the link can open this scenario in their browser.');
    } catch {
      toast("Couldn't copy the link. Your browser blocked clipboard access.", 'error');
    }
  };

  return (
    <>
      <PathPanel scenarios={scenarios} path={path} onPathChange={onPathChange} defaultOpen={!initialId && !incoming} />
      <PaybackRanking scenarios={scenarios} econ={econ} onOpen={open} />
      <div className="scenario-layout">
        <aside className="panel scenario-list">
          <h3>Saved scenarios</h3>
          <button className="btn btn-primary block" onClick={() => createFrom(line, line, `Scenario ${scenarios.length + 1}`)}>
            + New from current line
          </button>
          {scenarios.length === 0 && <p className="empty small">No saved scenarios yet.</p>}
          <ul>
            {scenarios.map((s) => {
              const c = compareLines(s.baseline, s.line);
              const pb = valueOf(s, econ).paybackMonths;
              return (
                <li key={s.id}>
                  <button className={`scenario-item ${s.id === selectedId ? 'active' : ''}`} onClick={() => open(s)}>
                    <span className="scenario-name">{s.name}</span>
                    <span className="small muted">
                      {c.scenario.lineCapacityUnits ?? '—'} units · <GapText gap={c.scenario.demandGap} />
                    </span>
                    {s.investment && <span className="small muted">Pays back: {describePayback(pb)}</span>}
                  </button>
                </li>
              );
            })}
            {draft && !saved && (
              <li>
                <button className="scenario-item active">
                  <span className="scenario-name">{draft.name || 'Untitled'}</span>
                  <span className="small muted">Unsaved</span>
                </button>
              </li>
            )}
          </ul>
        </aside>

        {!draft || !comparison ? (
          <div className="panel empty">Create a scenario from the current line to test an improvement.</div>
        ) : (
          <div className="scenario-main">
            {fromLink && (
              <div className="alert alert-ok shared-banner">
                <span>🔗 Opened from a shared link. It isn't saved in this browser yet.</span>
              </div>
            )}
            <section className="panel">
              <div className="panel-head">
                <div className="scenario-title">
                  <input
                    type="text"
                    className="title-input"
                    value={draft.name}
                    aria-label="Scenario name"
                    placeholder="Scenario name"
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                  {dirty ? <span className="tag tag-warn">● Unsaved changes</span> : <span className="tag">✓ Saved</span>}
                </div>
                <div className="btn-row">
                  <button
                    className="btn btn-primary"
                    disabled={!dirty || !draft.name.trim()}
                    onClick={() => {
                      onSave(draft);
                      toast(`Saved "${draft.name}".`);
                    }}
                  >
                    Save scenario
                  </button>
                  {dirty && saved && (
                    <button className="btn" onClick={() => setDraft(structuredClone(saved))}>
                      Revert
                    </button>
                  )}
                  <button className="btn" title="Copy a link that opens this scenario in any browser" onClick={copyLink}>
                    🔗 Copy link
                  </button>
                  <button
                    className="btn"
                    title="Start a new scenario from this one's edited line, keeping the same frozen baseline"
                    onClick={() => createFrom(draft.baseline, draft.line, `${draft.name} (copy)`, draft.processChange)}
                  >
                    Duplicate
                  </button>
                  <button
                    className="btn"
                    title="Start a new scenario whose baseline is this scenario's result"
                    onClick={() => createFrom(draft.line, draft.line, `Next step after ${draft.name}`)}
                  >
                    Build on this
                  </button>
                  {saved && (
                    <button
                      className="btn btn-danger"
                      onClick={() => {
                        onDelete(saved.id, saved.name);
                        setDraft(null);
                        setSelectedId(null);
                      }}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
              <label className="field wide">
                <span className="field-label">Proposed process change</span>
                <textarea
                  rows={2}
                  value={draft.processChange}
                  placeholder="e.g. Quick-change fixture at Assembly reduces cycle time from 84 s to 70 s"
                  onChange={(e) => setDraft({ ...draft, processChange: e.target.value })}
                />
              </label>
              <p className="small muted">
                Baseline snapshot: <strong>{draft.baseline.name}</strong>, frozen {new Date(draft.createdAt).toLocaleString()}.
                {baselineDrift.length > 0 && (
                  <span className="drift">
                    {' '}
                    The current line has changed since ({baselineDrift.length} {baselineDrift.length === 1 ? 'difference' : 'differences'});
                    this comparison still uses the snapshot.
                  </span>
                )}
              </p>
            </section>

            <ComparisonPanel
              c={comparison}
              baselineLine={draft.baseline}
              scenarioLine={draft.line}
              onCycleChange={(id, v) =>
                setDraft({
                  ...draft,
                  line: { ...draft.line, stations: draft.line.stations.map((x) => (x.id === id ? { ...x, cycleTimeSec: v } : x)) },
                })
              }
            />

            {comparison.scenario.valid && (
              <InvestmentPanel
                scenario={draft}
                econ={econ}
                onInvestmentChange={(investment) => setDraft({ ...draft, investment })}
                onEconomicsChange={onEconomicsChange}
              />
            )}

            <details className="panel" open>
              <summary>
                <h3 className="inline">Edit scenario inputs</h3>{' '}
                <span className="small muted">— change cycle times, recover planned time, or add a parallel resource</span>
              </summary>
              <LineEditor
                line={draft.line}
                onChange={(l) => setDraft({ ...draft, line: l })}
                issues={comparison.scenario.issues}
                compareTo={draft.baseline}
                showLineName={false}
              />
            </details>
          </div>
        )}
      </div>
    </>
  );
}

function ComparisonPanel({
  c,
  baselineLine,
  scenarioLine,
  onCycleChange,
}: {
  c: ScenarioComparison;
  baselineLine: LineConfig;
  scenarioLine: LineConfig;
  onCycleChange: (stationId: string, cycleTimeSec: number) => void;
}) {
  const [showCalc, setShowCalc] = useState(false);
  const b = c.baseline;
  const s = c.scenario;
  if (!s.valid) {
    return (
      <div className="alert alert-error">
        <strong>⚠ Scenario cannot be calculated.</strong> {s.summary} See the inputs below.
      </div>
    );
  }
  const names = (a: typeof b) =>
    a.stations
      .filter((x) => x.isBottleneck)
      .map((x) => x.name)
      .join(' + ') || '—';
  const changeLabel = { stayed: 'Stayed', moved: 'Moved', shared: 'Shared', none: '—' }[c.constraintChange];
  const ids = [...new Set([...b.stations.map((x) => x.id), ...s.stations.map((x) => x.id)])];
  const limiting = s.stations.filter((x) => x.isBottleneck);

  return (
    <>
      <section className="panel">
        <div className={`summary-banner ${s.gapStatus === 'shortfall' ? 'is-short' : 'is-ok'}`}>
          <span className="summary-icon">{s.gapStatus === 'shortfall' ? '⚠' : '✓'}</span>
          <p>{c.verdict}</p>
        </div>
        <table className="grid-table compare-table">
          <thead>
            <tr>
              <th />
              <th className="num-col">Baseline</th>
              <th className="num-col">Scenario</th>
              <th className="num-col">Change</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Net production time</td>
              <td className="num-col mono">{n(b.netMinutes)} min</td>
              <td className="num-col mono">{n(s.netMinutes)} min</td>
              <td className="num-col mono">{delta(s.netMinutes - b.netMinutes, ' min')}</td>
            </tr>
            <tr>
              <td>Takt time</td>
              <td className="num-col mono">{b.taktSec === null ? '—' : `${n(b.taktSec, 1)} s`}</td>
              <td className="num-col mono">{s.taktSec === null ? '—' : `${n(s.taktSec, 1)} s`}</td>
              <td className="num-col mono">{b.taktSec !== null && s.taktSec !== null ? delta(s.taktSec - b.taktSec, ' s', 1) : '—'}</td>
            </tr>
            <tr className="emph">
              <td>Est. line capacity (units/shift)</td>
              <td className="num-col mono">{b.lineCapacityUnits ?? '—'}</td>
              <td className="num-col mono">{s.lineCapacityUnits ?? '—'}</td>
              <td className="num-col mono">{c.deltaUnits === null ? '—' : delta(c.deltaUnits, '')}</td>
            </tr>
            <tr className="emph">
              <td>Demand gap</td>
              <td className="num-col">
                <GapText gap={b.demandGap} />
              </td>
              <td className="num-col">
                <GapText gap={s.demandGap} />
              </td>
              <td />
            </tr>
            <tr>
              <td>Constraint</td>
              <td className="num-col">◆ {names(b)}</td>
              <td className="num-col">◆ {names(s)}</td>
              <td className="num-col">
                <span className={`tag ${c.constraintChange === 'moved' ? 'tag-warn' : ''}`}>{changeLabel}</span>
              </td>
            </tr>
          </tbody>
        </table>
        <div className="two-col small">
          <div>
            <strong>Inputs changed</strong>
            {c.changes.length === 0 ? (
              <p className="muted">None yet — edit the scenario inputs below.</p>
            ) : (
              <ul>
                {c.changes.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <strong>What drives the result</strong>
            <p>
              {limiting.length > 1 ? `${limiting.map((x) => x.name).join(' and ')} tie` : `${limiting[0]?.name} sets`} the line rate:{' '}
              <span className="mono">
                {n(s.netSeconds)} s ÷ {n(limiting[0]?.effectiveCycleSec ?? 0, 1)} s/unit = {n(s.lineCapacityRate ?? 0)} →{' '}
                {s.lineCapacityUnits} units
              </span>
              .
              {s.demandGap !== null && s.demandGap < 0 && s.taktSec !== null && (
                <>
                  {' '}
                  To meet demand, every station needs an effective cycle ≤ takt ({n(s.taktSec, 1)} s);{' '}
                  {s.stations
                    .filter((x) => x.loadVsTakt !== null && x.loadVsTakt > 1)
                    .map((x) => `${x.name} is ${n(x.effectiveCycleSec - s.taktSec!, 1)} s over`)
                    .join(', ')}
                  .
                </>
              )}
            </p>
            <button className="link-btn" onClick={() => setShowCalc(!showCalc)} aria-expanded={showCalc}>
              {showCalc ? 'Hide calculations' : 'Show calculations'}
            </button>
            {showCalc && (
              <>
                <TraceBox t={lineCapacityTrace(s)} />
                <TraceBox t={gapTrace(scenarioLine, s)} />
              </>
            )}
          </div>
        </div>
      </section>

      <section className="panel">
        <StationChart
          title="Station load vs takt — baseline and scenario"
          series={[
            { label: 'Baseline', analysis: b },
            { label: 'Scenario', analysis: s },
          ]}
          editing={{ seriesIndex: 1, onChange: onCycleChange }}
        />
        <p className="small muted chart-hint">Drag an orange bar (or focus it and press ↑/↓) to edit the scenario's cycle time.</p>
        <table className="grid-table compact">
          <thead>
            <tr>
              <th>Station</th>
              <th className="num-col">Baseline effective cycle (s)</th>
              <th className="num-col">Scenario effective cycle (s)</th>
              <th className="num-col">Baseline capacity</th>
              <th className="num-col">Scenario capacity</th>
              <th className="num-col">Change</th>
            </tr>
          </thead>
          <tbody>
            {ids.map((id) => {
              const bs = b.stations.find((x) => x.id === id);
              const ss = s.stations.find((x) => x.id === id);
              return (
                <tr key={id}>
                  <td>{ss?.name ?? bs?.name}</td>
                  <td className="num-col mono">
                    {bs ? n(bs.effectiveCycleSec, 1) : '—'} {bs?.isBottleneck && '◆'}
                  </td>
                  <td className="num-col mono">
                    {ss ? n(ss.effectiveCycleSec, 1) : '—'} {ss?.isBottleneck && '◆'}
                    {ss && ss.resources > 1 && (
                      <span className="muted">
                        {' '}
                        ({n(ss.cycleTimeSec)} s × {ss.resources})
                      </span>
                    )}
                  </td>
                  <td className="num-col mono">{bs ? n(bs.capacityUnits, 0) : '—'}</td>
                  <td className="num-col mono">{ss ? n(ss.capacityUnits, 0) : '—'}</td>
                  <td className="num-col mono">{bs && ss ? delta(ss.capacityUnits - bs.capacityUnits, '') : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {baselineLine.demandUnits !== scenarioLine.demandUnits && (
          <p className="note">Demand differs between baseline and scenario, so the takt references differ.</p>
        )}
      </section>
    </>
  );
}

function delta(v: number, unit: string, digits = 0) {
  if (Math.abs(v) < 1e-9) return '0';
  return `${v > 0 ? '+' : '−'}${n(Math.abs(v), digits)}${unit}`;
}
