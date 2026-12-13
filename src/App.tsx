import { useEffect, useMemo, useState } from 'react';
import { analyzeLine, cloneLine, diffLines } from './engine/capacity';
import { decodeScenario, tokenFromHash } from './engine/share';
import type { LineConfig, Scenario } from './engine/types';
import { n } from './engine/explain';
import { newId, useAppState } from './store';
import { AnalysisView } from './ui/Analysis';
import { CsvImport } from './ui/CsvImport';
import { LineEditor } from './ui/LineEditor';
import { ScenariosView } from './ui/Scenarios';
import { TimeStudyView } from './ui/TimeStudyView';
import { BalancingView } from './ui/BalancingView';
import { useFeedback } from './ui/feedback';

type View = 'setup' | 'study' | 'balance' | 'analysis' | 'scenarios';

const VIEWS: { id: View; label: string }[] = [
  { id: 'setup', label: '1 · Line Setup' },
  { id: 'study', label: '2 · Time Study' },
  { id: 'balance', label: '3 · Line Balancing' },
  { id: 'analysis', label: '4 · Capacity Analysis' },
  { id: 'scenarios', label: '5 · Scenario Comparison' },
];

export default function App() {
  const { state, setLine, saveScenario, deleteScenario, resetToDemo, setPath } = useAppState();
  const [view, setView] = useState<View>('analysis');
  const [resetCount, setResetCount] = useState(0);
  const { confirm, toast } = useFeedback();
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
  }, [toast]);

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
              {n(analysis.lineCapacityUnits, 0)} / {n(state.line.demandUnits, 0)} units ·{' '}
              {analysis.gapStatus === 'shortfall'
                ? `${n(-analysis.demandGap!, 0)} short`
                : analysis.gapStatus === 'spare'
                  ? `${analysis.demandGap} spare`
                  : 'meets demand'}
            </span>
          ) : (
            <span className="muted">{analysis.valid ? 'No stations' : 'Inputs need attention'}</span>
          )}
        </div>
        <button
          className="btn"
          onClick={async () => {
            const ok = await confirm({
              title: 'Reset to the demo?',
              message:
                'This restores the demo line and its three demo scenarios. Your current line and any saved scenarios will be replaced.',
              confirmLabel: 'Reset to demo',
              danger: true,
            });
            if (ok) {
              resetToDemo();
              setResetCount((c) => c + 1);
              setOverrides({});
              setIncoming(null);
              setFocusScenarioId(null);
              toast('Demo line and scenarios restored.');
            }
          }}
        >
          ↺ Reset to demo
        </button>
      </header>

      <nav className="tabs" role="tablist">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            role="tab"
            aria-selected={view === v.id}
            className={view === v.id ? 'tab active' : 'tab'}
            onClick={() => setView(v.id)}
          >
            {v.label}
            {v.id === 'scenarios' && state.scenarios.length > 0 && <span className="count">{state.scenarios.length}</span>}
          </button>
        ))}
      </nav>

      <main className="content">
        {view === 'setup' && (
          <div className="setup-layout">
            <LineEditor line={state.line} onChange={setLine} issues={analysis.issues} />
            <CsvImport
              stations={state.line.stations}
              onApply={(stations, summary) => {
                setLine({ ...state.line, stations });
                toast(summary);
              }}
            />
          </div>
        )}
        {view === 'study' && <TimeStudyView key={resetCount} line={state.line} onLineChange={setLine} />}
        {view === 'balance' && <BalancingView key={resetCount} line={state.line} onLineChange={setLine} />}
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
            onDelete={deleteScenario}
            path={state.path}
            onPathChange={setPath}
            initialId={focusScenarioId}
            incoming={incoming}
          />
        )}
      </main>
      <footer className="footer small muted">Deterministic steady-state model · data stored only in this browser (localStorage)</footer>
    </div>
  );
}
