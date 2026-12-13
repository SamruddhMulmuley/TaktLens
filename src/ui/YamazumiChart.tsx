import { useRef, useState } from 'react';
import { WORK_TYPES, type StationLoad, type WorkElement } from '../engine/balance';
import { n } from '../engine/explain';
import { TYPE_FILL } from './workTypeColors';

const W = 760;
const H = 340;
const M = { top: 34, right: 112, bottom: 44, left: 52 };
const GAP = 2;

function niceMax(v: number): number {
  const step = v > 200 ? 50 : v > 100 ? 20 : 10;
  return Math.ceil(v / step) * step;
}

/**
 * Yamazumi (stacked work) chart: each station's elements stacked bottom-up in precedence order,
 * colored by value-added / necessary / waste, against the takt (or cycle-time limit) line.
 * Every segment carries its element code as text, so type is never color-only.
 */
export function YamazumiChart({
  loads,
  limitSec,
  limitLabel,
  title,
  scaleMaxSec,
}: {
  loads: StationLoad[];
  limitSec: number;
  limitLabel: string;
  title: string;
  /** Largest value to fit, so side-by-side charts can share one y-scale. */
  scaleMaxSec?: number;
}) {
  const [hover, setHover] = useState<{ x: number; y: number; e: WorkElement; station: string } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  if (loads.length === 0) return null;

  const yMax = niceMax(Math.max(...loads.map((l) => l.workSec), limitSec, scaleMaxSec ?? 0) * 1.12);
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const scale = (v: number) => (v / yMax) * plotH;
  const y = (v: number) => M.top + plotH - scale(v);
  const band = plotW / loads.length;
  const barW = Math.min(band * 0.62, 84);
  const ticks = Array.from({ length: 6 }, (_, i) => (yMax / 5) * i);
  const maxLoad = Math.max(...loads.map((l) => l.workSec));

  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">{title}</span>
        <span className="chart-legend">
          {WORK_TYPES.map((t) => (
            <span key={t.id} className="legend-item" title={t.long}>
              <span className="swatch" style={{ background: TYPE_FILL[t.id] }} /> {t.label}
            </span>
          ))}
          <span className="legend-item">
            <span className="swatch-dash" /> {limitLabel}
          </span>
        </span>
      </figcaption>
      <div className="chart-wrap">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${title}: ${loads.map((l) => `${l.name} ${n(l.workSec, 1)} s`).join(', ')}`}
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
            Work content (s/unit)
          </text>

          {loads.map((l, i) => {
            const x = M.left + band * i + (band - barW) / 2;
            let acc = 0;
            return (
              <g key={l.stationId}>
                {l.elements.map((e) => {
                  const bottom = y(acc);
                  acc += e.timeSec;
                  const top = y(acc);
                  const h = Math.max(bottom - top - GAP, 1);
                  return (
                    <g
                      key={e.id}
                      onMouseMove={(ev) => {
                        const box = svgRef.current!.getBoundingClientRect();
                        setHover({ x: ev.clientX - box.left, y: ev.clientY - box.top, e, station: l.name });
                      }}
                      onMouseLeave={() => setHover(null)}
                    >
                      <rect x={x} y={top} width={barW} height={h} rx={2} style={{ fill: TYPE_FILL[e.type] }} className="yz-seg" />
                      {h >= 13 && (
                        <text x={x + barW / 2} y={top + h / 2} textAnchor="middle" dominantBaseline="middle" className="yz-label">
                          {e.id} · {n(e.timeSec, 1)}
                        </text>
                      )}
                    </g>
                  );
                })}
                <text x={x + barW / 2} y={y(l.workSec) - 7} textAnchor="middle" className="mark-label">
                  {l.workSec === maxLoad && l.workSec > 0 ? '◆ ' : ''}
                  {n(l.workSec, 1)} s
                </text>
                <text x={M.left + band * i + band / 2} y={H - M.bottom + 18} textAnchor="middle" className="axis-label station-tick">
                  {i + 1}. {l.name}
                </text>
                {l.elements.length === 0 && (
                  <text x={M.left + band * i + band / 2} y={y(0) - 10} textAnchor="middle" className="axis-label">
                    no work
                  </text>
                )}
              </g>
            );
          })}

          <line x1={M.left} x2={W - M.right} y1={y(0)} y2={y(0)} className="baseline-axis" />
          <g pointerEvents="none">
            <line x1={M.left} x2={W - M.right} y1={y(limitSec)} y2={y(limitSec)} className="takt" />
            <text x={W - M.right + 6} y={y(limitSec)} className="takt-label" dominantBaseline="middle">
              {limitLabel} {n(limitSec, 1)} s
            </text>
          </g>
        </svg>
        {hover && (
          <div className="tooltip" style={{ left: hover.x + 12, top: hover.y - 10 }}>
            <strong>
              {hover.e.id} · {hover.e.name}
            </strong>
            <div className="muted">{hover.station}</div>
            <div>Time: {n(hover.e.timeSec, 1)} s</div>
            <div>{WORK_TYPES.find((t) => t.id === hover.e.type)!.label}</div>
            <div>After: {hover.e.predecessors.length ? hover.e.predecessors.join(', ') : 'nothing (can start anytime)'}</div>
          </div>
        )}
      </div>
    </figure>
  );
}
