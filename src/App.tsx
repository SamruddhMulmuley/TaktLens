import { useMemo, useState } from 'react';
import { analyzeLine } from './engine/capacity';
import { n } from './engine/explain';
import { useAppState } from './store';
import { AnalysisView } from './ui/Analysis';
import { CsvImport } from './ui/CsvImport';
import { LineEditor } from './ui/LineEditor';
import { ScenariosView } from './ui/Scenarios';
import { useFeedback } from './ui/feedback';

type View = 'setup' | 'analysis' | 'scenarios';

const VIEWS: { id: View; label: string }[] = [
  { id: 'setup', label: '1 · Line Setup' },
  { id: 'analysis', label: '2 · Capacity Analysis' },
  { id: 'scenarios', label: '3 · Scenario Comparison' },
];

export default function App() {
  const { state, setLine, saveScenario, deleteScenario, resetToDemo } = useAppState();
  const [view, setView] = useState<View>('analysis');
  const [resetCount, setResetCount] = useState(0);
  const { confirm, toast } = useFeedback();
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
        {view === 'analysis' && <AnalysisView line={state.line} analysis={analysis} />}
        {view === 'scenarios' && (
          <ScenariosView key={resetCount} line={state.line} scenarios={state.scenarios} onSave={saveScenario} onDelete={deleteScenario} />
        )}
      </main>
      <footer className="footer small muted">Deterministic steady-state model · data stored only in this browser (localStorage)</footer>
    </div>
  );
}
