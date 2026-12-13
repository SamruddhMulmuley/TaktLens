import { useState } from 'react';
import { analyzeLine } from '../engine/capacity';
import { n, type Trace } from '../engine/explain';
import {
  analyzeTimeStudy,
  defaultTimeStudy,
  parseReadings,
  roundCycle,
  type Confidence,
  type TimeStudy,
  type TimeStudyResult,
} from '../engine/timestudy';
import type { LineConfig, Station } from '../engine/types';
import { Kpi } from './Analysis';
import { Field, NumberField } from './fields';
import { Stopwatch } from './Stopwatch';
import { useFeedback } from './feedback';
import { useUndo } from './undo';
import type { ChangeOptions } from '../store';
import { StudyChart } from './StudyChart';

interface Props {
  line: LineConfig;
  onLineChange: (line: LineConfig, opts?: ChangeOptions) => void;
}

/** Short status for the station list. */
function studyStatus(s: Station): { text: string; cls: string } {
  if (!s.timeStudy) return { text: 'No study', cls: '' };
  const r = analyzeTimeStudy(s.timeStudy);
  if (!r.valid) return { text: 'Incomplete', cls: 'tag-warn' };
  const st = roundCycle(r.standardTime!);
  if (r.adequate === false) return { text: `ST ${n(st, 1)} s · needs ${r.requiredN} readings`, cls: 'tag-warn' };
  return { text: `ST ${n(st, 1)} s${st === s.cycleTimeSec ? ' · in use' : ''}`, cls: st === s.cycleTimeSec ? 'tag-ok' : '' };
}

