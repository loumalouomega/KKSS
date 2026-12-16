/**
 * The per-mode tab registry state machine (roadmap item 36 seam from
 * windows.ts): ids, order, the active tab per mode, and the visibility
 * predicate — extracted pure so the invariants are unit-testable without
 * Electron views. windows.ts owns the views and wiring; this owns lists.
 *
 * Invariants pinned here (all previously inline in MainWindow):
 * - tab ids are `${mode}-${n}` from one monotonic counter, never reused
 *   even after closes;
 * - closing the active tab leaves the mode with NO active tab (index.ts's
 *   ensureActiveTab creates a blank one) — it does not activate a sibling;
 * - activating an unknown tab id is a no-op;
 * - a tab is visible only on its own mode's screen while active.
 */
export interface TabLike {
  id: string;
}

export interface TabRegistryState<Tab extends TabLike, Mode extends string> {
  tabs: Record<Mode, Tab[]>;
  active: Record<Mode, string | undefined>;
  nextId: number;
}

export function createTabRegistryState<Tab extends TabLike, Mode extends string>(
  modes: readonly Mode[],
): TabRegistryState<Tab, Mode> {
  const tabs = {} as Record<Mode, Tab[]>;
  const active = {} as Record<Mode, string | undefined>;
  for (const mode of modes) {
    tabs[mode] = [];
    active[mode] = undefined;
  }
  return { tabs, active, nextId: 1 };
}

/** The tab with `id` in `mode`, if any. */
export function findTabIn<Tab extends TabLike, Mode extends string>(
  state: TabRegistryState<Tab, Mode>,
  mode: Mode,
  id: string,
): Tab | undefined {
  return state.tabs[mode].find((t) => t.id === id);
}

/**
 * Mint the next tab id (`${mode}-${n}`, monotonic), build the tab via
 * `make`, append it in creation order, and return it. Does not activate —
 * focusing stays the caller's explicit setActiveTab.
 */
export function mintTab<Tab extends TabLike, Mode extends string>(
  state: TabRegistryState<Tab, Mode>,
  mode: Mode,
  make: (id: string) => Tab,
): Tab {
  const tab = make(`${mode}-${state.nextId++}`);
  state.tabs[mode].push(tab);
  return tab;
}

/**
 * Remove a tab by id. Returns the removed tab plus whether it was the
 * active one (closing the active tab clears the mode's active id — no
 * sibling is auto-activated), or undefined when the id is unknown.
 */
export function closeTabFromRegistry<Tab extends TabLike, Mode extends string>(
  state: TabRegistryState<Tab, Mode>,
  mode: Mode,
  tabId: string,
): { tab: Tab; wasActive: boolean } | undefined {
  const idx = state.tabs[mode].findIndex((t) => t.id === tabId);
  if (idx < 0) return undefined;
  const [tab] = state.tabs[mode].splice(idx, 1);
  const wasActive = state.active[mode] === tabId;
  if (wasActive) state.active[mode] = undefined;
  return { tab, wasActive };
}

/** Activate a tab: unknown ids are a no-op (false); known ids become the mode's active tab. */
export function activateTab<Tab extends TabLike, Mode extends string>(
  state: TabRegistryState<Tab, Mode>,
  mode: Mode,
  tabId: string,
): boolean {
  if (!findTabIn(state, mode, tabId)) return false;
  state.active[mode] = tabId;
  return true;
}

/**
 * Move a tab to a new position (drag-to-reorder): the target index clamps
 * into range, unknown ids are a no-op. Order only — activation is untouched.
 */
export function moveTabInRegistry<Tab extends TabLike, Mode extends string>(
  state: TabRegistryState<Tab, Mode>,
  mode: Mode,
  tabId: string,
  toIndex: number,
): boolean {
  const tabs = state.tabs[mode];
  const from = tabs.findIndex((t) => t.id === tabId);
  if (from < 0 || !Number.isFinite(toIndex)) return false;
  const to = Math.max(0, Math.min(tabs.length - 1, Math.trunc(toIndex)));
  if (to === from) return true;
  const [tab] = tabs.splice(from, 1);
  tabs.splice(to, 0, tab);
  return true;
}

/** A tab is visible only while its own mode's screen is shown and it is that mode's active tab. */
export function isTabVisible(
  currentScreen: string,
  mode: string,
  tabId: string,
  activeId: string | undefined,
): boolean {
  return currentScreen === mode && tabId === activeId;
}
