/**
 * Command palette (roadmap item *App-wide command palette*): the pure half.
 * Builds the searchable item list from plain data the main process supplies
 * (native menu walk, settings registry, open tabs, recents, examples, manual
 * pages) and describes each pick as a discriminated action the palette
 * service dispatches. Electron-free so it is unit-testable; the fuzzy ranking
 * itself lives in app/shared/fuzzyScore.ts (shared with the picker renderer).
 */
import type { Mode } from "../ipc";

export type PaletteAction =
  | { kind: "menu"; path: string[] }
  | { kind: "settings"; entryId: string }
  | { kind: "tab"; mode: Mode; tabId: string }
  | { kind: "recent"; fsPath: string }
  | { kind: "example"; id: string }
  | { kind: "viewer"; commandId: string }
  | { kind: "manual"; path: string };

export interface PaletteItem {
  id: string;
  label: string;
  detail?: string;
  disabled?: boolean;
  action: PaletteAction;
}

/** Structural view of an Electron MenuItem — enough to walk getApplicationMenu(). */
export interface PaletteMenuNode {
  label?: string;
  /** Electron reports null when the item has no accelerator. */
  accelerator?: string | null;
  enabled?: boolean;
  type?: string;
  submenu?: { items: readonly PaletteMenuNode[] } | null;
}

export interface PaletteMenuEntry {
  /** Ancestor labels + own label (mnemonics stripped), root first. */
  path: string[];
  label: string;
  accelerator?: string;
  enabled: boolean;
}

const cleanLabel = (label: string): string => label.replace(/&/g, "").replace(/\s+/g, " ").trim();

/**
 * Walks a built native menu depth-first. Separators and label-less items are
 * dropped; disabled items are kept (flagged) so the palette can show them
 * with the reason their label already carries (menuAvailability.withReason).
 * Submenu parents themselves are not entries — their children carry the path.
 */
export function walkMenu(items: readonly PaletteMenuNode[]): PaletteMenuEntry[] {
  const out: PaletteMenuEntry[] = [];
  const walk = (nodes: readonly PaletteMenuNode[], prefix: string[]): void => {
    for (const item of nodes) {
      if (item.type === "separator") continue;
      const label = item.label ? cleanLabel(item.label) : "";
      if (item.submenu) {
        walk(item.submenu.items, label ? [...prefix, label] : prefix);
        continue;
      }
      if (!label) continue;
      out.push({
        path: [...prefix, label],
        label,
        ...(item.accelerator ? { accelerator: item.accelerator } : {}),
        enabled: item.enabled !== false,
      });
    }
  };
  walk(items, []);
  return out;
}

export interface PaletteSources {
  menu: readonly PaletteMenuEntry[];
  /** Settings rows with already-localized labels. */
  settings: readonly { id: string; label: string; category: string }[];
  tabs: readonly { mode: Mode; tabId: string; label: string; active: boolean }[];
  recents: readonly { fsPath: string; label: string }[];
  examples: readonly { id: string; label: string }[];
  /** Focused viewer's presentation commands (already allowlist-filtered by
   *  the caller via viewCommands.filterPresentationCommands). */
  viewer?: readonly { id: string; label: string; detail?: string; disabled?: boolean }[];
  manual?: readonly { title: string; path: string }[];
}

export function buildPaletteItems(sources: PaletteSources): PaletteItem[] {
  const items: PaletteItem[] = [];
  const push = (item: Omit<PaletteItem, "id">): void => {
    items.push({ ...item, id: `${item.action.kind}:${items.length}` });
  };
  for (const e of sources.menu) {
    const where = e.path.slice(0, -1).join(" › ");
    push({
      label: e.label,
      detail: [where, e.accelerator].filter(Boolean).join(" · ") || undefined,
      ...(e.enabled ? {} : { disabled: true }),
      action: { kind: "menu", path: e.path },
    });
  }
  for (const s of sources.settings) {
    push({ label: s.label, detail: s.category, action: { kind: "settings", entryId: s.id } });
  }
  for (const t of sources.tabs) {
    push({
      label: t.label,
      detail: t.mode === "cad" ? "Pre-Processing tab" : "Post-Processing tab",
      action: { kind: "tab", mode: t.mode, tabId: t.tabId },
    });
  }
  for (const r of sources.recents) {
    push({ label: r.label, detail: r.fsPath, action: { kind: "recent", fsPath: r.fsPath } });
  }
  for (const x of sources.examples) {
    push({ label: x.label, detail: "Example", action: { kind: "example", id: x.id } });
  }
  for (const v of sources.viewer ?? []) {
    push({
      label: v.label,
      ...(v.detail ? { detail: v.detail } : {}),
      ...(v.disabled ? { disabled: true } : {}),
      action: { kind: "viewer", commandId: v.id },
    });
  }
  for (const m of sources.manual ?? MANUAL_PAGES) {
    push({ label: m.title, detail: "Manual", action: { kind: "manual", path: m.path } });
  }
  return items;
}

