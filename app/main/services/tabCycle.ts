/**
 * Tab-cycling and zoom-preset stepping decisions (roadmap item 36 seam
 * from index.ts): pure index arithmetic behind Ctrl+Tab / Ctrl+1…9 and
 * View ▸ Zoom In/Out, extracted so the wrap/clamp rules are unit-testable
 * without a window.
 */

/**
 * The next tab index when cycling: wraps at both ends, and refuses (undefined)
 * with fewer than two tabs or an unknown active index — the caller keeps the
 * current tab rather than jumping somewhere arbitrary.
 */
export function cycleTabIndex(activeIndex: number, dir: 1 | -1, count: number): number | undefined {
  if (count < 2 || activeIndex < 0 || activeIndex >= count) return undefined;
  return (activeIndex + dir + count) % count;
}

/** The tab index for Ctrl/Cmd+1…9 (0-based here): in range or undefined. */
export function tabIndexAt(index: number, count: number): number | undefined {
  return Number.isInteger(index) && index >= 0 && index < count ? index : undefined;
}

/**
 * The nearest preset index to `value` (first wins ties), so stepping is
 * stable even after a clamp moved the live value between presets. An empty
 * preset list has no neighbours — 0, and callers guard before stepping.
 */
export function nearestPresetIndex(presets: readonly number[], value: number): number {
  let i = 0;
  for (let k = 1; k < presets.length; k++) {
    if (Math.abs(presets[k] - value) < Math.abs(presets[i] - value)) i = k;
  }
  return i;
}

/** The stepped preset index: nearest current, then dir (+1 larger / -1 smaller), clamped to the ends. */
export function steppedPresetIndex(presets: readonly number[], value: number, dir: number): number {
  const i = nearestPresetIndex(presets, value);
  return Math.min(presets.length - 1, Math.max(0, i + dir));
}
