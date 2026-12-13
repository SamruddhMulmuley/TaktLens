import { useEffect, useState } from 'react';

/**
 * Numeric input that keeps the user's raw text while typing and commits a number
 * (NaN when unparseable, so validation can report it).
 */
export function NumberField({
  value,
  onChange,
  step = 1,
  min,
  ariaLabel,
  invalid,
  width = 90,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  ariaLabel: string;
  invalid?: boolean;
  width?: number;
}) {
  const [text, setText] = useState(Number.isFinite(value) ? String(value) : '');
  useEffect(() => {
    const parsed = text.trim() === '' ? NaN : Number(text);
    if (!(Number.isNaN(parsed) && Number.isNaN(value)) && parsed !== value) setText(Number.isFinite(value) ? String(value) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      type="number"
      inputMode="decimal"
      className={invalid ? 'num invalid' : 'num'}
      style={{ width }}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      step={step}
      min={min}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value.trim() === '' ? NaN : Number(e.target.value));
      }}
    />
  );
}

export function Field({ label, unit, children, hint }: { label: string; unit?: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="field-input">
        {children}
        {unit && <span className="unit">{unit}</span>}
      </span>
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}
