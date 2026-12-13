import { useLayoutEffect, useRef, useState } from 'react';
import { n } from '../engine/explain';
import { useTweenMap } from './useTween';
import type { LineAnalysis } from '../engine/types';

export interface ChartSeries {
  label: string;
  analysis: LineAnalysis;
}

export interface ChartEditing {
  /** Which series can be dragged. */
  seriesIndex: number;
  /** Called with the new single-resource cycle time (whole seconds, ≥ 1). */
  onChange: (stationId: string, cycleTimeSec: number) => void;
}

interface Props {
  series: ChartSeries[]; // 1 = analysis view, 2 = baseline vs scenario
  title: string;
  editing?: ChartEditing;
  /** Original values drawn as dashed outlines behind changed bars (what-if mode). */
  ghost?: LineAnalysis;
}

const W = 760;
const H = 320;
const M = { top: 34, right: 112, bottom: 52, left: 52 };
const SERIES_VARS = ['var(--series-1)', 'var(--series-2)'];
const MIN_CYCLE = 1;
const SNAP_SEC = 1.2;

function niceMax(v: number): number {
  const step = v > 200 ? 50 : v > 100 ? 20 : 10;
  return Math.ceil(v / step) * step;
}

const barPath = (x: number, top: number, w: number, bottom: number) => {
  const r = Math.max(0, Math.min(4, w / 2, bottom - top));
  return `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${bottom}Z`;
};

/**
 * Station load chart: effective cycle time (s/unit) per station against a dashed takt reference.
 * A bar above the takt line cannot keep pace with demand. Constraint stations are marked in text (◆).
 * With `editing`, bars can be dragged (or focused and moved with arrow keys) to change cycle time.
 */
