import { useRef, useState } from 'react';
import { WORK_TYPES, type StationLoad, type WorkElement } from '../engine/balance';
import { n } from '../engine/explain';
import { useTweenMap } from './useTween';
import { TYPE_FILL } from './workTypeColors';

const W = 760;
const H = 340;
const M = { top: 34, right: 112, bottom: 44, left: 52 };
const GAP = 2;
/** Pointer travel (px) before a press becomes a drag, so clicks and hovers stay clicks and hovers. */
const DRAG_THRESHOLD = 4;

function niceMax(v: number): number {
  const step = v > 200 ? 50 : v > 100 ? 20 : 10;
  return Math.ceil(v / step) * step;
}

interface Drag {
  el: WorkElement;
  fromIndex: number;
  /** Pointer position in SVG units, and offset of the grab point inside the block. */
  x: number;
  y: number;
  dx: number;
  dy: number;
  started: boolean;
  startClient: { x: number; y: number };
}

export interface YamazumiEditing {
  /** Why a move would break precedence, or null if it's allowed. */
  check: (elementId: string, toStationId: string) => string | null;
  onMove: (elementId: string, toStationId: string) => void;
  onBlocked: (message: string) => void;
}

/**
 * Yamazumi (stacked work) chart: each station's elements stacked bottom-up in precedence order,
 * colored by value-added / necessary / waste, against the takt (or cycle-time limit) line.
 * Every segment carries its element code as text, so type is never color-only.
 * With `editing`, blocks can be dragged to another station; precedence is checked before the drop.
 */
