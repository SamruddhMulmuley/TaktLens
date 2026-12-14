import { useDeferredValue, useMemo, useState } from 'react';
import { n } from '../engine/explain';
import { bufferSweep, hasLossData, simConfigFor, simulate } from '../engine/simulate';
import type { LineConfig, Scenario } from '../engine/types';
import { Kpi } from './Analysis';
import { NumberField } from './fields';
import { AnimatedNumber } from './motion';
import { BufferChart, OutputHistogram, StationStates } from './SimCharts';

const RUNS = 500;
const SWEEP_RUNS = 200;
const MAX_BUFFER = 8;
const pct = (v: number) => `${n(v * 100, 0)}%`;

interface Props {
  line: LineConfig;
  scenarios: Scenario[];
}

export function SimulationView({ line, scenarios }: Props) {
  const [sourceId, setSourceId] = useState<string>('line');
  const [defaultCvPct, setDefaultCvPct] = useState(10);
  const [buffer, setBuffer] = useState(2);
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const [seed, setSeed] = useState(42);
  const [withLosses, setWithLosses] = useState(true);

  const source = sourceId === 'line' ? null : (scenarios.find((s) => s.id === sourceId) ?? null);
  const simLine = source?.line ?? line;
  const sourceName = source ? source.name : 'Current line';
  const lossData = hasLossData(simLine);
  const losses = withLosses && lossData;

  // Simulating is quick (tens of ms), but defer it so sliders stay smooth while dragging.
  const inputs = useDeferredValue({ simLine, defaultCv: defaultCvPct / 100, buffer, overrides, seed, losses });
  const stale =
    inputs.simLine !== simLine ||
    inputs.buffer !== buffer ||
    inputs.defaultCv !== defaultCvPct / 100 ||
    inputs.overrides !== overrides ||
    inputs.seed !== seed ||
    inputs.losses !== losses;

  const cfg = useMemo(
    () =>
      simConfigFor(inputs.simLine, {
        defaultCv: inputs.defaultCv,
        buffer: inputs.buffer,
        runs: RUNS,
        seed: inputs.seed,
        overrides: inputs.overrides,
        losses: { breakdowns: inputs.losses, scrap: inputs.losses },
      }),
    [inputs],
  );
  const result = useMemo(() => (cfg ? simulate(cfg) : null), [cfg]);
  // The sweep ignores the buffer setting, so it only re-runs when the line or variation changes.
  const sweepKey = cfg ? { ...cfg, buffer: 0, runs: SWEEP_RUNS } : null;
  const sweep = useMemo(
    () => (sweepKey ? bufferSweep(sweepKey, MAX_BUFFER) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inputs.simLine, inputs.defaultCv, inputs.overrides, inputs.seed, inputs.losses],
  );

  if (!cfg || !result) {
    return <div className="panel empty">Simulation needs a valid line with at least one station. Check Line Setup.</div>;
  }

  const demand = cfg.demandUnits;
  const lost = result.deterministic - result.mean;
  const meets = result.pMeetDemand;
  const bestBuffer = sweep.length ? sweep[sweep.length - 1] : null;

  return (
    <div className={`sim-view ${stale ? 'is-stale' : ''}`}>
      <section className="panel">
        <div className={`summary-banner ${meets >= 0.9 ? 'is-ok' : 'is-short'}`} aria-live="polite">
          <span className="summary-icon">{meets >= 0.9 ? '✓' : '⚠'}</span>
          <p className="sim-summary">
            {sourceName}: on paper it makes <strong>{result.deterministic}</strong> units per shift. With cycle-time variation
            {inputs.losses ? ', breakdowns and scrap' : ''} it averages <strong>{n(result.mean, 0)}</strong> (most shifts {n(result.p10, 0)}
            –{n(result.p90, 0)}) and meets demand of {demand} on <strong>{pct(meets)}</strong> of shifts.
            {lost >= 1 && ` ${inputs.losses ? 'Together they cost' : 'Variation costs'} about ${n(lost, 0)} units per shift.`}
          </p>
        </div>

        <div className="sim-controls">
          <label className="field">
            <span className="field-label">Simulate</span>
            <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} aria-label="Line or scenario to simulate">
              <option value="line">Current line</option>
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  Scenario: {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Buffer places between stations: {buffer}</span>
            <input
              type="range"
              min={0}
              max={MAX_BUFFER}
              value={buffer}
              onChange={(e) => setBuffer(Number(e.target.value))}
              aria-label="Buffer places between stations"
            />
          </label>
          <label className="field">
            <span className="field-label">Default variation (CV): {defaultCvPct}%</span>
            <input
              type="range"
              min={0}
              max={30}
              value={defaultCvPct}
              onChange={(e) => setDefaultCvPct(Number(e.target.value))}
              aria-label="Default coefficient of variation in percent"
            />
          </label>
          {lossData && (
            <label className="check-field">
              <input type="checkbox" checked={withLosses} onChange={(e) => setWithLosses(e.target.checked)} /> Include breakdowns and scrap
              <span className="small muted"> (set on the OEE tab)</span>
            </label>
          )}
          <button className="btn" onClick={() => setSeed((s) => s + 1)} title="Run a fresh set of random shifts">
            ↻ New random shifts
          </button>
        </div>

        <div className="kpi-row">
          <Kpi
            label="Average output"
            value={<AnimatedNumber value={result.mean} format={(v) => `${n(v, 0)} units`} />}
            sub={`vs ${result.deterministic} on paper`}
          />
          <Kpi label="Typical range" value={`${n(result.p10, 0)}–${n(result.p90, 0)}`} sub="P10–P90 of simulated shifts" />
          <Kpi label="Shifts meeting demand" value={<AnimatedNumber value={meets} format={pct} />} sub={`Demand ${demand} units`} />
          <Kpi
            label={inputs.losses ? 'Lost to variation and losses' : 'Lost to variation'}
            value={<AnimatedNumber value={Math.max(0, lost)} format={(v) => `${n(v, 1)} units`} />}
            sub="per shift, on average"
          />
        </div>
      </section>

      <div className="sim-grid">
        <section className="panel">
          <OutputHistogram units={result.units} demand={demand} deterministic={result.deterministic} />
        </section>
        <section className="panel">
          <BufferChart sweep={sweep} current={buffer} demand={demand} onPick={setBuffer} />
          {bestBuffer && sweep[0] && (
            <p className="note">
              Going from no buffers to {MAX_BUFFER} places recovers {n(bestBuffer.mean - sweep[0].mean, 1)} units per shift; buffers absorb
              variation but can't add capacity beyond the slowest station. Click a point to try that size.
            </p>
          )}
        </section>
      </div>

      <div className="sim-grid">
        <section className="panel">
          <StationStates stations={cfg.stations} shares={result.shares} />
          <p className="note">
            Stations before a bottleneck spend time <strong>blocked</strong>; stations after it are <strong>starved</strong>. Where both
            appear, variation or breakdowns are moving the constraint around.
          </p>
        </section>
        <section className="panel">
          <h3>Variation by station</h3>
          <table className="grid-table compact">
            <thead>
              <tr>
                <th>Station</th>
                <th className="num-col">Time per unit</th>
                <th className="num-col">CV (%)</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {cfg.stations.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td className="num-col mono">{n(s.meanSec, 1)} s</td>
                  <td className="num-col">
                    <NumberField
                      ariaLabel={`${s.name} variation in percent`}
                      value={Math.round(s.cv * 1000) / 10}
                      min={0}
                      step={0.5}
                      width={70}
                      onChange={(v) => Number.isFinite(v) && v >= 0 && setOverrides({ ...overrides, [s.id]: v / 100 })}
                    />
                  </td>
                  <td>
                    <span className={`tag ${s.cvSource === 'study' ? 'tag-ok' : s.cvSource === 'custom' ? 'tag-warn' : ''}`}>
                      {s.cvSource === 'study' ? 'time study' : s.cvSource === 'custom' ? 'custom' : 'default'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {Object.keys(overrides).length > 0 && (
            <button className="btn" onClick={() => setOverrides({})}>
              Clear custom values
            </button>
          )}
          <p className="small muted">
            CV is the standard deviation of cycle time ÷ its mean. A station's time study supplies it while the cycle time still matches the
            study; otherwise the default applies. Manual work is often 5–15%. Each run simulates one shift in steady state ({RUNS} runs,
            lognormal cycle times, blocking when a buffer is full). Breakdowns and scrap come from the OEE tab.
          </p>
        </section>
      </div>
    </div>
  );
}