/** Manual pages by title — mirrors the VitePress sidebar in
 *  doc/.vitepress/config.ts (test/paletteCore.test.ts fails on drift).
 *  Paths are docs-site-relative (`guide/<page>.html`), as showManual takes. */
export const MANUAL_PAGES: readonly { title: string; path: string }[] = [
  { title: "Download", path: "download.html" },
  { title: "Getting Started", path: "guide/getting-started.html" },
  { title: "Pre-Processing (CAD) Mode", path: "guide/cad-mode.html" },
  { title: "Post-Processing (Mesh) Mode", path: "guide/mesh-mode.html" },
  { title: "Mesh to CAD (Fit to CAD)", path: "guide/tutorial-mesh-to-cad.html" },
  { title: "OpenSCAD, with No Install", path: "guide/tutorial-openscad.html" },
  { title: "Kratos Problemtypes", path: "guide/problemtypes.html" },
  { title: "Which Problemtype for Which Problem", path: "guide/choosing-a-problemtype.html" },
  { title: "Coming from GiD", path: "guide/from-gid.html" },
  { title: "Coming from ParaView", path: "guide/from-paraview.html" },
  { title: "Coming from Salome", path: "guide/from-salome.html" },
  { title: "Scientific Plots & FEM Analysis", path: "guide/scientific-plots.html" },
  { title: "Overview", path: "guide/tutorial-geometry-to-results.html" },
  { title: "Reading a Kratos Result", path: "guide/tutorial-reading-results.html" },
  { title: "Structural Cantilever", path: "guide/tutorial-structural.html" },
  { title: "Cantilever Eigenmodes", path: "guide/tutorial-eigen.html" },
  { title: "Fluid Channel", path: "guide/tutorial-fluid.html" },
  { title: "Turbulent Obstacle Flow", path: "guide/tutorial-rans.html" },
  { title: "Conduction", path: "guide/tutorial-thermal.html" },
  { title: "Convective End", path: "guide/tutorial-thermal-convective.html" },
  { title: "Heat Generation", path: "guide/tutorial-thermal-generation.html" },
  { title: "Plate with a Hole", path: "guide/tutorial-plate-hole.html" },
  { title: "Adaptive Refinement (L-Bracket)", path: "guide/tutorial-adaptive-l.html" },
  { title: "Shake-Table Sweep", path: "guide/tutorial-shake-table.html" },
  { title: "Thermal Stress: Clamped Bar", path: "guide/tutorial-thermal-stress-clamped.html" },
  { title: "Thermal Stress: Free Expansion", path: "guide/tutorial-thermal-stress-free.html" },
  { title: "Bimetal Strip", path: "guide/tutorial-thermal-stress-bimetal.html" },
  { title: "Potential Flow", path: "guide/tutorial-potential-flow.html" },
  { title: "Shallow Water", path: "guide/tutorial-shallow-water.html" },
  { title: "FSI Coupling", path: "guide/tutorial-fsi.html" },
  { title: "CoSimulation Coupling", path: "guide/tutorial-cosimulation.html" },
  { title: "Virtual Wind Tunnel", path: "guide/tutorial-wind-tunnel.html" },
  { title: "Two-Fluid Dam Break", path: "guide/tutorial-two-fluids.html" },
  { title: "AI Simulation Walkthrough", path: "guide/tutorial-ai-simulation.html" },
  { title: "Worked Kratos Cases", path: "guide/tutorial-kratos-examples.html" },
  { title: "Assistant Extensions", path: "guide/assistant-extensions.html" },
  { title: "File Formats", path: "guide/file-formats.html" },
  { title: "Configuration", path: "guide/configuration.html" },
  { title: "Verification", path: "guide/verification.html" },
  { title: "Known Limitations", path: "guide/known-limitations.html" },
  { title: "Troubleshooting", path: "guide/troubleshooting.html" },
  { title: "Remote Sessions (SSH)", path: "guide/remote-sessions.html" },
  { title: "Architecture & Building", path: "guide/development.html" },
  { title: "Web Deployment (Docker)", path: "guide/web-deployment.html" },
];
