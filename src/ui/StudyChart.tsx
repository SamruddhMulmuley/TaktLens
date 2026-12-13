import { n } from '../engine/explain';
import type { TimeStudy, TimeStudyResult } from '../engine/timestudy';

const W = 760;
const H = 240;
const M = { top: 20, right: 118, bottom: 36, left: 52 };

function niceRange(lo: number, hi: number): [number, number] {
  const span = Math.max(hi - lo, 1);
  const step = span > 40 ? 10 : span > 15 ? 5 : span > 6 ? 2 : 1;
  return [Math.max(0, Math.floor((lo - span * 0.15) / step) * step), Math.ceil((hi + span * 0.15) / step) * step];
}

/**
 * Run chart of readings in the order taken: mean as a dashed reference, Tukey fences as dotted
 * limits. Excluded readings are hollow; flagged readings carry a ⚑ label, not just a color.
 */
export function StudyChart({ study, result }: { study: TimeStudy; result: TimeStudyResult }) {
  const obs = study.observations;
  if (obs.length === 0 || result.mean === null) return null;

  const values = obs.map((o) => o.value);
  const refs = [result.mean, ...(result.fences ? [result.fences.low, result.fences.high] : [])];
  const [y0, y1] = niceRange(Math.min(...values, ...refs), Math.max(...values, ...refs));
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const x = (i: number) => M.left + (obs.length === 1 ? plotW / 2 : (i / (obs.length - 1)) * plotW);
  const y = (v: number) => M.top + plotH - ((v - y0) / (y1 - y0)) * plotH;
  const ticks = Array.from({ length: 5 }, (_, i) => y0 + ((y1 - y0) / 4) * i);
  const xEvery = Math.ceil(obs.length / 12);

  const refLine = (v: number, label: string, cls: string, dy = 0) => (
    <g pointerEvents="none">
      <line x1={M.left} x2={W - M.right} y1={y(v)} y2={y(v)} className={cls} />
      <text x={W - M.right + 6} y={y(v) + dy} className="takt-label" dominantBaseline="middle">
        {label}
      </text>
    </g>
  );

  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">Readings in the order taken</span>
        <span className="chart-legend">
          <span className="legend-item">● Used</span>
          <span className="legend-item">○ Excluded</span>
          <span className="legend-item">⚑ Abnormal</span>
          <span className="legend-item">
            <span className="swatch-dash" /> Mean
          </span>
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Run chart of ${obs.length} readings; mean ${n(result.mean, 1)} seconds`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className="grid" />
            <text x={M.left - 8} y={y(t)} className="axis-label" textAnchor="end" dominantBaseline="middle">
              {n(t, 1)}
            </text>
          </g>
        ))}
        <text x={14} y={M.top + plotH / 2} className="axis-title" transform={`rotate(-90 14 ${M.top + plotH / 2})`} textAnchor="middle">
          Seconds
        </text>
        {obs.map(
          (_, i) =>
            (i % xEvery === 0 || i === obs.length - 1) && (
              <text key={i} x={x(i)} y={H - M.bottom + 16} textAnchor="middle" className="axis-label">
                {i + 1}
              </text>
            ),
        )}
        <text x={M.left + plotW / 2} y={H - 4} textAnchor="middle" className="axis-title">
          Reading #
        </text>

        {result.fences && (
          <>
            {refLine(result.fences.high, `Upper limit ${n(result.fences.high, 1)}`, 'fence')}
            {refLine(result.fences.low, `Lower limit ${n(result.fences.low, 1)}`, 'fence')}
          </>
        )}
        {refLine(result.mean, `Mean ${n(result.mean, 1)} s`, 'takt')}

        <polyline points={obs.map((o, i) => `${x(i)},${y(o.value)}`).join(' ')} className="run-line" />
        {obs.map((o, i) => {
          const flagged = result.outlierIndices.includes(i);
          return (
            <g key={i}>
              <circle
                cx={x(i)}
                cy={y(o.value)}
                r={4.5}
                className={`dot ${o.excluded ? 'dot-excluded' : ''} ${flagged ? 'dot-flagged' : ''}`}
              >
                <title>
                  Reading {i + 1}: {n(o.value)} s{o.excluded ? ' (excluded)' : ''}
                  {flagged ? ' — outside the normal range' : ''}
                  {o.note ? ` — ${o.note}` : ''}
                </title>
              </circle>
              {flagged && (
                <text x={x(i)} y={y(o.value) - 10} textAnchor="middle" className="mark-label">
                  ⚑ {n(o.value)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
