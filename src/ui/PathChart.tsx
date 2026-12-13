import { useState } from 'react';
import { n } from '../engine/explain';
import type { PathStep } from '../engine/targets';

const W = 760;
const H = 300;
const M = { top: 36, right: 110, bottom: 64, left: 52 };

function niceMax(v: number): number {
  const step = v > 1000 ? 200 : v > 400 ? 100 : 50;
  return Math.ceil(v / step) * step;
}

const shorten = (s: string, max = 22) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/**
 * Improvement waterfall: the first bar is the baseline's capacity; each later bar floats from the
 * previous step's capacity to its own, labeled with the change and the constraint at that step.
 */
export function PathChart({ steps, demand }: { steps: PathStep[]; demand: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const valid = steps.filter((s) => s.capacityUnits !== null);
  if (valid.length === 0) return null;

  const caps = valid.map((s) => s.capacityUnits!);
  const yMax = niceMax(Math.max(...caps, demand) * 1.12);
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const y = (v: number) => M.top + plotH - (v / yMax) * plotH;
  const band = plotW / valid.length;
  const barW = Math.min(band * 0.55, 80);
  const ticks = Array.from({ length: 6 }, (_, i) => (yMax / 5) * i);

  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">Line capacity by step</span>
        <span className="chart-legend">
          <span className="legend-item">
            <span className="swatch" style={{ background: 'var(--series-1)' }} /> Baseline
          </span>
          <span className="legend-item">▲ Gain</span>
          <span className="legend-item">▼ Loss</span>
          <span className="legend-item">
            <span className="swatch-dash" /> Demand
          </span>
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Improvement path: ${caps.join(' to ')} units per shift`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className="grid" />
            <text x={M.left - 8} y={y(t)} className="axis-label" textAnchor="end" dominantBaseline="middle">
              {n(t, 0)}
            </text>
          </g>
        ))}
        <text x={14} y={M.top + plotH / 2} className="axis-title" transform={`rotate(-90 14 ${M.top + plotH / 2})`} textAnchor="middle">
          Line capacity (units/shift)
        </text>

        {valid.map((s, i) => {
          const cx = M.left + band * i + band / 2;
          const x = cx - barW / 2;
          const prev = i === 0 ? 0 : valid[i - 1].capacityUnits!;
          const cur = s.capacityUnits!;
          const top = y(Math.max(prev, cur));
          const bottom = y(Math.min(prev, cur));
          const isUp = cur >= prev;
          const cls = i === 0 ? 'wf-base' : isUp ? 'wf-up' : 'wf-down';
          const delta = s.deltaUnits ?? 0;
          return (
            <g key={`${s.label}-${i}`} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {i > 0 && (
                <line x1={M.left + band * (i - 1) + band / 2 + barW / 2} x2={x} y1={y(prev)} y2={y(prev)} className="wf-connector" />
              )}
              <rect
                x={x}
                y={top}
                width={barW}
                height={Math.max(bottom - top, 1.5)}
                rx={3}
                className={`${cls} ${hover === i ? 'is-hover' : ''}`}
              />
              <text x={cx} y={top - 8} textAnchor="middle" className="mark-label">
                {i === 0 ? n(cur, 0) : `${n(cur, 0)} (${delta >= 0 ? '▲ +' : '▼ −'}${n(Math.abs(delta), 0)})`}
              </text>
              <text x={cx} y={H - M.bottom + 18} textAnchor="middle" className="axis-label station-tick">
                <title>{s.label}</title>
                {shorten(s.label)}
              </text>
              <text x={cx} y={H - M.bottom + 34} textAnchor="middle" className="axis-label">
                ◆ {shorten(s.constraintNames.join(' + '), 26)}
              </text>
              {i > 0 && s.constraintChange === 'moved' && (
                <text x={cx} y={H - M.bottom + 49} textAnchor="middle" className="wf-moved">
                  constraint moved
                </text>
              )}
              {i > 0 && s.constraintChange === 'shared' && (
                <text x={cx} y={H - M.bottom + 49} textAnchor="middle" className="wf-moved">
                  constraint shared
                </text>
              )}
            </g>
          );
        })}

        {demand > 0 && (
          <g pointerEvents="none">
            <line x1={M.left} x2={W - M.right} y1={y(demand)} y2={y(demand)} className="takt" />
            <text x={W - M.right + 6} y={y(demand)} className="takt-label" dominantBaseline="middle">
              Demand {n(demand, 0)}
            </text>
          </g>
        )}
        <line x1={M.left} x2={W - M.right} y1={y(0)} y2={y(0)} className="baseline-axis" />
      </svg>
    </figure>
  );
}
