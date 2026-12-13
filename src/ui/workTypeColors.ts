import type { WorkType } from '../engine/balance';

/** Fixed categorical slots for work types (blue, aqua, orange). Always paired with text labels. */
export const TYPE_FILL: Record<WorkType, string> = { VA: 'var(--series-1)', NNVA: 'var(--series-3)', NVA: 'var(--series-2)' };
