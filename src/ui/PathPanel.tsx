import { useMemo } from 'react';
import { describePath, improvementPath } from '../engine/targets';
import type { Scenario } from '../engine/types';
import { PathChart } from './PathChart';

interface Props {
  scenarios: Scenario[];
  path: string[];
  onPathChange: (ids: string[]) => void;
  defaultOpen?: boolean;
}

/**
 * Improvement path: the baseline followed by chosen scenarios in order. Each step is a full
 * line state (not an increment), so the chart shows how capacity and the constraint evolve.
 */
export function PathPanel({ scenarios, path, onPathChange, defaultOpen = true }: Props) {
  const ids = path.filter((id) => scenarios.some((s) => s.id === id));
  const chosen = ids.map((id) => scenarios.find((s) => s.id === id)!);

  const steps = useMemo(() => {
    if (chosen.length === 0) return [];
    return improvementPath([{ label: 'Baseline', line: chosen[0].baseline }, ...chosen.map((s) => ({ label: s.name, line: s.line }))]);
  }, [chosen]);

  const mixedBaselines = chosen.some((s) => JSON.stringify(s.baseline) !== JSON.stringify(chosen[0].baseline));
  const toggle = (id: string) => onPathChange(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  const move = (i: number, d: -1 | 1) => {
    const next = [...ids];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onPathChange(next);
  };

  if (scenarios.length === 0) return null;

  return (
    <details className="panel path-panel" open={defaultOpen}>
      <summary>
        <h3 className="inline">Improvement path</h3> <span className="small muted">— pick scenarios in the order you'd implement them</span>
      </summary>
      <ul className="path-steps" aria-label="Scenarios in the improvement path">
        {ids.map((id, i) => {
          const s = scenarios.find((x) => x.id === id)!;
          return (
            <li key={id} className="path-chip on">
              <span className="muted">{i + 1}.</span>
              <label>
                <input type="checkbox" checked onChange={() => toggle(id)} aria-label={`Include ${s.name} in path`} /> {s.name}
              </label>
              <button className="icon-btn" aria-label={`Move ${s.name} earlier`} disabled={i === 0} onClick={() => move(i, -1)}>
                ←
              </button>
              <button className="icon-btn" aria-label={`Move ${s.name} later`} disabled={i === ids.length - 1} onClick={() => move(i, 1)}>
                →
              </button>
            </li>
          );
        })}
        {scenarios
          .filter((s) => !ids.includes(s.id))
          .map((s) => (
            <li key={s.id} className="path-chip">
              <label>
                <input type="checkbox" checked={false} onChange={() => toggle(s.id)} aria-label={`Include ${s.name} in path`} /> {s.name}
              </label>
            </li>
          ))}
      </ul>
      {steps.length > 0 ? (
        <>
          <p className="path-story">{describePath(steps)}</p>
          <PathChart steps={steps} demand={chosen[chosen.length - 1].line.demandUnits} />
          <p className="small muted">
            Each step is a complete line, so a step should include the earlier changes you plan to keep. Bars float from the previous step's
            capacity.
          </p>
          {mixedBaselines && (
            <div className="alert alert-warn">
              ⚠ These scenarios were created from different baselines. The path uses the first scenario's baseline.
            </div>
          )}
        </>
      ) : (
        <p className="small muted">Tick one or more scenarios to see how capacity and the constraint change step by step.</p>
      )}
    </details>
  );
}
