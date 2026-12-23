/**
 * Named workspace layouts (View ▸ Layouts): which panels are open and how big
 * they are. Never documents, paths or settings. Pure apart from the injected
 * panel controls, so index.ts only wires it.
 */
export const LAYOUT_PANELS = ["terminal", "chat", "jobs", "study", "project"] as const;
export type LayoutPanel = (typeof LAYOUT_PANELS)[number];
export const LAYOUT_NAMES = ["prepare", "review"] as const;
export type LayoutName = (typeof LAYOUT_NAMES)[number];

export interface Layout {
  open: Record<LayoutPanel, boolean>;
  terminalHeight?: number;
  sidebarWidth?: number;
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
  applied(damaged: boolean): void;
  saved(): void;
}): { apply(name: LayoutName): void; save(name: LayoutName): void } {
  return {
    apply(name) {
      const { layout, damaged } = readLayout(deps.read(), name);
      applyLayout(layout, deps);
      deps.applied(damaged);
    },
    save(name) {
      const stored = deps.read();
      deps.write({ ...(stored && typeof stored === "object" ? stored as Record<string, unknown> : {}), [name]: captureLayout(p => deps.isOpen(p), deps.sizes()) });
      deps.saved();
    },
  };
}