export function StationChart({ series, title, editing, ghost }: Props) {
  const [hover, setHover] = useState<{ x: number; y: number; id: string; si: number } | null>(null);
  const [drag, setDragState] = useState<{ id: string; yMax: number } | null>(null);
  // Pointer events can arrive faster than React re-renders; handlers read the ref, rendering uses state.
  const dragRef = useRef<{ id: string; yMax: number } | null>(null);
  const setDrag = (d: { id: string; yMax: number } | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const svgRef = useRef<SVGSVGElement>(null);
  // Viewport top of the chart when the drag started. Editing can change the height of content above
  // the chart (e.g. the what-if banner appears); scroll to compensate so the bar stays under the pointer.
  const dragTop = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!drag || dragTop.current === null || !svgRef.current) return;
    const top = svgRef.current.getBoundingClientRect().top;
    if (Math.abs(top - dragTop.current) > 0.5) window.scrollBy(0, top - dragTop.current);
  });

  // Station order from the last series (scenario), then any baseline-only stations.
  const order: { id: string; name: string }[] = [];
  for (const sr of [...series].reverse())
    for (const s of sr.analysis.stations) if (!order.some((o) => o.id === s.id)) order.push({ id: s.id, name: s.name });

  const takts = series.map((s) => s.analysis.taktSec);
  const maxVal = Math.max(
    ...series.flatMap((s) => s.analysis.stations.map((x) => x.effectiveCycleSec)),
    ...(ghost?.stations.map((x) => x.effectiveCycleSec) ?? []),
    ...takts.filter((t): t is number => t !== null),
  );
  // Freeze the scale while dragging so the axis doesn't move under the pointer.
  const yMax = drag?.yMax ?? niceMax(maxVal * 1.12);
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const y = (v: number) => M.top + plotH - (Math.min(v, yMax) / yMax) * plotH;
  const band = plotW / order.length;
  const groupW = Math.min(band * 0.7, series.length === 1 ? 64 : 96);
  const gap = 2;
  const barW = (groupW - gap * (series.length - 1)) / series.length;
  const ticks = Array.from({ length: 6 }, (_, i) => (yMax / 5) * i);

  const sameTakt = takts.length === 2 && takts[0] !== null && takts[1] !== null && Math.abs(takts[0] - takts[1]) < 1e-9;
  const taktLines = series
    .map((s) => ({ t: s.analysis.taktSec, label: series.length === 1 || sameTakt ? 'Takt' : `${s.label} takt` }))
    .filter((t, i) => t.t !== null && !(sameTakt && i === 1));

  const editable = (si: number) => editing?.seriesIndex === si;

  // Bar tops and takt lines ease to new positions when values change (scenario switch, undo, keyboard
  // edits). While dragging they follow the pointer exactly.
  const targets: Record<string, number> = {};
  series.forEach((sr, si) => sr.analysis.stations.forEach((s) => (targets[`${s.id}:${si}`] = y(s.effectiveCycleSec))));
  taktLines.forEach((tl, k) => (targets[`takt:${k}`] = y(tl.t!)));
  const shown = useTweenMap(targets, drag !== null);
  if (order.length === 0) return null;

  const valueAt = (clientY: number, resources: number, takt: number | null) => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    const pt = new DOMPoint(0, clientY).matrixTransform(ctm.inverse());
    const eff = ((M.top + plotH - pt.y) / plotH) * yMax;
    // Snap to the fastest whole-second cycle that still meets takt when dropped close to the takt line.
    if (takt !== null && Math.abs(eff - takt) < SNAP_SEC) return Math.max(MIN_CYCLE, Math.floor(takt * resources + 1e-9));
    return Math.max(MIN_CYCLE, Math.round(Math.min(eff, yMax) * resources));
  };

  const hovered = hover ? series[hover.si]?.analysis.stations.find((s) => s.id === hover.id) : undefined;
  const hoveredTakt = hover ? series[hover.si]?.analysis.taktSec : null;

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
          {ghost && (
            <span className="legend-item">
              <span className="swatch-ghost" /> Before what-if
            </span>
          )}
          <span className="legend-item">
            <span className="swatch-dash" /> Takt (demand pace)
          </span>
          <span className="legend-item">◆ Constraint</span>
        </span>
      </figcaption>
      <div className="chart-wrap">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className={drag ? 'is-dragging' : undefined}
          role="group"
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
            const ghostStation = ghost?.stations.find((g) => g.id === st.id);
            return (
              <g key={st.id}>
                {series.map((sr, si) => {
                  const s = sr.analysis.stations.find((x) => x.id === st.id);
                  if (!s) return null;
                  const x = gx + si * (barW + gap);
                  const top = shown[`${s.id}:${si}`] ?? y(s.effectiveCycleSec);
                  const bottom = y(0);
                  const canEdit = editable(si);
                  const showGhost = ghostStation && Math.abs(ghostStation.effectiveCycleSec - s.effectiveCycleSec) > 1e-9;
                  const fill = series.length === 1 && s.isBottleneck ? 'var(--critical)' : SERIES_VARS[si];
                  return (
                    <g key={si}>
                      {showGhost && (
                        <>
                          <path d={barPath(x, y(ghostStation.effectiveCycleSec), barW, bottom)} className="bar-ghost" />
                          <text x={x + barW + 4} y={y(ghostStation.effectiveCycleSec) + 4} className="ghost-label">
                            was {n(ghostStation.effectiveCycleSec, 1)}
                          </text>
                        </>
                      )}
                      <path
                        d={barPath(x, top, barW, bottom)}
                        style={{ fill }}
                        className={series.length > 1 && s.isBottleneck ? 'bar bar-constraint-outline' : 'bar'}
                      />
                      {canEdit && bottom - top > 14 && (
                        <g className="grip" pointerEvents="none">
                          <line x1={x + barW / 2 - 7} x2={x + barW / 2 + 7} y1={top + 6} y2={top + 6} />
                          <line x1={x + barW / 2 - 7} x2={x + barW / 2 + 7} y1={top + 10} y2={top + 10} />
                        </g>
                      )}
                      {s.isBottleneck && (
                        <text key={`mk-${s.id}`} x={x + barW / 2} y={top - 6} textAnchor="middle" className="mark-label pop">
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
                        className={canEdit ? 'hit hit-editable' : 'hit'}
                        {...(canEdit
                          ? {
                              tabIndex: 0,
                              role: 'slider',
                              'aria-label': `${s.name} cycle time — drag or use arrow keys`,
                              'aria-valuemin': MIN_CYCLE,
                              'aria-valuenow': s.cycleTimeSec,
                              'aria-valuetext': `${n(s.cycleTimeSec)} seconds per unit`,
                              'aria-orientation': 'vertical' as const,
                              onKeyDown: (e: React.KeyboardEvent) => {
                                const step = e.shiftKey ? 5 : 1;
                                const map: Record<string, number> = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step };
                                if (!(e.key in map)) return;
                                e.preventDefault();
                                const next = Math.max(MIN_CYCLE, Math.round(s.cycleTimeSec) + map[e.key]);
                                editing!.onChange(s.id, next);
                              },
                              onPointerDown: (e: React.PointerEvent) => {
                                (e.currentTarget as Element).setPointerCapture(e.pointerId);
                                dragTop.current = svgRef.current!.getBoundingClientRect().top;
                                setDrag({ id: s.id, yMax });
                                const v = valueAt(e.clientY, s.resources, sr.analysis.taktSec);
                                if (v !== null) editing!.onChange(s.id, v);
                              },
                              onPointerUp: (e: React.PointerEvent) => {
                                (e.currentTarget as Element).releasePointerCapture(e.pointerId);
                                dragTop.current = null;
                                setDrag(null);
                              },
                            }
                          : {})}
                        onPointerMove={(e) => {
                          const box = svgRef.current!.getBoundingClientRect();
                          setHover({ x: e.clientX - box.left, y: e.clientY - box.top, id: s.id, si });
                          if (dragRef.current?.id === s.id && canEdit) {
                            const v = valueAt(e.clientY, s.resources, sr.analysis.taktSec);
                            if (v !== null && v !== s.cycleTimeSec) editing!.onChange(s.id, v);
                          }
                        }}
                        onPointerLeave={() => !dragRef.current && setHover(null)}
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
              <line
                x1={M.left}
                x2={W - M.right}
                y1={shown[`takt:${k}`]}
                y2={shown[`takt:${k}`]}
                className={k === 0 ? 'takt' : 'takt takt-alt'}
              />
              <text x={W - M.right + 6} y={shown[`takt:${k}`] + (k === 0 ? 0 : 14)} className="takt-label" dominantBaseline="middle">
                {tl.label} {n(tl.t!, 1)} s
              </text>
            </g>
          ))}
        </svg>
        {hover && hovered && (
          <div className="tooltip" style={{ left: hover.x + 12, top: hover.y - 10 }}>
            <strong>
              {hovered.position}. {hovered.name}
            </strong>
            {series.length > 1 && <div className="muted">{series[hover.si].label}</div>}
            <div>Cycle time (1 resource): {n(hovered.cycleTimeSec)} s</div>
            {hovered.resources > 1 && (
              <div>
                Effective ({hovered.resources} resources): {n(hovered.effectiveCycleSec)} s
              </div>
            )}
            <div>Capacity: {n(hovered.capacityUnits, 0)} units/shift</div>
            {hoveredTakt !== null && hoveredTakt !== undefined && <div>Load vs takt: {n((hovered.loadVsTakt ?? 0) * 100, 0)}%</div>}
            {hovered.isBottleneck && <div className="tag tag-critical">◆ Constraint</div>}
            {editable(hover.si) && !drag && <div className="muted small">Drag to change cycle time</div>}
          </div>
        )}
      </div>
    </figure>
  );
}
