import { useRef, useState } from 'react';
import { n } from '../engine/explain';
import { histogram, type SimStation, type StationTimeShares } from '../engine/simulate';

const W = 760;
const pct = (v: number) => `${n(v * 100, 0)}%`;

function niceStep(range: number, target = 5): number {
  const raw = range / target;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const f = raw / mag;
  return (f >= 5 ? 10 : f >= 2 ? 5 : f >= 1 ? 2 : 1) * mag;
}

/** Units per shift across simulated shifts, with demand and the no-variation result marked. */
export function OutputHistogram({ units, demand, deterministic }: { units: number[]; demand: number; deterministic: number }) {
  const [hover, setHover] = useState<{ x: number; y: number; i: number } | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const H = 250;
  const M = { top: 30, right: 20, bottom: 42, left: 52 };
  const bins = histogram(units);
  if (bins.length === 0) return null;
  const lo = Math.min(bins[0].from, demand, deterministic) - 1;
  const hi = Math.max(bins[bins.length - 1].to, demand, deterministic) + 2;
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const x = (v: number) => M.left + ((v - lo) / (hi - lo)) * plotW;
  const maxC = Math.max(...bins.map((b) => b.count));
  const yStep = niceStep(maxC, 4);
  const yMax = Math.ceil(maxC / yStep) * yStep;
  const y = (c: number) => M.top + plotH - (c / yMax) * plotH;
  const xStep = niceStep(hi - lo, 8);
  const xTicks: number[] = [];
  for (let t = Math.ceil(lo / xStep) * xStep; t <= hi; t += xStep) if (x(t + 0.5) <= W - M.right - 8) xTicks.push(t);
  const refLine = (v: number, label: string, cls: string, dy: number) => (
    <g pointerEvents="none">
      <line x1={x(v + 0.5)} x2={x(v + 0.5)} y1={M.top - 8} y2={M.top + plotH} className={cls} />
      {/* Labels near the right edge sit to the left of their line so they aren't cut off. */}
      <text
        x={x(v + 0.5) > W - M.right - 110 ? x(v + 0.5) - 4 : x(v + 0.5) + 4}
        y={M.top - 10 + dy}
        textAnchor={x(v + 0.5) > W - M.right - 110 ? 'end' : 'start'}
        className="takt-label"
      >
        {label}
      </text>
    </g>
  );

  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">Units per shift across {n(units.length)} simulated shifts</span>
        <span className="chart-legend">
          <span className="legend-item">
            <span className="swatch" style={{ background: 'var(--series-1)' }} /> Shifts
          </span>
          <span className="legend-item">
            <span className="swatch-dash" /> Demand
          </span>
          {deterministic !== demand && (
            <span className="legend-item">
              <span className="swatch-dot" /> No variation
            </span>
          )}
        </span>
      </figcaption>
      <div className="chart-wrap">
        <svg
          ref={ref}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`Histogram of units per shift. Demand ${demand}, no-variation result ${deterministic}.`}
        >
          {Array.from({ length: yMax / yStep + 1 }, (_, i) => i * yStep).map((t) => (
            <g key={t}>
              <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className="grid" />
              <text x={M.left - 8} y={y(t)} className="axis-label" textAnchor="end" dominantBaseline="middle">
                {n(t)}
              </text>
            </g>
          ))}
          {xTicks.map((t) => (
            <text key={t} x={x(t + 0.5)} y={H - M.bottom + 18} className="axis-label" textAnchor="middle">
              {n(t)}
            </text>
          ))}
          <text x={M.left + plotW / 2} y={H - 6} className="axis-title" textAnchor="middle">
            Units per shift
          </text>
          <text x={14} y={M.top + plotH / 2} className="axis-title" transform={`rotate(-90 14 ${M.top + plotH / 2})`} textAnchor="middle">
            Shifts
          </text>
          {bins.map((b, i) => {
            const x0 = x(b.from) + 1;
            const w = Math.max(x(b.to + 1) - x(b.from) - 2, 1);
            return (
              <g
                key={b.from}
                onMouseMove={(e) => {
                  const box = ref.current!.getBoundingClientRect();
                  setHover({ x: e.clientX - box.left, y: e.clientY - box.top, i });
                }}
                onMouseLeave={() => setHover(null)}
              >
                <rect x={x(b.from)} y={M.top} width={x(b.to + 1) - x(b.from)} height={plotH} fill="transparent" />
                {b.count > 0 && <rect x={x0} y={y(b.count)} width={w} height={y(0) - y(b.count)} rx={2} className="hist-bar" />}
              </g>
            );
          })}
          <line x1={M.left} x2={W - M.right} y1={y(0)} y2={y(0)} className="baseline-axis" />
          {refLine(demand, `Demand ${demand}`, 'takt', 0)}
          {deterministic !== demand && refLine(deterministic, `No variation ${deterministic}`, 'ref-dot', 14)}
        </svg>
        {hover && (
          <div className="tooltip" style={{ left: hover.x + 12, top: hover.y - 10 }}>
            <strong>
              {bins[hover.i].from === bins[hover.i].to ? `${bins[hover.i].from} units` : `${bins[hover.i].from}–${bins[hover.i].to} units`}
            </strong>
            <div>
              {bins[hover.i].count} of {units.length} shifts ({pct(bins[hover.i].count / units.length)})
            </div>
          </div>
        )}
      </div>
    </figure>
  );
}