export function YamazumiChart({
  loads,
  limitSec,
  limitLabel,
  title,
  scaleMaxSec,
  editing,
}: {
  loads: StationLoad[];
  limitSec: number;
  limitLabel: string;
  title: string;
  /** Largest value to fit, so side-by-side charts can share one y-scale. */
  scaleMaxSec?: number;
  editing?: YamazumiEditing;
}) {
  const [hover, setHover] = useState<{ x: number; y: number; e: WorkElement; station: string } | null>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  // Pointer events can arrive faster than React re-renders; handlers read the ref, rendering uses state.
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const svgRef = useRef<SVGSVGElement>(null);

  const yMax = niceMax(Math.max(...loads.map((l) => l.workSec), limitSec, scaleMaxSec ?? 0, 1) * 1.12);
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const scale = (v: number) => (v / yMax) * plotH;
  const y = (v: number) => M.top + plotH - scale(v);
  const band = plotW / Math.max(loads.length, 1);
  const barW = Math.min(band * 0.62, 84);
  const ticks = Array.from({ length: 6 }, (_, i) => (yMax / 5) * i);
  const maxLoad = Math.max(...loads.map((l) => l.workSec), 0);
  const barX = (i: number) => M.left + band * i + (band - barW) / 2;

  // Target geometry for every block; blocks slide to their new positions when work moves.
  const targets: Record<string, number> = {};
  loads.forEach((l, i) => {
    let acc = 0;
    for (const e of l.elements) {
      targets[`${e.id}:x`] = barX(i);
      targets[`${e.id}:b`] = y(acc);
      acc += e.timeSec;
      targets[`${e.id}:t`] = y(acc);
    }
    targets[`tot:${l.stationId}`] = y(l.workSec);
  });
  const shown = useTweenMap(targets);
  if (loads.length === 0) return null;

  const toSvg = (clientX: number, clientY: number) => {
    const ctm = svgRef.current?.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  };
  /** Where a drag would drop, and why that's not allowed (if it isn't). */
  const target = (d: Drag | null) => {
    if (!d?.started) return null;
    const index = Math.max(0, Math.min(loads.length - 1, Math.floor((d.x - M.left) / band)));
    if (index === d.fromIndex) return { index, load: loads[index], moving: false, problem: null };
    const load = loads[index];
    return { index, load, moving: true, problem: editing ? editing.check(d.el.id, load.stationId) : null };
  };
  const over = target(drag);
  const overIndex = over?.index ?? null;
  const overLoad = over?.load ?? null;
  const moving = !!over?.moving;
  const problem = over?.problem ?? null;

  const endDrag = (commit: boolean) => {
    const d = dragRef.current;
    const t = target(d);
    if (commit && d && t?.moving && editing) {
      if (t.problem) editing.onBlocked(t.problem);
      else editing.onMove(d.el.id, t.load.stationId);
    }
    setDrag(null);
  };

  const ghostH = drag ? Math.max(scale(drag.el.timeSec) - GAP, 1) : 0;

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
          className={drag?.started ? 'is-dragging' : undefined}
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

          {moving && overIndex !== null && (
            <rect
              x={M.left + band * overIndex + 4}
              y={M.top - 24}
              width={band - 8}
              height={plotH + 24}
              rx={6}
              className={problem ? 'yz-drop yz-drop-bad' : 'yz-drop'}
            />
          )}

          {loads.map((l, i) => (
            <g key={l.stationId}>
              {l.elements.map((e) => {
                const x = shown[`${e.id}:x`];
                const top = shown[`${e.id}:t`];
                const h = Math.max(shown[`${e.id}:b`] - top - GAP, 1);
                const isDragged = drag?.started && drag.el.id === e.id;
                return (
                  <g
                    key={e.id}
                    className={editing ? 'yz-block yz-editable' : 'yz-block'}
                    data-element={e.id}
                    opacity={isDragged ? 0.3 : 1}
                    onPointerDown={
                      editing
                        ? (ev) => {
                            (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
                            const p = toSvg(ev.clientX, ev.clientY);
                            setHover(null);
                            setDrag({
                              el: e,
                              fromIndex: i,
                              x: p.x,
                              y: p.y,
                              dx: p.x - x,
                              dy: p.y - top,
                              started: false,
                              startClient: { x: ev.clientX, y: ev.clientY },
                            });
                          }
                        : undefined
                    }
                    onPointerMove={(ev) => {
                      const d = dragRef.current;
                      if (d && d.el.id === e.id) {
                        const p = toSvg(ev.clientX, ev.clientY);
                        const started =
                          d.started || Math.hypot(ev.clientX - d.startClient.x, ev.clientY - d.startClient.y) > DRAG_THRESHOLD;
                        setDrag({ ...d, x: p.x, y: p.y, started });
                        return;
                      }
                      if (d) return;
                      const box = svgRef.current!.getBoundingClientRect();
                      setHover({ x: ev.clientX - box.left, y: ev.clientY - box.top, e, station: l.name });
                    }}
                    onPointerUp={() => endDrag(true)}
                    onPointerCancel={() => endDrag(false)}
                    onPointerLeave={() => setHover(null)}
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
              <text x={barX(i) + barW / 2} y={shown[`tot:${l.stationId}`] - 7} textAnchor="middle" className="mark-label">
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
          ))}

          <line x1={M.left} x2={W - M.right} y1={y(0)} y2={y(0)} className="baseline-axis" />
          <g pointerEvents="none">
            <line x1={M.left} x2={W - M.right} y1={y(limitSec)} y2={y(limitSec)} className="takt" />
            <text x={W - M.right + 6} y={y(limitSec)} className="takt-label" dominantBaseline="middle">
              {limitLabel} {n(limitSec, 1)} s
            </text>
          </g>

          {drag?.started && (
            <g pointerEvents="none" className="yz-ghost">
              <rect
                x={drag.x - drag.dx}
                y={drag.y - drag.dy}
                width={barW}
                height={ghostH}
                rx={3}
                style={{ fill: TYPE_FILL[drag.el.type] }}
              />
              <text
                x={drag.x - drag.dx + barW / 2}
                y={drag.y - drag.dy + ghostH / 2}
                textAnchor="middle"
                dominantBaseline="middle"
                className="yz-label"
              >
                {drag.el.id} · {n(drag.el.timeSec, 1)}
              </text>
            </g>
          )}
          {moving && drag && overLoad && overIndex !== null && (
            <text
              x={M.left + band * overIndex + band / 2}
              y={M.top - 30}
              textAnchor="middle"
              className={problem ? 'yz-drop-label bad' : 'yz-drop-label'}
            >
              {problem ? '✕ breaks precedence' : `→ ${n(overLoad.workSec + drag.el.timeSec, 1)} s`}
            </text>
          )}
        </svg>
        {problem && (
          <div className="yz-drop-hint" role="status">
            {problem}
          </div>
        )}
        {hover && !drag && (
          <div className="tooltip" style={{ left: hover.x + 12, top: hover.y - 10 }}>
            <strong>
              {hover.e.id} · {hover.e.name}
            </strong>
            <div className="muted">{hover.station}</div>
            <div>Time: {n(hover.e.timeSec, 1)} s</div>
            <div>{WORK_TYPES.find((t) => t.id === hover.e.type)!.label}</div>
            <div>After: {hover.e.predecessors.length ? hover.e.predecessors.join(', ') : 'nothing (can start anytime)'}</div>
            {editing && <div className="muted small">Drag to move it to another station</div>}
          </div>
        )}
      </div>
    </figure>
  );
}
