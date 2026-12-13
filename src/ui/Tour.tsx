import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface TourStep {
  /** CSS selector of the element the card points at. */
  anchor: string;
  title: string;
  body: string;
}

/**
 * Short first-visit tour: a card that points at one element at a time, with a highlight ring.
 * It doesn't block the page, so people can try the thing it describes straight away.
 */
export function Tour({ steps, onDone }: { steps: TourStep[]; onDone: (completed: boolean) => void }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [cardH, setCardH] = useState(170);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const step = steps[i];
  const last = i === steps.length - 1;

  const measure = useCallback(() => {
    const el = document.querySelector(step.anchor);
    setRect(el ? el.getBoundingClientRect() : null);
    if (cardRef.current) setCardH(cardRef.current.offsetHeight);
  }, [step.anchor]);

  useLayoutEffect(() => {
    const el = document.querySelector(step.anchor);
    if (el) {
      // Centre the target (clamped at the top of the page, for header items).
      const r = el.getBoundingClientRect();
      const target = Math.max(0, window.scrollY + r.top + r.height / 2 - window.innerHeight / 2);
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (r.top < 0 || r.bottom > window.innerHeight) window.scrollTo({ top: target, behavior: reduce ? 'auto' : 'smooth' });
    }
    measure();
    // Re-measure while smooth scrolling settles and on any layout change.
    const t = window.setInterval(measure, 100);
    const stop = window.setTimeout(() => window.clearInterval(t), 1200);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, { passive: true });
    return () => {
      window.clearInterval(t);
      window.clearTimeout(stop);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure);
    };
  }, [step.anchor, measure]);

  useEffect(() => {
    nextRef.current?.focus({ preventScroll: true });
  }, [i]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onDone]);

  const cardW = 320;
  const gap = 14;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  // Prefer below the target, then above; if neither fits (a tall chart), sit inside its bottom edge.
  const placement: 'below' | 'above' | 'inside' = !rect
    ? 'inside'
    : rect.bottom + gap + cardH + 12 <= vh
      ? 'below'
      : rect.top - gap - cardH - 12 >= 0
        ? 'above'
        : 'inside';
  const left = rect ? Math.min(Math.max(12, rect.left + rect.width / 2 - cardW / 2), vw - cardW - 12) : vw / 2 - cardW / 2;
  const rawTop = !rect
    ? vh / 2 - cardH / 2
    : placement === 'below'
      ? rect.bottom + gap
      : placement === 'above'
        ? rect.top - gap - cardH
        : Math.min(rect.bottom, vh) - cardH - 16;
  const top = Math.min(Math.max(12, rawTop), vh - cardH - 12);
  const arrowLeft = rect ? Math.min(Math.max(16, rect.left + rect.width / 2 - left), cardW - 16) : cardW / 2;

  return (
    <>
      {rect && (
        <div
          className="tour-ring"
          aria-hidden
          style={{ left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12 }}
        />
      )}
      <div
        ref={cardRef}
        className={`tour-card is-${placement}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        style={{ left, top, width: cardW }}
      >
        {placement !== 'inside' && <span className="tour-arrow" style={{ left: arrowLeft }} aria-hidden />}
        <div className="tour-step small muted">
          {i + 1} of {steps.length}
        </div>
        <h4 id="tour-title">{step.title}</h4>
        <p id="tour-body">{step.body}</p>
        <div className="btn-row tour-actions">
          <button className="btn btn-link" onClick={() => onDone(false)}>
            Skip tour
          </button>
          <span className="spacer" />
          {i > 0 && (
            <button className="btn" onClick={() => setI(i - 1)}>
              Back
            </button>
          )}
          <button ref={nextRef} className="btn btn-primary" onClick={() => (last ? onDone(true) : setI(i + 1))}>
            {last ? 'Got it' : 'Next'}
          </button>
        </div>
      </div>
    </>
  );
}
