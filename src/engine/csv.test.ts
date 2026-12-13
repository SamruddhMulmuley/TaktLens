import { describe, expect, it } from 'vitest';
import { parseCsvRows, parseStationsCsv, planImport, SAMPLE_CSV, SAMPLE_INVALID_CSV, stationsToCsv } from './csv';
import { demoLine } from './demo';

describe('CSV parsing', () => {
  it('handles quotes, escaped quotes and CRLF', () => {
    expect(parseCsvRows('a,"b,c","d ""e"""\r\n1,2,3')).toEqual([
      ['a', 'b,c', 'd "e"'],
      ['1', '2', '3'],
    ]);
  });

  it('strips a UTF-8 byte-order mark (Excel exports)', () => {
    expect(parseStationsCsv('\uFEFFname,cycle_time_sec\nPrep,55').stations).toHaveLength(1);
  });

  it('parses the sample file into the demo stations', () => {
    const r = parseStationsCsv(SAMPLE_CSV);
    expect(r.errors).toEqual([]);
    expect(r.fileErrors).toEqual([]);
    expect(r.stations).toEqual(
      demoLine().stations.map((s) => ({ id: s.id, name: s.name, cycleTimeSec: s.cycleTimeSec, resources: s.resources })),
    );
  });

  it('round-trips through stationsToCsv', () => {
    const stations = [{ id: 'q', name: 'Weld, "spot"', cycleTimeSec: 41.5, resources: 2 }];
    expect(parseStationsCsv(stationsToCsv(stations)).stations).toEqual(stations);
  });

  it('gives actionable row-level errors for the invalid sample', () => {
    const r = parseStationsCsv(SAMPLE_INVALID_CSV);
    expect(r.rowCount).toBe(6);
    expect(r.stations.map((s) => s.name)).toEqual(['Prep']);
    expect(r.errors.map((e) => e.line)).toEqual([3, 4, 5, 6, 7]);
    expect(r.errors[0].message).toContain('name is blank');
    expect(r.errors[1].message).toContain('must be greater than 0');
    expect(r.errors[2].message).toContain('"abc" is not a number');
    expect(r.errors[3].message).toContain('duplicates line 2');
    expect(r.errors[4].message).toContain('resources "0"');
  });

  it('reports missing columns and empty files', () => {
    expect(parseStationsCsv('id,station\n1,A').fileErrors[0]).toContain('Missing required columns: name, cycle_time_sec');
    expect(parseStationsCsv('').fileErrors).toEqual(['The file is empty.']);
    expect(parseStationsCsv('name,cycle_time_sec\n').fileErrors).toEqual(['The file has a header but no station rows.']);
  });

  it('generates IDs and default resources when omitted', () => {
    const r = parseStationsCsv('name,cycle_time_sec\nFinal Test,45');
    expect(r.stations).toEqual([{ id: 'st-final-test', name: 'Final Test', cycleTimeSec: 45, resources: 1 }]);
  });
});

describe('import planning', () => {
  const existing = demoLine().stations;
  const incoming = [
    { id: 'st-assembly', name: 'Assembly', cycleTimeSec: 70, resources: 1 },
    { id: 'st-label', name: 'Label', cycleTimeSec: 40, resources: 1 },
  ];

  it('replace mode counts additions, updates and removals', () => {
    const p = planImport(existing, incoming, 'replace');
    expect(p.added.map((s) => s.id)).toEqual(['st-label']);
    expect(p.updated.map((s) => s.id)).toEqual(['st-assembly']);
    expect(p.removed).toHaveLength(4);
    expect(p.result).toHaveLength(2);
  });

  it('merge mode updates in place and appends new stations', () => {
    const p = planImport(existing, incoming, 'merge');
    expect(p.removed).toHaveLength(0);
    expect(p.result.map((s) => s.id)).toEqual(['st-prep', 'st-load', 'st-assembly', 'st-inspection', 'st-pack', 'st-label']);
    expect(p.result[2].cycleTimeSec).toBe(70);
  });

  it('keeps time studies on stations whose IDs match, in both modes', () => {
    for (const mode of ['replace', 'merge'] as const) {
      const p = planImport(existing, incoming, mode);
      const asm = p.result.find((s) => s.id === 'st-assembly')!;
      expect(asm.cycleTimeSec).toBe(70);
      expect(asm.timeStudy?.observations).toHaveLength(11);
      expect(asm.timeStudy).not.toBe(existing[2].timeStudy);
    }
  });

  it('importing the sample over the demo is a no-op replace', () => {
    const p = planImport(existing, parseStationsCsv(SAMPLE_CSV).stations, 'replace');
    expect([p.added.length, p.updated.length, p.removed.length, p.unchanged.length]).toEqual([0, 0, 0, 5]);
  });
});