export function TimeStudyView({ line, onLineChange }: Props) {
  const firstWithStudy = line.stations.find((s) => s.timeStudy) ?? line.stations[0];
  const [selectedId, setSelectedId] = useState<string | null>(firstWithStudy?.id ?? null);
  const station = line.stations.find((s) => s.id === selectedId) ?? null;

  const updateStation = (id: string, patch: Partial<Station> | ((s: Station) => Station), opts?: ChangeOptions) =>
    onLineChange(
      {
        ...line,
        stations: line.stations.map((s) => (s.id === id ? (typeof patch === 'function' ? patch(s) : { ...s, ...patch }) : s)),
      },
      opts,
    );

  if (line.stations.length === 0) {
    return <div className="panel empty">Add stations in Line Setup before recording time studies.</div>;
  }

  return (
    <div className="study-layout">
      <aside className="panel scenario-list">
        <h3>Stations</h3>
        <ul>
          {line.stations.map((s, i) => {
            const st = studyStatus(s);
            return (
              <li key={s.id}>
                <button className={`scenario-item ${s.id === selectedId ? 'active' : ''}`} onClick={() => setSelectedId(s.id)}>
                  <span className="scenario-name">
                    {i + 1}. {s.name}
                  </span>
                  <span className="small muted">Cycle {n(s.cycleTimeSec, 1)} s</span>
                  <span className={`tag ${st.cls}`}>{st.text}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {station && (
        <div className="study-main">
          {station.timeStudy ? (
            <StudyEditor
              key={station.id}
              line={line}
              station={station}
              onStudyChange={(timeStudy) => updateStation(station.id, { timeStudy })}
              onApply={(cycleTimeSec) => updateStation(station.id, { cycleTimeSec }, { label: `Use standard time for ${station.name}` })}
              onRemove={() =>
                updateStation(
                  station.id,
                  (s) => {
                    const rest = { ...s };
                    delete rest.timeStudy;
                    return rest;
                  },
                  { label: `Remove ${station.name} time study` },
                )
              }
            />
          ) : (
            <section className="panel empty-study">
              <h3>{station.name}: no time study yet</h3>
              <p className="muted">
                Record stopwatch readings for one unit at a time. TaktLens turns them into a standard time (mean × rating × allowance),
                flags abnormal cycles, and tells you whether you've taken enough readings.
              </p>
              <button className="btn btn-primary" onClick={() => updateStation(station.id, { timeStudy: defaultTimeStudy() })}>
                Start a time study
              </button>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function StudyEditor({
  line,
  station,
  onStudyChange,
  onApply,
  onRemove,
}: {
  line: LineConfig;
  station: Station;
  onStudyChange: (t: TimeStudy) => void;
  onApply: (cycleTimeSec: number) => void;
  onRemove: () => void;
}) {
  const { toast } = useFeedback();
  const undo = useUndo();
  const [entry, setEntry] = useState('');
  const study = station.timeStudy!;
  const r = analyzeTimeStudy(study);
  const set = (patch: Partial<TimeStudy>) => onStudyChange({ ...study, ...patch });
  const setObs = (i: number, patch: Partial<TimeStudy['observations'][number]>) =>
    set({ observations: study.observations.map((o, j) => (j === i ? { ...o, ...patch } : o)) });

  const addReadings = () => {
    const { values, rejected } = parseReadings(entry);
    if (values.length) set({ observations: [...study.observations, ...values.map((value) => ({ value, excluded: false }))] });
    if (rejected.length) toast(`Skipped ${rejected.map((x) => `"${x}"`).join(', ')}: readings must be numbers above 0.`, 'error');
    setEntry(rejected.join(' '));
  };

  const st = r.standardTime !== null ? roundCycle(r.standardTime) : null;
  const differs = st !== null && st !== station.cycleTimeSec;
  const before = analyzeLine(line);
  const after =
    st !== null
      ? analyzeLine({ ...line, stations: line.stations.map((s) => (s.id === station.id ? { ...s, cycleTimeSec: st } : s)) })
      : null;

  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h3 className="study-title">Time study: {station.name}</h3>
          <button
            className="btn btn-danger"
            onClick={() => {
              onRemove();
              toast(`Removed ${station.name}'s time study (${study.observations.length} readings).`, 'info', {
                label: 'Undo',
                onClick: undo,
              });
            }}
          >
            Remove study
          </button>
        </div>

        {r.valid && st !== null && (
          <div className={`summary-banner ${differs ? 'is-short' : 'is-ok'} study-banner`} aria-live="polite">
            <span className="summary-icon">{differs ? 'ℹ' : '✓'}</span>
            <p>
              {differs ? (
                <>
                  Standard time is <strong>{n(st, 1)} s</strong>; the station currently uses {n(station.cycleTimeSec, 1)} s.
                  {after?.valid && before.valid && after.lineCapacityUnits !== before.lineCapacityUnits && (
                    <>
                      {' '}
                      Applying it changes line capacity from {before.lineCapacityUnits} to {after.lineCapacityUnits} units per shift.
                    </>
                  )}
                </>
              ) : (
                <>
                  {station.name}'s cycle time ({n(station.cycleTimeSec, 1)} s) matches this study's standard time.
                </>
              )}
              {r.adequate === false && <> The sample is too small to rely on yet.</>}
            </p>
            {differs && (
              <button
                className="btn btn-primary"
                onClick={() => {
                  onApply(st);
                  toast(
                    `${station.name} cycle time set to ${n(st, 1)} s.` +
                      (after?.lineCapacityUnits !== null && after?.lineCapacityUnits !== undefined
                        ? ` Line capacity: ${after.lineCapacityUnits} units per shift.`
                        : ''),
                    'success',
                    { label: 'Undo', onClick: undo },
                  );
                }}
              >
                Use {n(st, 1)} s as cycle time
              </button>
            )}
          </div>
        )}
        {r.issues.map((i) => (
          <div key={i} className="alert alert-error">
            ⚠ {i}
          </div>
        ))}
        {r.warnings.map((w) => (
          <div key={w} className="alert alert-warn">
            ⚠ {w}
          </div>
        ))}

        {r.valid && <StudyKpis study={study} r={r} />}
      </section>

      {r.valid && (
        <section className="panel">
          <StudyChart study={study} result={r} />
        </section>
      )}

      <div className="study-grid">
        <section className="panel">
          <h3>
            Readings ({r.n} used of {study.observations.length})
          </h3>
          <div className="btn-row add-readings">
            <textarea
              rows={2}
              value={entry}
              aria-label="New readings in seconds"
              placeholder="Type or paste readings in seconds, e.g. 74 76 75"
              onChange={(e) => setEntry(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  addReadings();
                }
              }}
            />
            <button className="btn btn-primary" onClick={addReadings} disabled={!entry.trim()}>
              Add readings
            </button>
          </div>
          <Stopwatch onLap={(value) => set({ observations: [...study.observations, { value, excluded: false }] })} />
          {study.observations.length === 0 ? (
            <p className="empty small">No readings yet. Time one unit at a time, from the same start and end points every cycle.</p>
          ) : (
            <table className="grid-table compact readings-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th className="num-col">Seconds</th>
                  <th>Use</th>
                  <th>Note</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {study.observations.map((o, i) => {
                  const flagged = r.outlierIndices.includes(i);
                  return (
                    <tr key={i} className={o.excluded ? 'row-excluded' : ''}>
                      <td className="muted">{i + 1}</td>
                      <td className="num-col">
                        <NumberField
                          ariaLabel={`Reading ${i + 1} in seconds`}
                          value={o.value}
                          onChange={(v) => setObs(i, { value: v })}
                          step={0.1}
                          min={0}
                          width={80}
                          invalid={!(o.value > 0)}
                        />
                        {flagged && (
                          <span className="tag tag-warn flag" title="Outside Q1 − 1.5·IQR to Q3 + 1.5·IQR">
                            ⚑ Abnormal
                          </span>
                        )}
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          checked={!o.excluded}
                          aria-label={`Use reading ${i + 1}`}
                          onChange={(e) => setObs(i, { excluded: !e.target.checked })}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="note-input"
                          value={o.note ?? ''}
                          placeholder={o.excluded ? 'Why excluded?' : ''}
                          aria-label={`Note for reading ${i + 1}`}
                          onChange={(e) => setObs(i, { note: e.target.value || undefined })}
                        />
                      </td>
                      <td>
                        <button
                          className="icon-btn danger"
                          aria-label={`Remove reading ${i + 1}`}
                          onClick={() => set({ observations: study.observations.filter((_, j) => j !== i) })}
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <section className="panel">
          <h3>Rating, allowance and precision</h3>
          <div className="fields-col">
            <Field label="Performance rating" unit="%" hint="100% = normal pace. Rate faster operators above 100%, slower below.">
              <NumberField ariaLabel="Performance rating percent" value={study.ratingPct} onChange={(v) => set({ ratingPct: v })} min={1} />
            </Field>
            <Field label="PF&D allowance" unit="%" hint="Personal, fatigue and unavoidable delay time added to normal time.">
              <NumberField
                ariaLabel="Allowance percent"
                value={study.allowancePct}
                onChange={(v) => set({ allowancePct: v })}
                min={0}
                step={0.5}
              />
            </Field>
            <label className="field">
              <span className="field-label">Allowance is a % of</span>
              <select
                value={study.allowanceBasis}
                aria-label="Allowance basis"
                onChange={(e) => set({ allowanceBasis: e.target.value as TimeStudy['allowanceBasis'] })}
              >
                <option value="normal">Normal time: ST = NT × (1 + A)</option>
                <option value="shift">Working shift: ST = NT ÷ (1 − A)</option>
              </select>
            </label>
            <div className="fields-row">
              <label className="field">
                <span className="field-label">Confidence</span>
                <select
                  value={study.confidencePct}
                  aria-label="Confidence level"
                  onChange={(e) => set({ confidencePct: Number(e.target.value) as Confidence })}
                >
                  <option value={90}>90%</option>
                  <option value={95}>95%</option>
                  <option value={99}>99%</option>
                </select>
              </label>
              <Field label="Accuracy" unit="± %">
                <NumberField
                  ariaLabel="Accuracy percent"
                  value={study.accuracyPct}
                  onChange={(v) => set({ accuracyPct: v })}
                  min={0.1}
                  step={0.5}
                  width={70}
                />
              </Field>
            </div>
          </div>
          <p className="note">
            Apply each loss once. If this allowance already covers delays, don't also count them as planned non-production time in Line
            Setup.
          </p>
        </section>
      </div>
    </>
  );
}

function StudyKpis({ study, r }: { study: TimeStudy; r: TimeStudyResult }) {
  const A = study.allowancePct;
  const meanTrace: Trace = {
    label: 'Mean observed time',
    formula: 'sum of used readings ÷ number of used readings',
    substitution: `${n(r.mean! * r.n)} s ÷ ${r.n}`,
    result: `${n(r.mean!)} s`,
  };
  const ntTrace: Trace = {
    label: 'Normal time',
    formula: 'mean observed time × performance rating',
    substitution: `${n(r.mean!)} s × ${n(study.ratingPct)}%`,
    result: `${n(r.normalTime!)} s`,
  };
  const stTrace: Trace = {
    label: 'Standard time',
    formula: study.allowanceBasis === 'normal' ? 'normal time × (1 + allowance)' : 'normal time ÷ (1 − allowance)',
    substitution: study.allowanceBasis === 'normal' ? `${n(r.normalTime!)} s × (1 + ${n(A)}%)` : `${n(r.normalTime!)} s ÷ (1 − ${n(A)}%)`,
    result: `${n(r.standardTime!, 3)} s → ${n(roundCycle(r.standardTime!), 1)} s`,
  };
  const nTrace: Trace | undefined =
    r.requiredN === null
      ? undefined
      : {
          label: 'Readings needed',
          formula: "n' = (t × s ÷ (accuracy × mean))², t with n − 1 degrees of freedom",
          substitution: `(${r.tValue} × ${n(r.stdDev!, 3)} ÷ (${n(study.accuracyPct)}% × ${n(r.mean!)}))²`,
          result: `${n(((r.tValue! * r.stdDev!) / ((study.accuracyPct / 100) * r.mean!)) ** 2, 2)} → ${r.requiredN} readings`,
        };

  return (
    <div className="kpi-row">
      <Kpi
        label="Mean observed time"
        value={`${n(r.mean!, 2)} s`}
        sub={`${r.n} readings · s = ${r.stdDev === null ? '—' : n(r.stdDev, 2)} · CV ${r.cv === null ? '—' : `${n(r.cv * 100, 1)}%`}`}
        trace={meanTrace}
      />
      <Kpi label="Normal time" value={`${n(r.normalTime!, 2)} s`} sub={`Rating ${n(study.ratingPct)}%`} trace={ntTrace} />
      <Kpi
        label="Standard time"
        value={`${n(roundCycle(r.standardTime!), 1)} s`}
        sub={`Allowance ${n(A)}% of ${study.allowanceBasis === 'normal' ? 'normal time' : 'shift'}`}
        trace={stTrace}
      />
      <Kpi
        label="Sample size"
        value={
          r.adequate === null ? (
            '—'
          ) : r.adequate ? (
            <span className="status-good">✓ Enough</span>
          ) : (
            <span className="status-critical">▼ {r.requiredN! - r.n} more</span>
          )
        }
        sub={
          r.requiredN === null
            ? 'Need 2+ readings'
            : `${r.n} of ${r.requiredN} needed for ±${n(study.accuracyPct)}% at ${study.confidencePct}% confidence`
        }
        trace={nTrace}
      />
    </div>
  );
}
