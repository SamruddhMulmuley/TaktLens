import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { analyzeLine, cloneLine, diffLines } from './engine/capacity';
import { decodeScenario, tokenFromHash } from './engine/share';
import type { LineConfig, Scenario } from './engine/types';
import { n } from './engine/explain';
import { newId, useAppState } from './store';
import { AnalysisView } from './ui/Analysis';
import { CsvImport } from './ui/CsvImport';
import { LineEditor } from './ui/LineEditor';
import { useFeedback } from './ui/feedback';
import { UndoContext } from './ui/undo';
import { AnimatedNumber } from './ui/motion';
import { ShortcutsDialog } from './ui/Shortcuts';
import { KeyboardIcon, PrintIcon, RedoIcon, UndoIcon } from './ui/icons';
import { Tour, type TourStep } from './ui/Tour';

// Tabs that aren't on the first screen load as separate files, fetched in the background right after
// the first paint, so the first screen appears sooner and switching tabs stays instant.
const loaders = {
  scenarios: () => import('./ui/Scenarios').then((m) => ({ default: m.ScenariosView })),
  study: () => import('./ui/TimeStudyView').then((m) => ({ default: m.TimeStudyView })),
  balance: () => import('./ui/BalancingView').then((m) => ({ default: m.BalancingView })),
  simulation: () => import('./ui/SimulationView').then((m) => ({ default: m.SimulationView })),
  oee: () => import('./ui/OeeView').then((m) => ({ default: m.OeeView })),
  report: () => import('./ui/Report').then((m) => ({ default: m.Report })),
};
const ScenariosView = lazy(loaders.scenarios);
const TimeStudyView = lazy(loaders.study);
const BalancingView = lazy(loaders.balance);
const SimulationView = lazy(loaders.simulation);
const OeeView = lazy(loaders.oee);
const Report = lazy(loaders.report);

function preloadViews() {
  const run = () => Object.values(loaders).forEach((load) => void load());
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 2000 });
  else setTimeout(run, 300);
}

const Loading = () => (
  <div className="panel view-loading" role="status">
    Loading…
  </div>
);

type View = 'setup' | 'study' | 'balance' | 'analysis' | 'scenarios' | 'simulation' | 'oee';

const TOUR_KEY = 'taktlens.tour.v1';

const TOUR_STEPS: TourStep[] = [
  {
    anchor: '.line-status',
    title: 'The gap',
    body: 'Line 2 has to make 360 units a shift. Right now it makes 300, so it is 60 short. TaktLens finds out why.',
  },
  {
    anchor: '.analysis-main .chart',
    title: 'Find the bottleneck',
    body: 'The red bar is the constraint. Drag it down to the takt line (or focus it and press ↓) and watch where the ◆ constraint goes next.',
  },
  {
    anchor: '[role=tab]:nth-of-type(3)',
    title: 'Or rebalance the work',
    body: 'Line Balancing moves work elements between stations without breaking their order. In this demo that alone meets demand, with no new equipment.',
  },
  {
    anchor: '.history-btns',
    title: 'Experiment freely',
    body: 'Every change can be undone (⌘Z / Ctrl+Z). Press ? for keyboard shortcuts.',
  },
];

/** Show the tour on a first visit, never to automated browsers (tests, screenshots) unless ?tour is in the URL. */
function shouldStartTour(): boolean {
  if (new URLSearchParams(window.location.search).has('tour')) return true;
  if (navigator.webdriver) return false;
  try {
    return !localStorage.getItem(TOUR_KEY);
  } catch {
    return false;
  }
}

const VIEWS: { id: View; label: string }[] = [
  { id: 'setup', label: '1 · Line Setup' },
  { id: 'study', label: '2 · Time Study' },
  { id: 'balance', label: '3 · Line Balancing' },
  { id: 'analysis', label: '4 · Capacity Analysis' },
  { id: 'scenarios', label: '5 · Scenario Comparison' },
  { id: 'simulation', label: '6 · Simulation' },
  { id: 'oee', label: '7 · OEE' },
];

