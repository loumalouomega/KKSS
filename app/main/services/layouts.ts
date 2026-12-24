/**
 * Named workspace layouts (View ▸ Layouts): which panels are open and how big
 * they are, and each viewer's pinned section and ribbon arrangement. Never
 * documents, paths or settings. Pure apart from the injected controls, so
 * index.ts only wires it.
 */
export const LAYOUT_PANELS = ["terminal", "chat", "jobs", "study", "project"] as const;
export type LayoutPanel = (typeof LAYOUT_PANELS)[number];
export const LAYOUT_NAMES = ["prepare", "review"] as const;
export type LayoutName = (typeof LAYOUT_NAMES)[number];

export interface Layout {
  open: Record<LayoutPanel, boolean>;
  terminalHeight?: number;
  sidebarWidth?: number;
  /** The viewers' own stored arrangement, by their storage key. */
  viewers?: Record<string, string>;
}

/** The only viewer storage a layout touches: pinned section and ribbon arrangement. */
export const VIEWER_KEY = /^viewer\.(panels\.[\w-]+\.pin|ribbon\.[\w-]+\.(version|favorites|hidden|hiddenParts|order|full))$/;

export function viewerEntries(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => VIEWER_KEY.test(e[0]) && typeof e[1] === "string" && e[1].length <= 10_000).sort(([a], [b]) => a.localeCompare(b)));
}

/** Any page on the app's origin shares the viewers' storage. */
export interface ViewerPage { executeJavaScript(code: string): Promise<unknown> }
export async function captureViewers(page: ViewerPage): Promise<Record<string, string>> {
  return viewerEntries(await page.executeJavaScript(`Object.fromEntries(Object.entries(localStorage))`));
}
export async function restoreViewers(page: ViewerPage, viewers: Record<string, string>): Promise<void> {
  await page.executeJavaScript(`(() => {
    const wanted = ${JSON.stringify(viewerEntries(viewers))}, ours = ${VIEWER_KEY};
    for (const key of Object.keys(localStorage)) if (ours.test(key) && !(key in wanted)) localStorage.removeItem(key);
    for (const [key, value] of Object.entries(wanted)) localStorage.setItem(key, value);
  })()`);
}

const panels = (...shown: LayoutPanel[]): Record<LayoutPanel, boolean> =>
  Object.fromEntries(LAYOUT_PANELS.map(p => [p, shown.includes(p)])) as Record<LayoutPanel, boolean>;

export const BUILTIN_LAYOUTS: Record<LayoutName, Layout> = {
  prepare: { open: panels("project") },
  review: { open: panels("study", "jobs") },
};

const size = (v: unknown): number | undefined => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 10_000 ? v : undefined;

/** The saved layout for a name, else the built-in one. `damaged` when a saved one had to be ignored. */
export function readLayout(stored: unknown, name: LayoutName): { layout: Layout; damaged: boolean } {
  const saved = (stored && typeof stored === "object" ? (stored as Record<string, unknown>)[name] : undefined) as Partial<Layout> | undefined;
  if (saved === undefined) return { layout: BUILTIN_LAYOUTS[name], damaged: stored !== undefined && (typeof stored !== "object" || !stored) };
  const open = saved?.open as Record<string, unknown> | undefined;
  if (!open || !LAYOUT_PANELS.every(p => typeof open[p] === "boolean")) return { layout: BUILTIN_LAYOUTS[name], damaged: true };
  const layout: Layout = { open: panels(...LAYOUT_PANELS.filter(p => open[p])) };
  const height = size(saved.terminalHeight), width = size(saved.sidebarWidth);
  if (height !== undefined) layout.terminalHeight = height;
  if (width !== undefined) layout.sidebarWidth = width;
  if (saved.viewers !== undefined) layout.viewers = viewerEntries(saved.viewers);
  return { layout, damaged: false };
}

export function captureLayout(isOpen: (p: LayoutPanel) => boolean, sizes: { terminalHeight: number; sidebarWidth: number }): Layout {
  return { open: panels(...LAYOUT_PANELS.filter(isOpen)), terminalHeight: sizes.terminalHeight, sidebarWidth: sizes.sidebarWidth };
}

export interface LayoutControls {
  isOpen(panel: LayoutPanel): boolean;
  toggle(panel: LayoutPanel): void;
  setSizes(sizes: { terminalHeight?: number; sidebarWidth?: number }): void;
}

/** Closes first, then opens, so the right-hand stack never evicts a panel the layout wants. */
export function applyLayout(layout: Layout, controls: LayoutControls): void {
  for (const p of LAYOUT_PANELS) if (!layout.open[p] && controls.isOpen(p)) controls.toggle(p);
  for (const p of LAYOUT_PANELS) if (layout.open[p] && !controls.isOpen(p)) controls.toggle(p);
  if (layout.terminalHeight !== undefined || layout.sidebarWidth !== undefined) controls.setSizes(layout);
}

/** The two menu actions, over whatever stores and shows things. */
export function layoutActions(deps: LayoutControls & {
  sizes(): { terminalHeight: number; sidebarWidth: number };
  read(): unknown;
  write(value: Record<string, unknown>): void;
  applied(damaged: boolean, viewers: boolean): void;
  saved(): void;
  viewerPage?(): ViewerPage | undefined;
}): { apply(name: LayoutName): void; save(name: LayoutName): void } {
  const store = (name: LayoutName, viewers: Record<string, string> | undefined) => {
    const stored = deps.read();
    const layout: Layout = { ...captureLayout(p => deps.isOpen(p), deps.sizes()), ...(viewers ? { viewers } : {}) };
    deps.write({ ...(stored && typeof stored === "object" ? stored as Record<string, unknown> : {}), [name]: layout });
    deps.saved();
  };
  return {
    apply(name) {
      const { layout, damaged } = readLayout(deps.read(), name);
      applyLayout(layout, deps);
      const page = layout.viewers && deps.viewerPage?.();
      if (page) void restoreViewers(page, layout.viewers!).then(() => deps.applied(damaged, true), () => deps.applied(damaged, false));
      else deps.applied(damaged, false);
    },
    save(name) {
      const page = deps.viewerPage?.();
      if (page) void captureViewers(page).then(viewers => store(name, viewers), () => store(name, undefined));
      else store(name, undefined);
    },
  };
}
