import { useDeferredValue, useMemo, useState } from 'react';
import { n } from '../engine/explain';
import { hasLossData, inherentAvailability, oeeBreakdown, simStations } from '../engine/simulate';
import type { LineConfig, Reliability } from '../engine/types';
import type { ChangeOptions } from '../store';
import { Kpi } from './Analysis';
import { NumberField } from './fields';
import { AnimatedNumber } from './motion';
import { LossWaterfall } from './SimCharts';

const RUNS = 400;
const DEFAULT_CV = 0.1;
// Fixed decimals so 86.0% and 83.8% line up as figures of the same precision.
const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`;
const EMPTY: Reliability = { mtbfMin: 0, mttrMin: 0, scrapPct: 0 };

interface Props {
  line: LineConfig;
  onLineChange: (line: LineConfig, opts?: ChangeOptions) => void;
}

/**
 * OEE predicted from each station's breakdowns, cycle-time variation and scrap. Same model as the
 * Simulation tab, with the losses added one at a time so each gets its share of the gap.
 */
export function OeeView({ line, onLineChange }: Props) {
  const [buffer, setBuffer] = useState(2);
  const inputs = useDeferredValue({ line, buffer });
  const stale = inputs.line !== line || inputs.buffer !== buffer;
  const o = useMemo(() => oeeBreakdown(inputs.line, { defaultCv: DEFAULT_CV, buffer: inputs.buffer, runs: RUNS }), [inputs]);
  const sims = useMemo(() => simStations(inputs.line, DEFAULT_CV), [inputs.line]);

  if (!o) return <div className="panel empty">OEE needs a valid line with at least one station. Check Line Setup.</div>;

  const setRel = (id: string, patch: Partial<Reliability>) =>
    onLineChange(
      { ...line, stations: line.stations.map((s) => (s.id === id ? { ...s, reliability: { ...(s.reliability ?? EMPTY), ...patch } } : s)) },
      { label: 'Edit breakdowns and scrap', group: `rel:${id}:${Object.keys(patch)[0]}` },
    );

  const demand = line.demandUnits;
  const losses = [
    { key: 'Breakdowns', units: o.ideal - o.afterAvailability },
    { key: 'Cycle-time variation and blocking', units: o.afterAvailability - o.afterPerformance },
    { key: 'Scrap', units: o.afterPerformance - o.good },
  ].sort((a, b) => b.units - a.units);
  const needed = o.oee > 0 ? Math.ceil(demand / o.oee) : null;
  const meets = o.good >= demand;
  // Station whose breakdowns cost the constraint the most: most time down among the slowest stations.
  const worstDown = o.full.shares.map((s, i) => ({ i, down: s.down })).sort((a, b) => b.down - a.down)[0];

  return (
    <div className={`sim-view ${stale ? 'is-stale' : ''}`}>
      <section className="panel">
        <div className={`summary-banner ${meets ? 'is-ok' : 'is-short'}`} aria-live="polite">
          <span className="summary-icon">{meets ? '✓' : '⚠'}</span>
          <p className="oee-summary">
            Line OEE is <strong>{pct(o.oee, 0)}</strong>: of <strong>{o.ideal}</strong> ideal units per shift, the line makes{' '}
            <strong>{n(o.good, 0)}</strong> good ones. The biggest loss is {losses[0].key.toLowerCase()} ({n(losses[0].units, 0)} units).
            {!meets && needed !== null && (
              <>
                {' '}
                At this OEE, meeting demand of {demand} needs an ideal capacity of {needed} units per shift.
              </>
            )}
          </p>
        </div>
        <div className="kpi-row">
          <Kpi label="OEE" value={<AnimatedNumber value={o.oee} format={(v) => pct(v)} />} sub="Availability × Performance × Quality" />
          <Kpi
            label="Availability"
            value={<AnimatedNumber value={o.availability} format={(v) => pct(v)} />}
            sub="Output kept after breakdowns"
          />
          <Kpi
            label="Performance"
            value={<AnimatedNumber value={o.performance} format={(v) => pct(v)} />}
            sub="Kept after variation and blocking"
          />
          <Kpi
            label="Quality"
            value={<AnimatedNumber value={o.quality} format={(v) => pct(v)} />}
            sub={`${n(o.full.scrapped, 1)} parts scrapped per shift`}
          />
        </div>
      </section>

      <div className="sim-grid">
        <section className="panel">
          <LossWaterfall
            ideal={o.ideal}
            afterAvailability={o.afterAvailability}
            afterPerformance={o.afterPerformance}
            good={o.good}
            demand={demand}
          />
          <label className="field inline-field">
            <span className="field-label">Buffer places between stations: {buffer}</span>
            <input
              type="range"
              min={0}
              max={8}
              value={buffer}
              onChange={(e) => setBuffer(Number(e.target.value))}
              aria-label="Buffer places between stations"
            />
          </label>
          <p className="small muted">
            Losses are added one at a time on the same random shifts: breakdowns first, then 10% cycle-time variation (or each station's
            time-study spread), then scrap. So A × P × Q equals good ÷ ideal exactly. {RUNS} shifts per step.
          </p>
        </section>

        <section className="panel">
          <h3>Breakdowns and scrap by station</h3>
          <table className="grid-table compact oee-table">
            <thead>
              <tr>
                <th>Station</th>
                <th className="num-col">MTBF (min)</th>
                <th className="num-col">MTTR (min)</th>
                <th className="num-col">Scrap (%)</th>
                <th className="num-col">Availability</th>
                <th className="num-col">Time down</th>
              </tr>
            </thead>
            <tbody>
              {line.stations.map((s, i) => {
                const r = s.reliability ?? EMPTY;
                const share = o.full.shares[i];
                return (
                  <tr key={s.id}>
                    <td>
                      {s.name}
                      {worstDown && worstDown.i === i && worstDown.down > 0.005 && <span className="tag tag-warn">Most downtime</span>}
                    </td>
                    <td className="num-col">
                      <NumberField
                        ariaLabel={`${s.name} mean time between failures in minutes`}
                        value={r.mtbfMin}
                        min={0}
                        step={10}
                        width={76}
                        onChange={(v) => Number.isFinite(v) && setRel(s.id, { mtbfMin: Math.max(0, v) })}
                      />
                    </td>
                    <td className="num-col">
                      <NumberField
                        ariaLabel={`${s.name} mean time to repair in minutes`}
                        value={r.mttrMin}
                        min={0}
                        step={1}
                        width={70}
                        onChange={(v) => Number.isFinite(v) && setRel(s.id, { mttrMin: Math.max(0, v) })}
                      />
                    </td>
                    <td className="num-col">
                      <NumberField
                        ariaLabel={`${s.name} scrap in percent`}
                        value={r.scrapPct}
                        min={0}
                        step={0.5}
                        width={70}
                        onChange={(v) => Number.isFinite(v) && setRel(s.id, { scrapPct: Math.min(99, Math.max(0, v)) })}
                      />
                    </td>
                    <td className="num-col mono">
                      {r.mtbfMin > 0 && r.mttrMin > 0 ? pct(inherentAvailability(r.mtbfMin, r.mttrMin)) : '—'}
                    </td>
                    <td className="num-col mono">{share ? pct(share.down) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!hasLossData(line) && (
            <p className="note">No breakdown or scrap data yet. Add MTBF, MTTR or scrap for a station to see their effect.</p>
          )}
          <p className="small muted">
            MTBF is the average running time between failures and MTTR the average repair time; leave either at 0 if the station doesn't
            break down. Availability = MTBF ÷ (MTBF + MTTR). A station's breakdowns cost output mainly when it is the constraint or when its
            buffers run dry. Ideal output uses the slowest station ({n(Math.max(...sims.map((s) => s.meanSec)), 1)} s) over net production
            time. Planned stops (breaks, changeovers) are already outside net time, so they aren't counted as losses here.
          </p>
        </section>
      </div>
    </div>
  );
}