export default function App() {
  const { state, setLine, saveScenario, deleteScenario, resetToDemo, setPath, undo, redo, canUndo, canRedo, undoLabel, redoLabel } =
    useAppState();
  const [view, setViewState] = useState<View>('analysis');
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showReport, setShowReport] = useState(false);
  useEffect(preloadViews, []);
  const [touring, setTouring] = useState(shouldStartTour);

  // Each tab remembers where you'd scrolled to.
  const scrollByView = useRef<Partial<Record<View, number>>>({});
  const restoreScroll = useRef<number | null>(null);
  const setView = useCallback((v: View) => {
    setViewState((cur) => {
      if (cur !== v) {
        scrollByView.current[cur] = window.scrollY;
        restoreScroll.current = scrollByView.current[v] ?? 0;
      }
      return v;
    });
  }, []);
  useLayoutEffect(() => {
    if (restoreScroll.current === null) return;
    window.scrollTo(0, restoreScroll.current);
    restoreScroll.current = null;
  }, [view]);

  // Sliding underline under the active tab.
  const tabRefs = useRef<Partial<Record<View, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);
  const [resetCount, setResetCount] = useState(0);
  const { toast, clearActionToasts } = useFeedback();
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const [focusScenarioId, setFocusScenarioId] = useState<string | null>(null);
  const [incoming, setIncoming] = useState<Scenario | null>(null);
  const [scenarioViewKey, setScenarioViewKey] = useState(0);

  // Open a scenario shared via URL fragment (#s=...), on load or when a link is pasted into an open tab.
  useEffect(() => {
    const openFromHash = () => {
      const token = tokenFromHash(window.location.hash);
      if (!token) return;
      history.replaceState(null, '', window.location.pathname + window.location.search);
      const r = decodeScenario(token);
      if (!r.ok) {
        toast(r.error, 'error');
        return;
      }
      const now = new Date().toISOString();
      setIncoming({ id: newId('sc'), ...r.scenario, createdAt: now, updatedAt: now });
      setScenarioViewKey((k) => k + 1);
      setView('scenarios');
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
  }, [toast, setView]);

  /** Undo/redo, with a toast naming what changed. Saved scenario drafts are reloaded from the restored state. */
  const historyStep = useCallback(
    (dir: 'undo' | 'redo') => {
      const label = dir === 'undo' ? undo() : redo();
      if (label === null) return;
      clearActionToasts();
      setScenarioViewKey((k) => k + 1);
      toast(`${dir === 'undo' ? 'Undid' : 'Redid'}: ${label}`, 'info');
    },
    [undo, redo, toast, clearActionToasts],
  );

  // ⌘Z / Ctrl+Z undo, ⇧⌘Z / Ctrl+Y redo. Text fields keep their own native undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.isContentEditable;
      if (document.querySelector('[role=alertdialog], [role=dialog]')) return;
      // Plain keys: number keys switch tabs, ? shows shortcuts. Never while typing.
      if (!e.metaKey && !e.ctrlKey && !e.altKey && !typing) {
        const i = Number(e.key) - 1;
        if (Number.isInteger(i) && i >= 0 && i < VIEWS.length) {
          e.preventDefault();
          setView(VIEWS[i].id);
          return;
        }
        if (e.key === '?') {
          e.preventDefault();
          setShowShortcuts(true);
          return;
        }
      }
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'text')) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        historyStep('undo');
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        historyStep('redo');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [historyStep, setView]);

  const closeShortcuts = useCallback(() => setShowShortcuts(false), []);
  const closeReport = useCallback(() => setShowReport(false), []);
  const endTour = useCallback(() => {
    setTouring(false);
    try {
      localStorage.setItem(TOUR_KEY, 'seen');
    } catch {
      // Private mode: the tour may show again next visit; harmless.
    }
  }, []);
  const startTour = () => {
    setView('analysis');
    window.scrollTo(0, 0);
    setTouring(true);
  };

  // Measure the active tab for the sliding underline; re-measure on resize and when the count badge changes.
  const scenarioCount = state.scenarios.length;
  useLayoutEffect(() => {
    const measure = () => {
      const el = tabRefs.current[view];
      if (el) setIndicator({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    // On a phone the tab row scrolls sideways: bring the active tab into view.
    const el = tabRefs.current[view];
    const row = el?.parentElement;
    if (el && row && row.scrollWidth > row.clientWidth) {
      const target = el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2;
      row.scrollTo({ left: Math.max(0, target), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [view, scenarioCount]);

  const undoNow = useCallback(() => historyStep('undo'), [historyStep]);

  const saveWhatIf = (whatIfLine: LineConfig) => {
    const changes = diffLines(state.line, whatIfLine);
    const changed = whatIfLine.stations.filter((s) => state.line.stations.find((b) => b.id === s.id)?.cycleTimeSec !== s.cycleTimeSec);
    const now = new Date().toISOString();
    const sc: Scenario = {
      id: newId('sc'),
      name: `What-if: ${changed.map((s) => s.name).join(' + ')}`,
      processChange: changes.join('; '),
      baseline: cloneLine(state.line),
      line: cloneLine(whatIfLine),
      createdAt: now,
      updatedAt: now,
    };
    saveScenario(sc);
    setOverrides({});
    setIncoming(null);
    setFocusScenarioId(sc.id);
    setScenarioViewKey((k) => k + 1);
    setView('scenarios');
    toast(`Saved "${sc.name}" as a scenario.`);
  };
  const analysis = useMemo(() => analyzeLine(state.line), [state.line]);

  return (
    <UndoContext.Provider value={undoNow}>
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <span className="logo" aria-hidden>
              ◇
            </span>
            <div>
              <div className="brand-name">TaktLens</div>
              <div className="brand-sub">Line capacity &amp; bottleneck planner</div>
            </div>
          </div>
          <div className="line-status" aria-live="polite">
            <span className="line-name">{state.line.name || 'Untitled line'}</span>
            {analysis.valid && analysis.lineCapacityUnits !== null ? (
              <span className={analysis.gapStatus === 'shortfall' ? 'status-critical' : 'status-good'}>
                <AnimatedNumber value={analysis.lineCapacityUnits} format={(v) => n(Math.round(v), 0)} /> / {n(state.line.demandUnits, 0)}{' '}
                units ·{' '}
                {analysis.gapStatus === 'shortfall' ? (
                  <AnimatedNumber value={-analysis.demandGap!} format={(v) => `${n(Math.round(v), 0)} short`} />
                ) : analysis.gapStatus === 'spare' ? (
                  <AnimatedNumber value={analysis.demandGap!} format={(v) => `${n(Math.round(v), 0)} spare`} />
                ) : (
                  'meets demand'
                )}
              </span>
            ) : (
              <span className="muted">{analysis.valid ? 'No stations' : 'Inputs need attention'}</span>
            )}
          </div>
          <div className="topbar-actions">
            <button
              className="btn icon-only hide-on-phone"
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              onClick={() => setShowShortcuts(true)}
            >
              <KeyboardIcon />
            </button>
            <button
              className="btn icon-only"
              aria-label="Line report"
              title="One-page report to print or save as PDF"
              onClick={() => setShowReport(true)}
            >
              <PrintIcon />
            </button>
            <div className="history-btns">
              <button
                className="btn"
                aria-label={undoLabel ? `Undo: ${undoLabel}` : 'Undo'}
                title={undoLabel ? `Undo: ${undoLabel} (⌘Z)` : 'Nothing to undo'}
                disabled={!canUndo}
                onClick={() => historyStep('undo')}
              >
                <UndoIcon />
              </button>
              <button
                className="btn"
                aria-label={redoLabel ? `Redo: ${redoLabel}` : 'Redo'}
                title={redoLabel ? `Redo: ${redoLabel} (⇧⌘Z)` : 'Nothing to redo'}
                disabled={!canRedo}
                onClick={() => historyStep('redo')}
              >
                <RedoIcon />
              </button>
            </div>
            <button
              className="btn reset-btn"
              aria-label="Reset to demo"
              title="Reset to demo"
              onClick={() => {
                resetToDemo();
                setResetCount((c) => c + 1);
                setOverrides({});
                setIncoming(null);
                setFocusScenarioId(null);
                toast('Demo line and scenarios restored.', 'success', { label: 'Undo', onClick: () => historyStep('undo') });
              }}
            >
              ↺<span className="reset-label"> Reset to demo</span>
            </button>
          </div>
        </header>

        <nav className="tabs" role="tablist" aria-label="Views">
          {VIEWS.map((v, i) => (
            <button
              key={v.id}
              ref={(el) => {
                tabRefs.current[v.id] = el;
              }}
              role="tab"
              aria-selected={view === v.id}
              tabIndex={view === v.id ? 0 : -1}
              aria-keyshortcuts={String(i + 1)}
              className={view === v.id ? 'tab active' : 'tab'}
              onClick={() => setView(v.id)}
              onKeyDown={(e) => {
                // Arrow keys move between tabs (WAI-ARIA tabs pattern).
                const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                if (!d) return;
                e.preventDefault();
                const next = VIEWS[(i + d + VIEWS.length) % VIEWS.length].id;
                setView(next);
                tabRefs.current[next]?.focus();
              }}
            >
              {v.label}
              {v.id === 'scenarios' && state.scenarios.length > 0 && <span className="count">{state.scenarios.length}</span>}
            </button>
          ))}
          {indicator && <span className="tab-indicator" style={{ transform: `translateX(${indicator.left}px)`, width: indicator.width }} />}
        </nav>

        <main className="content">
          <Suspense fallback={<Loading />}>
            <div key={view} className="view-enter">
              {view === 'setup' && (
                <div className="setup-layout">
                  <LineEditor line={state.line} onChange={setLine} issues={analysis.issues} />
                  <CsvImport
                    stations={state.line.stations}
                    onApply={(stations, summary) => {
                      setLine({ ...state.line, stations }, { label: 'Import CSV' });
                      toast(summary);
                    }}
                  />
                </div>
              )}
              {view === 'study' && <TimeStudyView key={resetCount} line={state.line} onLineChange={setLine} />}
              {view === 'balance' && <BalancingView key={resetCount} line={state.line} onLineChange={setLine} />}
              {view === 'simulation' && <SimulationView key={resetCount} line={state.line} scenarios={state.scenarios} />}
              {view === 'oee' && <OeeView key={resetCount} line={state.line} onLineChange={setLine} />}
              {view === 'analysis' && (
                <AnalysisView
                  line={state.line}
                  analysis={analysis}
                  overrides={overrides}
                  onOverridesChange={setOverrides}
                  onSaveWhatIf={saveWhatIf}
                />
              )}
              {view === 'scenarios' && (
                <ScenariosView
                  key={`${resetCount}-${scenarioViewKey}`}
                  line={state.line}
                  scenarios={state.scenarios}
                  onSave={(sc) => {
                    saveScenario(sc);
                    if (incoming?.id === sc.id) setIncoming(null);
                    setFocusScenarioId(sc.id);
                  }}
                  onEconomicsChange={(economics) =>
                    setLine({ ...state.line, economics }, { label: 'Change unit economics', group: 'economics' })
                  }
                  onDelete={(id: string, name: string) => {
                    deleteScenario(id, name);
                    toast(`Deleted "${name}".`, 'info', { label: 'Undo', onClick: () => historyStep('undo') });
                  }}
                  path={state.path}
                  onPathChange={setPath}
                  initialId={focusScenarioId}
                  incoming={incoming}
                />
              )}
            </div>
          </Suspense>
        </main>
        {showShortcuts && <ShortcutsDialog onClose={closeShortcuts} />}
        {showReport && (
          <Suspense fallback={null}>
            <Report line={state.line} scenarios={state.scenarios} onClose={closeReport} />
          </Suspense>
        )}
        {touring && view === 'analysis' && <Tour steps={TOUR_STEPS} onDone={endTour} />}
        <footer className="footer small muted">
          Capacity: deterministic steady state · Simulation and OEE: Monte Carlo · data stored only in this browser (localStorage) ·{' '}
          <button className="link-btn" onClick={startTour}>
            Take the tour
          </button>
        </footer>
      </div>
    </UndoContext.Provider>
  );
}
