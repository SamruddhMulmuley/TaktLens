import type { Station } from './types';

/**
 * Station CSV format (header row required, column order free):
 *   station_id,name,cycle_time_sec,resources
 * - station_id: optional; generated from the name when blank. Matching IDs update existing stations in merge mode.
 * - resources: optional; defaults to 1.
 * Row order defines the sequence of stations.
 */
export const CSV_COLUMNS = ['station_id', 'name', 'cycle_time_sec', 'resources'] as const;

export const SAMPLE_CSV = `station_id,name,cycle_time_sec,resources
st-prep,Prep,55,1
st-load,Load,65,1
st-assembly,Assembly,84,1
st-inspection,Inspection,72,1
st-pack,Pack,60,1
`;

/** A deliberately broken file for demonstrating validation feedback. */
export const SAMPLE_INVALID_CSV = `station_id,name,cycle_time_sec,resources
st-prep,Prep,55,1
st-load,,65,1
st-assembly,Assembly,-84,1
st-inspection,Inspection,abc,1
st-prep,Pack,60,1
st-label,Label,48,0
`;

export interface CsvRowError {
  /** 1-based line number in the file, counting the header as line 1. */
  line: number;
  message: string;
}

export interface CsvParseResult {
  stations: Station[];
  errors: CsvRowError[];
  /** File-level problems (e.g. missing header columns). */
  fileErrors: string[];
  rowCount: number;
}

/** Minimal RFC 4180 parser: quoted fields, escaped quotes, CRLF. */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function slugify(name: string): string {
  return (
    'st-' +
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  );
}

export function parseStationsCsv(text: string): CsvParseResult {
  const rows = parseCsvRows(text);
  const result: CsvParseResult = { stations: [], errors: [], fileErrors: [], rowCount: 0 };
  if (rows.length === 0 || rows.every((r) => r.every((f) => f.trim() === ''))) {
    result.fileErrors.push('The file is empty.');
    return result;
  }
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  const missing = ['name', 'cycle_time_sec'].filter((c) => col(c) === -1);
  if (missing.length) {
    result.fileErrors.push(
      `Missing required column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}. Expected header: ${CSV_COLUMNS.join(',')}`,
    );
    return result;
  }

  const seenIds = new Map<string, number>();
  rows.slice(1).forEach((cells, idx) => {
    const line = idx + 2;
    if (cells.every((c) => c.trim() === '')) return; // skip blank lines
    result.rowCount++;
    const get = (name: string) => (col(name) === -1 ? '' : (cells[col(name)] ?? '').trim());
    const rowErrors: string[] = [];

    const name = get('name');
    if (!name) rowErrors.push('name is blank — enter a station name');

    const ctRaw = get('cycle_time_sec');
    const ct = Number(ctRaw);
    if (ctRaw === '') rowErrors.push('cycle_time_sec is blank — enter seconds per unit, e.g. 72');
    else if (!Number.isFinite(ct)) rowErrors.push(`cycle_time_sec "${ctRaw}" is not a number — use seconds per unit, e.g. 72`);
    else if (ct <= 0) rowErrors.push(`cycle_time_sec ${ctRaw} must be greater than 0`);

    const resRaw = get('resources');
    const res = resRaw === '' ? 1 : Number(resRaw);
    if (!Number.isInteger(res) || res < 1) rowErrors.push(`resources "${resRaw}" must be a whole number of at least 1 (or blank for 1)`);

    const id = get('station_id') || (name ? slugify(name) : '');
    if (id && seenIds.has(id)) rowErrors.push(`station_id "${id}" duplicates line ${seenIds.get(id)} — each station needs a unique ID`);
    else if (id) seenIds.set(id, line);

    if (rowErrors.length) {
      result.errors.push({ line, message: rowErrors.join('; ') });
    } else {
      result.stations.push({ id, name, cycleTimeSec: ct, resources: res });
    }
  });
  if (result.rowCount === 0) result.fileErrors.push('The file has a header but no station rows.');
  return result;
}

export type ImportMode = 'replace' | 'merge';

/** CSV rows carry no time studies; keep the existing station's study when its ID matches. */
const withStudy = (s: Station, existing?: Station): Station =>
  existing?.timeStudy ? { ...s, timeStudy: structuredClone(existing.timeStudy) } : { ...s };

export interface ImportPlan {
  mode: ImportMode;
  added: Station[];
  updated: Station[];
  /** Existing stations removed (replace mode) or kept untouched (merge mode). */
  removed: Station[];
  unchanged: Station[];
  result: Station[];
}

/**
 * Plan an import without applying it, so the UI can preview counts.
 * - replace: the file becomes the full station list.
 * - merge: matching IDs are updated in place; new IDs are appended in file order.
 */
export function planImport(existing: Station[], incoming: Station[], mode: ImportMode): ImportPlan {
  const existingById = new Map(existing.map((s) => [s.id, s]));
  const incomingById = new Map(incoming.map((s) => [s.id, s]));
  const same = (a: Station, b: Station) => a.name === b.name && a.cycleTimeSec === b.cycleTimeSec && a.resources === b.resources;
  const added = incoming.filter((s) => !existingById.has(s.id));
  const matched = incoming.filter((s) => existingById.has(s.id));
  const updated = matched.filter((s) => !same(s, existingById.get(s.id)!));
  if (mode === 'replace') {
    return {
      mode,
      added,
      updated,
      removed: existing.filter((s) => !incomingById.has(s.id)),
      unchanged: matched.filter((s) => same(s, existingById.get(s.id)!)),
      result: incoming.map((s) => withStudy(s, existingById.get(s.id))),
    };
  }
  const result = existing.map((s) => withStudy(incomingById.get(s.id) ?? s, s));
  for (const s of added) result.push({ ...s });
  return {
    mode,
    added,
    updated,
    removed: [],
    unchanged: existing.filter((s) => !incomingById.has(s.id) || same(s, incomingById.get(s.id)!)),
    result,
  };
}

export function stationsToCsv(stations: Station[]): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [CSV_COLUMNS.join(','), ...stations.map((s) => [s.id, s.name, s.cycleTimeSec, s.resources].map(esc).join(','))].join('\n') + '\n';
}
