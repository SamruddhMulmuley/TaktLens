import { useRef, useState } from 'react';
import {
  parseStationsCsv,
  planImport,
  SAMPLE_CSV,
  SAMPLE_INVALID_CSV,
  stationsToCsv,
  type CsvParseResult,
  type ImportMode,
} from '../engine/csv';
import type { Station } from '../engine/types';

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function CsvImport({ stations, onApply }: { stations: Station[]; onApply: (stations: Station[], summary: string) => void }) {
  const [parsed, setParsed] = useState<(CsvParseResult & { fileName: string }) | null>(null);
  const [mode, setMode] = useState<ImportMode>('replace');
  const [applied, setApplied] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = (text: string, fileName: string) => {
    setApplied(null);
    setParsed({ ...parseStationsCsv(text), fileName });
  };

  const blocked = !parsed || parsed.fileErrors.length > 0 || parsed.errors.length > 0 || parsed.stations.length === 0;
  const plan = parsed && !blocked ? planImport(stations, parsed.stations, mode) : null;

  return (
    <section className="panel">
      <div className="panel-head">
        <h3>Import stations from CSV</h3>
        <div className="btn-row">
          <button className="btn" onClick={() => download('sample-stations.csv', SAMPLE_CSV)}>
            ⬇ Sample CSV
          </button>
          <button className="btn" onClick={() => download('stations.csv', stationsToCsv(stations))} disabled={stations.length === 0}>
            ⬇ Export current stations
          </button>
        </div>
      </div>
      <p className="muted small">
        Columns: <code>station_id,name,cycle_time_sec,resources</code>. Row order sets the flow order. <code>station_id</code> and{' '}
        <code>resources</code> are optional (defaults: generated from name, 1).
      </p>
      <div className="btn-row">
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          aria-label="Choose station CSV file"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) load(await f.text(), f.name);
            e.target.value = '';
          }}
        />
        <button className="btn btn-ghost" onClick={() => load(SAMPLE_CSV, 'sample-stations.csv')}>
          Try sample file
        </button>
        <button className="btn btn-ghost" onClick={() => load(SAMPLE_INVALID_CSV, 'sample-invalid.csv')}>
          Try a file with errors
        </button>
      </div>

      {applied && <div className="alert alert-ok">✓ {applied}</div>}

      {parsed && (
        <div className="import-preview">
          <h4>
            Preview: {parsed.fileName} — {parsed.rowCount} data {parsed.rowCount === 1 ? 'row' : 'rows'}
          </h4>
          {parsed.fileErrors.map((e) => (
            <div key={e} className="alert alert-error">
              ⚠ {e}
            </div>
          ))}
          {parsed.errors.length > 0 && (
            <div className="alert alert-error">
              <strong>
                ⚠ {parsed.errors.length} {parsed.errors.length === 1 ? 'row has' : 'rows have'} errors. Fix them in the file and choose it
                again — nothing has been imported.
              </strong>
              <table className="grid-table compact">
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>Problem</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.errors.map((e) => (
                    <tr key={e.line}>
                      <td className="mono">{e.line}</td>
                      <td>{e.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {parsed.stations.length > 0 && parsed.errors.length > 0 && <h4>Rows that passed ({parsed.stations.length})</h4>}
          {parsed.stations.length > 0 && (
            <table className="grid-table compact">
              <thead>
                <tr>
                  <th>#</th>
                  <th>ID</th>
                  <th>Station</th>
                  <th className="num-col">Cycle (s)</th>
                  <th className="num-col">Resources</th>
                </tr>
              </thead>
              <tbody>
                {parsed.stations.map((s, i) => (
                  <tr key={s.id}>
                    <td className="muted">{i + 1}</td>
                    <td className="mono">{s.id}</td>
                    <td>{s.name}</td>
                    <td className="num-col">{s.cycleTimeSec}</td>
                    <td className="num-col">{s.resources}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {plan && (
            <>
              <fieldset className="mode">
                <legend>How should these rows be applied?</legend>
                <label>
                  <input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} /> Replace all stations with the file
                </label>
                <label>
                  <input type="radio" checked={mode === 'merge'} onChange={() => setMode('merge')} /> Merge: update matching IDs, append new
                  ones
                </label>
              </fieldset>
              <p className="impact">
                This will <strong>add {plan.added.length}</strong>, <strong>update {plan.updated.length}</strong>
                {mode === 'replace' ? (
                  <>
                    , and <strong>remove {plan.removed.length}</strong>
                  </>
                ) : null}{' '}
                {plan.added.length + plan.updated.length + plan.removed.length === 1 ? 'station' : 'stations'}
                {plan.unchanged.length > 0 && <> ({plan.unchanged.length} unchanged)</>}. The line will have {plan.result.length} stations.
              </p>
              <div className="btn-row">
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    const summary = `Imported ${parsed.fileName}: ${plan.added.length} added, ${plan.updated.length} updated${mode === 'replace' ? `, ${plan.removed.length} removed` : ''}.`;
                    onApply(plan.result, summary);
                    setApplied(summary);
                    setParsed(null);
                  }}
                >
                  Apply import
                </button>
                <button className="btn" onClick={() => setParsed(null)}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
