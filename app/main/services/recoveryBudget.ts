/**
 * Crash-recovery loop budget (roadmap item 36 seam from index.ts): a view
 * that crashes more than MAX_VIEW_RECOVERIES times inside the window stops
 * auto-reloading and surfaces an error instead — a reproducible crash must
 * not loop forever. Pure: the caller owns the map and the clock.
 */

export const MAX_VIEW_RECOVERIES = 2;
export const RECOVERY_WINDOW_MS = 5 * 60_000;

export interface RecoveryRecord {
  count: number;
  last: number;
}

/** The count after recording a crash at `now` (windowed: an expired window restarts at 1). */
export function nextRecoveryCount(prev: RecoveryRecord | undefined, now: number, windowMs: number = RECOVERY_WINDOW_MS): number {
  return prev && now - prev.last < windowMs ? prev.count + 1 : 1;
}

/** Whether the budget is spent (auto-recovery must stop and say so). */
export function recoveryExhausted(count: number, max: number = MAX_VIEW_RECOVERIES): boolean {
  return count > max;
}
