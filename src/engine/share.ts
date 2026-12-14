import type { LineConfig, Station } from './types';

/**
 * Shareable scenario links. The scenario travels in the URL fragment (#s=...), which browsers
 * never send to a server, so nothing leaves the user's machine until they share the link.
 */

export interface SharedScenario {
  name: string;
  processChange: string;
  baseline: LineConfig;
  line: LineConfig;
}

const VERSION = 1;
export const SHARE_PARAM = 's';

// Compact wire format keeps links short: stations as [id, name, cycle, resources, [mtbf, mttr, scrap]?].
type WireStation = [string, string, number, number] | [string, string, number, number, [number, number, number]];
interface WireLine {
  n: string;
  sh: number;
  b: number;
  o: number;
  d: number;
  a: 0 | 1;
  st: WireStation[];
}
interface Wire {
  v: number;
  n: string;
  p: string;
  b: WireLine;
  l: WireLine;
}

const toWire = (l: LineConfig): WireLine => ({
  n: l.name,
  sh: l.shiftMinutes,
  b: l.breakMinutes,
  o: l.otherPlannedMinutes,
  d: l.demandUnits,
  a: l.cycleTimesIncludeAllowances ? 1 : 0,
  st: l.stations.map((s): WireStation => {
    const r = s.reliability;
    return r
      ? [s.id, s.name, s.cycleTimeSec, s.resources, [r.mtbfMin, r.mttrMin, r.scrapPct]]
      : [s.id, s.name, s.cycleTimeSec, s.resources];
  }),
});

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

function fromWire(w: unknown): LineConfig | null {
  if (!w || typeof w !== 'object') return null;
  const x = w as Partial<WireLine>;
  if (!isStr(x.n) || !isNum(x.sh) || !isNum(x.b) || !isNum(x.o) || !isNum(x.d) || !Array.isArray(x.st)) return null;
  const stations: Station[] = [];
  for (const s of x.st) {
    if (!Array.isArray(s) || !isStr(s[0]) || !isStr(s[1]) || !isNum(s[2]) || !isNum(s[3])) return null;
    const r: unknown = s[4];
    const reliability = Array.isArray(r) && r.length === 3 && r.every(isNum) ? { mtbfMin: r[0], mttrMin: r[1], scrapPct: r[2] } : undefined;
    stations.push({ id: s[0], name: s[1], cycleTimeSec: s[2], resources: s[3], ...(reliability ? { reliability } : {}) });
  }
  return {
    name: x.n,
    shiftMinutes: x.sh,
    breakMinutes: x.b,
    otherPlannedMinutes: x.o,
    demandUnits: x.d,
    cycleTimesIncludeAllowances: x.a === 1,
    stations,
  };
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function encodeScenario(s: SharedScenario): string {
  const wire: Wire = { v: VERSION, n: s.name, p: s.processChange, b: toWire(s.baseline), l: toWire(s.line) };
  return toBase64Url(JSON.stringify(wire));
}

export type DecodeResult = { ok: true; scenario: SharedScenario } | { ok: false; error: string };

export function decodeScenario(token: string): DecodeResult {
  let wire: Partial<Wire>;
  try {
    wire = JSON.parse(fromBase64Url(token));
  } catch {
    return { ok: false, error: 'This shared link is damaged or incomplete. Ask the sender to copy it again.' };
  }
  if (wire.v !== VERSION) return { ok: false, error: 'This shared link was made by a different version of TaktLens.' };
  const baseline = fromWire(wire.b);
  const line = fromWire(wire.l);
  if (!baseline || !line || !isStr(wire.n) || !isStr(wire.p)) {
    return { ok: false, error: 'This shared link is missing scenario data.' };
  }
  return { ok: true, scenario: { name: wire.n, processChange: wire.p, baseline, line } };
}

/** Build a full share URL from the current location. */
export function shareUrl(s: SharedScenario, base: string): string {
  return `${base.split('#')[0]}#${SHARE_PARAM}=${encodeScenario(s)}`;
}

/** Read a shared scenario token from a location hash like "#s=...". */
export function tokenFromHash(hash: string): string | null {
  const m = hash.match(new RegExp(`^#${SHARE_PARAM}=([A-Za-z0-9_-]+)$`));
  return m ? m[1] : null;
}
