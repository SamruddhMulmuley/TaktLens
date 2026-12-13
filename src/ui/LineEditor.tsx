import { newId } from '../store';
import type { LineConfig, Station, ValidationIssue } from '../engine/types';
import { analyzeTimeStudy, roundCycle } from '../engine/timestudy';
import { Field, NumberField } from './fields';

interface Props {
  line: LineConfig;
  onChange: (line: LineConfig) => void;
  issues: ValidationIssue[];
  /** In scenario mode, show the baseline value beside any changed input. */
  compareTo?: LineConfig;
  showLineName?: boolean;
}

export function LineEditor({ line, onChange, issues, compareTo, showLineName = true }: Props) {
  const has = (field: string) => issues.some((i) => i.field === field);
  const set = <K extends keyof LineConfig>(k: K, v: LineConfig[K]) => onChange({ ...line, [k]: v });
  const setStation = (id: string, patch: Partial<Station>) =>
    set(
      'stations',
      line.stations.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    );
  const move = (i: number, d: -1 | 1) => {
    const next = [...line.stations];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    set('stations', next);
  };
  const was = (k: 'shiftMinutes' | 'breakMinutes' | 'otherPlannedMinutes' | 'demandUnits') =>
    compareTo && compareTo[k] !== line[k] ? <span className="was">was {compareTo[k]}</span> : null;
  const baseStation = (id: string) => compareTo?.stations.find((s) => s.id === id);
  const net = line.shiftMinutes - line.breakMinutes - line.otherPlannedMinutes;

  return (
    <div className="line-editor">
      <section className="panel">
        <h3>Shift and demand</h3>
        <div className="fields-grid">
          {showLineName && (
            <Field label="Line name">
              <input type="text" value={line.name} onChange={(e) => set('name', e.target.value)} style={{ width: 260 }} />
            </Field>
          )}
          <Field label="Shift length" unit="min">
            <NumberField
              ariaLabel="Shift length in minutes"
              value={line.shiftMinutes}
              onChange={(v) => set('shiftMinutes', v)}
              invalid={has('shiftMinutes')}
            />
            {was('shiftMinutes')}
          </Field>
          <Field label="Scheduled breaks" unit="min">
            <NumberField
              ariaLabel="Scheduled breaks in minutes"
              value={line.breakMinutes}
              onChange={(v) => set('breakMinutes', v)}
              invalid={has('breakMinutes')}
              min={0}
            />
            {was('breakMinutes')}
          </Field>
          <Field label="Other planned non-production" unit="min" hint="Start-up meeting, planned changeover/setup, cleanup">
            <NumberField
              ariaLabel="Other planned non-production minutes"
              value={line.otherPlannedMinutes}
              onChange={(v) => set('otherPlannedMinutes', v)}
              invalid={has('otherPlannedMinutes')}
              min={0}
            />
            {was('otherPlannedMinutes')}
          </Field>
          <Field label="Demand" unit="units / shift">
            <NumberField
              ariaLabel="Demand in units per shift"
              value={line.demandUnits}
              onChange={(v) => set('demandUnits', v)}
              invalid={has('demandUnits')}
              min={0}
            />
            {was('demandUnits')}
          </Field>
          <div className="field">
            <span className="field-label">Net production time</span>
            <span className="readout">{Number.isFinite(net) ? `${net} min` : '—'}</span>
          </div>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={line.cycleTimesIncludeAllowances}
            onChange={(e) => set('cycleTimesIncludeAllowances', e.target.checked)}
          />
          Cycle times already include a setup/downtime allowance
          <span className="hint"> — if checked, don't also deduct that loss as planned non-production time.</span>
        </label>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Stations ({line.stations.length}) — in flow order</h3>
          <button
            className="btn"
            onClick={() =>
              set('stations', [
                ...line.stations,
                { id: newId('st'), name: `Station ${line.stations.length + 1}`, cycleTimeSec: 60, resources: 1 },
              ])
            }
          >
            + Add station
          </button>
        </div>
        {line.stations.length === 0 ? (
          <p className="empty">No stations yet. Add one, or import a station CSV.</p>
        ) : (
          <table className="grid-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Station</th>
                <th>ID</th>
                <th className="num-col">Cycle time, 1 resource (s/unit)</th>
                <th className="num-col">Parallel resources</th>
                <th className="num-col">Effective cycle (s/unit)</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {line.stations.map((s, i) => {
                const b = baseStation(s.id);
                const eff = s.cycleTimeSec / s.resources;
                return (
                  <tr key={s.id}>
                    <td className="muted">{i + 1}</td>
                    <td>
                      <input
                        type="text"
                        value={s.name}
                        aria-label={`Station ${i + 1} name`}
                        className={has(`stations.${s.id}.name`) ? 'invalid' : ''}
                        onChange={(e) => setStation(s.id, { name: e.target.value })}
                      />
                      {compareTo && !b && <span className="was">new</span>}
                      <StudyBadge station={s} />
                    </td>
                    <td className="mono muted">{s.id}</td>
                    <td className="num-col">
                      <NumberField
                        ariaLabel={`${s.name} cycle time in seconds`}
                        value={s.cycleTimeSec}
                        onChange={(v) => setStation(s.id, { cycleTimeSec: v })}
                        invalid={has(`stations.${s.id}.cycleTimeSec`)}
                        step={0.5}
                        min={0}
                      />
                      {b && b.cycleTimeSec !== s.cycleTimeSec && <span className="was">was {b.cycleTimeSec}</span>}
                    </td>
                    <td className="num-col">
                      <NumberField
                        ariaLabel={`${s.name} parallel resources`}
                        value={s.resources}
                        onChange={(v) => setStation(s.id, { resources: v })}
                        invalid={has(`stations.${s.id}.resources`)}
                        min={1}
                        width={64}
                      />
                      {b && b.resources !== s.resources && <span className="was">was {b.resources}</span>}
                    </td>
                    <td className="num-col mono">{Number.isFinite(eff) && eff > 0 ? eff.toFixed(1) : '—'}</td>
                    <td className="row-actions">
                      <button className="icon-btn" aria-label={`Move ${s.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                        ↑
                      </button>
                      <button
                        className="icon-btn"
                        aria-label={`Move ${s.name} down`}
                        disabled={i === line.stations.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        ↓
                      </button>
                      <button
                        className="icon-btn danger"
                        aria-label={`Remove ${s.name}`}
                        onClick={() =>
                          set(
                            'stations',
                            line.stations.filter((x) => x.id !== s.id),
                          )
                        }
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
        {line.stations.some((s) => s.resources > 1) && (
          <p className="note">
            Parallel resources assume identical equipment that can run concurrently, with enough work, staffing and material to support
            them. Effective cycle = single-resource cycle ÷ resources.
          </p>
        )}
      </section>

      {issues.length > 0 && (
        <div className="alert alert-error" role="alert">
          <strong>
            ⚠ {issues.length} input {issues.length === 1 ? 'issue' : 'issues'} — results are paused until fixed:
          </strong>
          <ul>
            {issues.map((i) => (
              <li key={i.field + i.message}>{i.message}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Shows when a station has a time study, and whether its cycle time matches the study's standard time. */
function StudyBadge({ station }: { station: Station }) {
  if (!station.timeStudy) return null;
  const r = analyzeTimeStudy(station.timeStudy);
  if (!r.valid) return <span className="tag study-badge">⏱ study incomplete</span>;
  const st = roundCycle(r.standardTime!);
  return st === station.cycleTimeSec ? (
    <span className="tag tag-ok study-badge" title="Cycle time matches the time study's standard time">
      ⏱ from study
    </span>
  ) : (
    <span className="tag tag-warn study-badge" title="Open Time Study to apply the standard time">
      ⏱ study says {st} s
    </span>
  );
}