/** Average output and chance of meeting demand as buffer size grows. */
export function BufferChart({
  sweep,
  current,
  demand,
  onPick,
}: {
  sweep: { buffer: number; mean: number; pMeetDemand: number }[];
  current: number;
  demand: number;
  onPick: (b: number) => void;
}) {
  const H = 250;
  const M = { top: 30, right: 90, bottom: 42, left: 52 };
  if (sweep.length === 0) return null;
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const vals = sweep.map((s) => s.mean);
  const lo = Math.floor(Math.min(...vals, demand) - 4);
  const hi = Math.ceil(Math.max(...vals, demand) + 3);
  const step = niceStep(hi - lo, 5);
  const y0 = Math.floor(lo / step) * step;
  const y1 = Math.ceil(hi / step) * step;
  const x = (b: number) => M.left + (b / (sweep.length - 1 || 1)) * plotW;
  const y = (v: number) => M.top + plotH - ((v - y0) / (y1 - y0)) * plotH;
  const ticks: number[] = [];
  for (let t = y0; t <= y1 + 1e-9; t += step) ticks.push(t);

  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">Average output by buffer size</span>
        <span className="chart-legend">
          <span className="legend-item">
            <span className="swatch" style={{ background: 'var(--series-1)' }} /> Average units per shift
          </span>
          <span className="legend-item">
            <span className="swatch-dash" /> Demand
          </span>
        </span>
      </figcaption>
      <div className="chart-wrap">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`Average output by buffer size: ${sweep.map((s) => `${s.buffer} places ${n(s.mean, 1)}`).join(', ')}`}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className="grid" />
              <text x={M.left - 8} y={y(t)} className="axis-label" textAnchor="end" dominantBaseline="middle">
                {n(t)}
              </text>
            </g>
          ))}
          <text x={14} y={M.top + plotH / 2} className="axis-title" transform={`rotate(-90 14 ${M.top + plotH / 2})`} textAnchor="middle">
            Units per shift
          </text>
          <text x={M.left + plotW / 2} y={H - 6} className="axis-title" textAnchor="middle">
            Buffer places between stations
          </text>
          <line x1={M.left} x2={W - M.right} y1={y(demand)} y2={y(demand)} className="takt" />
          <text x={W - M.right + 6} y={y(demand)} className="takt-label" dominantBaseline="middle">
            Demand {demand}
          </text>
          <polyline points={sweep.map((s) => `${x(s.buffer)},${y(s.mean)}`).join(' ')} className="sweep-line" />
          {sweep.map((s) => (
            <g key={s.buffer} className="sweep-point" onClick={() => onPick(s.buffer)}>
              <rect x={x(s.buffer) - 18} y={M.top} width={36} height={plotH} fill="transparent" />
              <circle
                cx={x(s.buffer)}
                cy={y(s.mean)}
                r={s.buffer === current ? 6 : 4.5}
                className={s.buffer === current ? 'sweep-dot is-current' : 'sweep-dot'}
              />
              {(s.buffer === current || s.buffer === 0) && (
                <text x={x(s.buffer)} y={y(s.mean) + (s.mean > demand - 2 ? 20 : -12)} textAnchor="middle" className="mark-label">
                  {n(s.mean, 1)}
                </text>
              )}
              <text
                x={x(s.buffer)}
                y={H - M.bottom + 18}
                textAnchor="middle"
                className={s.buffer === current ? 'axis-label is-current' : 'axis-label'}
              >
                {s.buffer}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </figure>
  );
}

const STATE_FILL = { busy: 'var(--series-1)', down: 'var(--critical)', blocked: 'var(--series-2)', starved: 'var(--series-3)' };

/** Where each station's time goes: working, blocked by a full buffer downstream, or starved for parts. */
export function StationStates({ stations, shares }: { stations: SimStation[]; shares: StationTimeShares[] }) {
  const rowH = 30;
  const M = { top: 8, right: 20, bottom: 8, left: 130 };
  const H = M.top + M.bottom + stations.length * rowH;
  const plotW = W - M.left - M.right;
  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">Where each station's time goes</span>
        <span className="chart-legend">
          <span className="legend-item">
            <span className="swatch" style={{ background: STATE_FILL.busy }} /> Working
          </span>
          {shares.some((s) => s.down > 0) && (
            <span className="legend-item">
              <span className="swatch" style={{ background: STATE_FILL.down }} /> Down (breakdown)
            </span>
          )}
          <span className="legend-item">
            <span className="swatch" style={{ background: STATE_FILL.blocked }} /> Blocked (buffer full)
          </span>
          <span className="legend-item">
            <span className="swatch" style={{ background: STATE_FILL.starved }} /> Starved (no parts)
          </span>
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Share of time each station spends working, down, blocked and starved">
        {stations.map((s, i) => {
          const sh = shares[i];
          if (!sh) return null;
          const yTop = M.top + i * rowH + 4;
          const h = rowH - 8;
          const parts: { key: keyof typeof STATE_FILL; v: number }[] = [
            { key: 'busy', v: sh.busy },
            { key: 'down', v: sh.down },
            { key: 'blocked', v: sh.blocked },
            { key: 'starved', v: sh.starved },
          ];
          let acc = 0;
          return (
            <g key={s.id}>
              <text x={M.left - 10} y={yTop + h / 2} textAnchor="end" dominantBaseline="middle" className="axis-label station-tick">
                {i + 1}. {s.name}
              </text>
              {parts.map((p) => {
                const x0 = M.left + acc * plotW;
                const w = Math.max(p.v * plotW - 2, 0);
                acc += p.v;
                return (
                  <g key={p.key}>
                    {w > 0.5 && <rect x={x0} y={yTop} width={w} height={h} rx={2} style={{ fill: STATE_FILL[p.key] }} />}
                    {p.v >= 0.07 && (
                      <text x={x0 + w / 2} y={yTop + h / 2} textAnchor="middle" dominantBaseline="middle" className="yz-label">
                        {pct(p.v)}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** Ideal output stepping down through the three OEE losses to good units, against demand. */
export function LossWaterfall({
  ideal,
  afterAvailability,
  afterPerformance,
  good,
  demand,
}: {
  ideal: number;
  afterAvailability: number;
  afterPerformance: number;
  good: number;
  demand: number;
}) {
  const [hover, setHover] = useState<{ x: number; y: number; i: number } | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const H = 290;
  const M = { top: 34, right: 96, bottom: 56, left: 56 };
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const top = Math.max(ideal, demand);
  const step = niceStep(top, 5);
  const yMax = Math.ceil((top * 1.08) / step) * step;
  const y = (v: number) => M.top + plotH - (v / yMax) * plotH;
  const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step);
  const bars = [
    { label: 'Ideal output', sub: 'slowest station, no losses', from: 0, to: ideal, kind: 'total' as const },
    { label: 'Breakdowns', sub: 'availability', from: afterAvailability, to: ideal, kind: 'loss' as const },
    { label: 'Variation', sub: 'performance', from: afterPerformance, to: afterAvailability, kind: 'loss' as const },
    { label: 'Scrap', sub: 'quality', from: good, to: afterPerformance, kind: 'loss' as const },
    { label: 'Good units', sub: 'per shift', from: 0, to: good, kind: 'total' as const },
  ];
  const slot = plotW / bars.length;
  const bw = Math.min(84, slot * 0.56);
  const cx = (i: number) => M.left + slot * (i + 0.5);
  const lost = (b: (typeof bars)[number]) => Math.max(0, b.to - b.from);

  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">Where the ideal output goes</span>
        <span className="chart-legend">
          <span className="legend-item">
            <span className="swatch" style={{ background: 'var(--series-1)' }} /> Units per shift
          </span>
          <span className="legend-item">
            <span className="swatch" style={{ background: 'var(--critical)' }} /> Lost
          </span>
          <span className="legend-item">
            <span className="swatch-dash" /> Demand
          </span>
        </span>
      </figcaption>
      <div className="chart-wrap">
        <svg
          ref={ref}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`Ideal ${n(ideal)} units per shift; breakdowns lose ${n(ideal - afterAvailability, 1)}, variation ${n(afterAvailability - afterPerformance, 1)}, scrap ${n(afterPerformance - good, 1)}; ${n(good, 1)} good units against demand ${demand}.`}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className="grid" />
              <text x={M.left - 8} y={y(t)} className="axis-label" textAnchor="end" dominantBaseline="middle">
                {n(t)}
              </text>
            </g>
          ))}
          <text x={14} y={M.top + plotH / 2} className="axis-title" transform={`rotate(-90 14 ${M.top + plotH / 2})`} textAnchor="middle">
            Units per shift
          </text>
          {bars.map((b, i) => {
            const y0 = y(b.to);
            const h = Math.max(y(b.from) - y(b.to), b.kind === 'loss' ? 1.5 : 0);
            return (
              <g
                key={b.label}
                onMouseMove={(e) => {
                  const box = ref.current!.getBoundingClientRect();
                  setHover({ x: e.clientX - box.left, y: e.clientY - box.top, i });
                }}
                onMouseLeave={() => setHover(null)}
              >
                <rect x={cx(i) - slot / 2} y={M.top} width={slot} height={plotH} fill="transparent" />
                <rect
                  x={cx(i) - bw / 2}
                  y={y0}
                  width={bw}
                  height={h}
                  rx={b.kind === 'total' ? 4 : 2}
                  style={{ fill: b.kind === 'total' ? 'var(--series-1)' : 'var(--critical)' }}
                />
                {i < bars.length - 1 && (
                  <line
                    x1={cx(i) + bw / 2}
                    x2={cx(i + 1) - bw / 2}
                    y1={y(b.kind === 'total' ? b.to : b.from)}
                    y2={y(b.kind === 'total' ? b.to : b.from)}
                    className="wf-connector"
                  />
                )}
                <text x={cx(i)} y={y0 - 8} textAnchor="middle" className="mark-label">
                  {b.kind === 'total' ? n(b.to, 0) : `−${n(lost(b), lost(b) < 10 ? 1 : 0)}`}
                </text>
                <text x={cx(i)} y={H - M.bottom + 18} textAnchor="middle" className="axis-label station-tick">
                  {b.label}
                </text>
                <text x={cx(i)} y={H - M.bottom + 33} textAnchor="middle" className="axis-label">
                  {b.sub}
                </text>
              </g>
            );
          })}
          <line x1={M.left} x2={W - M.right} y1={y(demand)} y2={y(demand)} className="takt" pointerEvents="none" />
          <text x={W - M.right + 6} y={y(demand)} className="takt-label" dominantBaseline="middle">
            Demand {demand}
          </text>
          <line x1={M.left} x2={W - M.right} y1={y(0)} y2={y(0)} className="baseline-axis" />
        </svg>
        {hover && (
          <div className="tooltip" style={{ left: hover.x + 12, top: hover.y - 10 }}>
            <strong>{bars[hover.i].label}</strong>
            <div>
              {bars[hover.i].kind === 'total'
                ? `${n(bars[hover.i].to, 1)} units per shift`
                : `${n(lost(bars[hover.i]), 1)} units per shift lost (${pct(lost(bars[hover.i]) / Math.max(ideal, 1))} of ideal)`}
            </div>
          </div>
        )}
      </div>
    </figure>
  );
}
