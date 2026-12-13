import { describe, expect, it } from 'vitest';
import { demoStudies } from './demo';
import { analyzeTimeStudy, defaultTimeStudy, parseReadings, quantile, roundCycle, tCritical, type TimeStudy } from './timestudy';

const study = (values: number[], patch: Partial<TimeStudy> = {}, excluded: number[] = []): TimeStudy => ({
  ...defaultTimeStudy(),
  observations: values.map((value, i) => ({ value, excluded: excluded.includes(i) })),
  ...patch,
});

const ASSEMBLY = [74, 76, 75, 73, 77, 75, 74, 76, 75, 75, 92];

describe('standard time', () => {
  it('Assembly: mean 75 s × 100% rating × (1 + 12%) = 84 s, with the abnormal 92 s cycle excluded', () => {
    const r = analyzeTimeStudy(study(ASSEMBLY, {}, [10]));
    expect(r.valid).toBe(true);
    expect(r.n).toBe(10);
    expect(r.nTotal).toBe(11);
    expect(r.mean).toBe(75);
    expect(r.normalTime).toBe(75);
    expect(r.standardTime).toBeCloseTo(84, 10);
    expect(roundCycle(r.standardTime!)).toBe(84);
  });

  it('including the abnormal cycle raises the standard time', () => {
    const r = analyzeTimeStudy(study(ASSEMBLY));
    expect(r.mean).toBeCloseTo(76.545, 3);
    expect(roundCycle(r.standardTime!)).toBe(85.7);
    expect(r.warnings[0]).toContain('1 reading looks abnormal');
  });

  it('applies the performance rating to get normal time', () => {
    const r = analyzeTimeStudy(study([58, 60, 62], { ratingPct: 110 }));
    expect(r.normalTime).toBeCloseTo(66, 10);
    expect(r.standardTime).toBeCloseTo(73.92, 10);
  });

  it('supports allowances expressed as a share of the shift', () => {
    const r = analyzeTimeStudy(study([58, 60, 62], { ratingPct: 110, allowancePct: 10, allowanceBasis: 'shift' }));
    expect(r.standardTime).toBeCloseTo(66 / 0.9, 10);
  });
});

describe('outlier flags (Tukey fences over all readings)', () => {
  it('flags the 92 s reading and keeps flagging it after exclusion', () => {
    const r = analyzeTimeStudy(study(ASSEMBLY, {}, [10]));
    expect(r.fences).toEqual({ low: 72.25, high: 78.25 });
    expect(r.outlierIndices).toEqual([10]);
    expect(r.warnings).toEqual([]);
  });

  it('needs at least 4 readings', () => {
    expect(analyzeTimeStudy(study([10, 11, 50])).fences).toBeNull();
  });

  it('interpolates quartiles like Excel QUARTILE.INC', () => {
    expect(quantile([1, 2, 3, 4], 0.25)).toBe(1.75);
    expect(quantile([5], 0.5)).toBe(5);
  });
});

describe('sample-size adequacy', () => {
  it('a tight Assembly sample is adequate at 95% confidence, ±5%', () => {
    const r = analyzeTimeStudy(study(ASSEMBLY, {}, [10]));
    expect(r.stdDev).toBeCloseTo(1.1547, 4);
    expect(r.tValue).toBe(2.262);
    expect(r.requiredN).toBe(1);
    expect(r.adequate).toBe(true);
  });

  it('a short, noisy sample needs more readings', () => {
    const r = analyzeTimeStudy(study([44, 57, 49, 52, 48], { allowancePct: 20 }));
    expect(r.standardTime).toBeCloseTo(60, 10);
    expect(r.tValue).toBe(2.776);
    expect(r.requiredN).toBe(29);
    expect(r.adequate).toBe(false);
  });

  it('tighter accuracy or higher confidence needs more readings', () => {
    const base = analyzeTimeStudy(study(ASSEMBLY, {}, [10])).requiredN!;
    expect(analyzeTimeStudy(study(ASSEMBLY, { accuracyPct: 1 }, [10])).requiredN!).toBeGreaterThan(base);
    expect(analyzeTimeStudy(study(ASSEMBLY, { confidencePct: 99, accuracyPct: 1 }, [10])).requiredN!).toBeGreaterThan(
      analyzeTimeStudy(study(ASSEMBLY, { confidencePct: 95, accuracyPct: 1 }, [10])).requiredN!,
    );
  });

  it('uses the t distribution for small samples and z beyond 30 degrees of freedom', () => {
    expect(tCritical(95, 1)).toBe(12.706);
    expect(tCritical(95, 30)).toBe(2.042);
    expect(tCritical(95, 31)).toBe(1.96);
    expect(tCritical(90, 100)).toBe(1.645);
  });

  it('cannot check adequacy with a single reading', () => {
    const r = analyzeTimeStudy(study([60]));
    expect(r.standardTime).toBeCloseTo(67.2, 10);
    expect(r.adequate).toBeNull();
    expect(r.warnings).toContain('Take at least 2 readings to check whether the sample is large enough.');
  });
});

describe('validation', () => {
  it('rejects bad readings and settings', () => {
    expect(analyzeTimeStudy(study([60, 0])).issues).toEqual(['Reading 2 must be a time greater than 0 seconds.']);
    expect(analyzeTimeStudy(study([60], { ratingPct: 0 })).issues).toEqual(['Performance rating must be greater than 0%.']);
    expect(analyzeTimeStudy(study([60], { allowancePct: -1 })).valid).toBe(false);
    expect(analyzeTimeStudy(study([60], { allowancePct: 100, allowanceBasis: 'shift' })).valid).toBe(false);
  });

  it('asks for readings when all are excluded or none exist', () => {
    expect(analyzeTimeStudy(study([])).issues).toEqual(['Add at least one reading to calculate a standard time.']);
    expect(analyzeTimeStudy(study([60], {}, [0])).valid).toBe(false);
  });

  it('warns about unusual ratings', () => {
    expect(analyzeTimeStudy(study([60, 61], { ratingPct: 160 })).warnings[0]).toContain('unusual');
  });
});

describe('demo studies', () => {
  it('produce standard times equal to the demo cycle times', () => {
    const st = Object.fromEntries(Object.entries(demoStudies()).map(([id, s]) => [id, roundCycle(analyzeTimeStudy(s).standardTime!)]));
    expect(st).toEqual({ 'st-assembly': 84, 'st-inspection': 72, 'st-pack': 60 });
    expect(analyzeTimeStudy(demoStudies()['st-pack']).adequate).toBe(false);
  });
});

describe('pasting readings', () => {
  it('accepts spaces, commas, tabs and new lines and reports anything else', () => {
    expect(parseReadings('74, 76\t75\n73;77  abc -2 0')).toEqual({ values: [74, 76, 75, 73, 77], rejected: ['abc', '-2', '0'] });
  });
});
