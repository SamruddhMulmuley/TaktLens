import { useEffect, useRef, useState } from 'react';
import { n } from '../engine/explain';

/**
 * Continuous-method stopwatch: start once, press Lap at the same point of every cycle. Each lap
 * becomes one reading (time since the previous lap, to 0.1 s). Space laps, Esc stops, while running.
 */
export function Stopwatch({ onLap }: { onLap: (seconds: number) => void }) {
  const [running, setRunning] = useState(false);
  const [laps, setLaps] = useState<number[]>([]);
  const lastRef = useRef(0);
  const [now, setNow] = useState(0);
  const onLapRef = useRef(onLap);
  onLapRef.current = onLap;

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    const tick = () => {
      setNow(performance.now());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running]);

  const start = () => {
    lastRef.current = performance.now();
    setNow(lastRef.current);
    setLaps([]);
    setRunning(true);
  };
  const lap = () => {
    const t = performance.now();
    const sec = Math.round((t - lastRef.current) / 100) / 10;
    lastRef.current = t;
    if (sec <= 0) return;
    setLaps((l) => [sec, ...l].slice(0, 6));
    onLapRef.current(sec);
  };
  const stop = () => setRunning(false);

  const lapRef = useRef(lap);
  lapRef.current = lap;
  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target;
      if (el instanceof Element && el.closest('input, textarea, select, [contenteditable=true]')) return;
      if (document.querySelector('[role=dialog], [role=alertdialog]')) return;
      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        lapRef.current();
      } else if (e.key === 'Escape') {
        setRunning(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running]);

  const current = running ? Math.max(0, (now - lastRef.current) / 1000) : 0;

  return (
    <div className={`stopwatch ${running ? 'is-running' : ''}`}>
      <div className="stopwatch-face" aria-live="off">
        <span className="stopwatch-time mono" data-testid="stopwatch-time">
          {running ? current.toFixed(1) : '0.0'}
        </span>
        <span className="small muted">s this cycle</span>
      </div>
      <div className="btn-row">
        {!running ? (
          <button className="btn btn-primary" onClick={start}>
            ▶ Start stopwatch
          </button>
        ) : (
          <>
            <button className="btn btn-primary stopwatch-lap" onClick={lap} aria-keyshortcuts="Space">
              Lap <kbd>Space</kbd>
            </button>
            <button className="btn" onClick={stop} aria-keyshortcuts="Escape">
              Stop <kbd>Esc</kbd>
            </button>
          </>
        )}
      </div>
      <p className="small muted stopwatch-help">
        {running
          ? 'Press Lap each time the unit passes the same point. Each lap is added as a reading.'
          : laps.length > 0
            ? `Recorded ${laps.length === 6 ? 'the last 6' : laps.length} ${laps.length === 1 ? 'lap' : 'laps'}: ${laps.map((l) => `${n(l, 1)} s`).join(', ')}.`
            : 'Or time the station live: start, then lap once per unit.'}
      </p>
    </div>
  );
}
