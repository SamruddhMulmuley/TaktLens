import { useState } from 'react';
import { n } from '../engine/explain';
import type { LineAnalysis, StationResult } from '../engine/types';

export interface ChartSeries {
  label: string;
  analysis: LineAnalysis;
}

interface Props {
  series: ChartSeries[]; // 1 = analysis view, 2 = baseline vs scenario
  title: string;
}

const W = 760;
const H = 320;
const M = { top: 34, right: 112, bottom: 52, left: 52 };
const SERIES_VARS = ['var(--series-1)', 'var(--series-2)'];

function niceMax(v: number): number {
  const step = v > 200 ? 50 : v > 100 ? 20 : 10;
  return Math.ceil(v / step) * step;
}

/**
 * Station load chart: effective cycle time (s/unit) per station against a dashed takt reference.
 * A bar above the takt line cannot keep pace with demand. Constraint stations are marked in text.
 */
export function StationChart({ series, title }: Props) {
  const [hover, setHover] = useState<{ x: number; y: number; s: StationResult; label: string; takt: number | null } | null>(null);

  // Station order from the last series (scenario), then any baseline-only stations.
  const order: { id: string; name: string }[] = [];
  for (const sr of [...series].reverse())
    for (const s of sr.analysis.stations) if (!order.some((o) => o.id === s.id)) order.push({ id: s.id, name: s.name });
  if (order.length === 0) return null;

  const takts = series.map((s) => s.analysis.taktSec);
  const maxVal = Math.max(
    ...series.flatMap((s) => s.analysis.stations.map((x) => x.effectiveCycleSec)),
    ...takts.filter((t): t is number => t !== null),
  );
  const yMax = niceMax(maxVal * 1.12);
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const y = (v: number) => M.top + plotH - (v / yMax) * plotH;
  const band = plotW / order.length;
  const groupW = Math.min(band * 0.7, series.length === 1 ? 64 : 96);
  const gap = 2;
  const barW = (groupW - gap * (series.length - 1)) / series.length;
  const ticks = Array.from({ length: 6 }, (_, i) => (yMax / 5) * i);

  const sameTakt = takts.length === 2 && takts[0] !== null && takts[1] !== null && Math.abs(takts[0] - takts[1]) < 1e-9;
  const taktLines = series
    .map((s, i) => ({ t: s.analysis.taktSec, label: series.length === 1 || sameTakt ? 'Takt' : `${s.label} takt`, i }))
    .filter((t, i) => t.t !== null && !(sameTakt && i === 1));

  const barPath = (x: number, top: number, w: number, bottom: number) => {
    const r = Math.min(4, w / 2, bottom - top);
    return `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${bottom}Z`;
  };

  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">{title}</span>
        <span className="chart-legend">
          {series.length > 1 &&
            series.map((s, i) => (
              <span key={s.label} className="legend-item">
                <span className="swatch" style={{ background: SERIES_VARS[i] }} /> {s.label}
              </span>
            ))}
          <span className="legend-item">
            <span className="swatch-dash" /> Takt (demand pace)
          </span>
          <span className="legend-item">◆ Constraint</span>
        </span>
      </figcaption>
      <div className="chart-wrap">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${title}. Bars show effective cycle time per station; dashed line shows takt.`}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className="grid" />
              <text x={M.left - 8} y={y(t)} className="axis-label" textAnchor="end" dominantBaseline="middle">
                {n(t, 0)}
              </text>
            </g>
          ))}
          <text x={14} y={M.top + plotH / 2} className="axis-title" transform={`rotate(-90 14 ${M.top + plotH / 2})`} textAnchor="middle">
            Effective cycle time (s/unit)
          </text>

          {order.map((st, gi) => {
            const gx = M.left + band * gi + (band - groupW) / 2;
            return (
              <g key={st.id}>
                {series.map((sr, si) => {
                  const s = sr.analysis.stations.find((x) => x.id === st.id);
                  if (!s) return null;
                  const x = gx + si * (barW + gap);
                  const top = y(s.effectiveCycleSec);
                  const bottom = y(0);
                  return (
                    <g key={sr.label}>
                      <path
                        d={barPath(x, top, barW, bottom)}
                        fill={series.length === 1 && s.isBottleneck ? 'var(--critical)' : SERIES_VARS[si]}
                        className={series.length > 1 && s.isBottleneck ? 'bar bar-constraint-outline' : 'bar'}
                      />
                      {s.isBottleneck && (
                        <text x={x + barW / 2} y={top - 6} textAnchor="middle" className="mark-label">
                          {series.length === 1 ? `◆ ${n(s.effectiveCycleSec, 1)} s` : '◆'}
                        </text>
                      )}
                      {s.resources > 1 && (
                        <text x={x + barW / 2} y={bottom - 8} textAnchor="middle" className="bar-inner-label">
                          ×{s.resources}
                        </text>
                      )}
                      <rect
                        x={x - gap}
                        y={M.top}
                        width={barW + gap * 2}
                        height={plotH}
                        fill="transparent"
                        onMouseMove={(e) => {
                          const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                          setHover({ x: e.clientX - box.left, y: e.clientY - box.top, s, label: sr.label, takt: sr.analysis.taktSec });
                        }}
                        onMouseLeave={() => setHover(null)}
                      />
                    </g>
                  );
                })}
                <text x={M.left + band * gi + band / 2} y={H - M.bottom + 18} textAnchor="middle" className="axis-label station-tick">
                  {gi + 1}. {st.name}
                </text>
              </g>
            );
          })}

          <line x1={M.left} x2={W - M.right} y1={y(0)} y2={y(0)} className="baseline-axis" />

          {taktLines.map((tl, k) => (
            <g key={tl.label} pointerEvents="none">
              <line x1={M.left} x2={W - M.right} y1={y(tl.t!)} y2={y(tl.t!)} className={k === 0 ? 'takt' : 'takt takt-alt'} />
              <text x={W - M.right + 6} y={y(tl.t!) + (k === 0 ? 0 : 14)} className="takt-label" dominantBaseline="middle">
                {tl.label} {n(tl.t!, 1)} s
              </text>
            </g>
          ))}
        </svg>
        {hover && (
          <div className="tooltip" style={{ left: hover.x + 12, top: hover.y - 10 }}>
            <strong>
              {hover.s.position}. {hover.s.name}
            </strong>
            {series.length > 1 && <div className="muted">{hover.label}</div>}
            <div>Cycle time (1 resource): {n(hover.s.cycleTimeSec)} s</div>
            {hover.s.resources > 1 && (
              <div>
                Effective ({hover.s.resources} resources): {n(hover.s.effectiveCycleSec)} s
              </div>
            )}
            <div>Capacity: {n(hover.s.capacityUnits, 0)} units/shift</div>
            {hover.takt !== null && <div>Load vs takt: {n((hover.s.loadVsTakt ?? 0) * 100, 0)}%</div>}
            {hover.s.isBottleneck && <div className="tag tag-critical">◆ Constraint</div>}
          </div>
        )}
      </div>
    </figure>
  );
}
