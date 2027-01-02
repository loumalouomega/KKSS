/**
 * Command palette (roadmap item *App-wide command palette*): the pure half.
 * Builds the searchable item list from plain data the main process supplies
 * (native menu walk, settings registry, open tabs, recents, examples, manual
 * pages) and describes each pick as a discriminated action the palette
 * service dispatches. Electron-free so it is unit-testable; the fuzzy ranking
 * itself lives in app/shared/fuzzyScore.ts (shared with the picker renderer).
 */
import type { Mode } from "../ipc";
import { helpPath, settingsHelpPath, SETTINGS_CATEGORY_HELP } from "./helpMap";
import type { SettingCategory } from "./settings/registry";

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

/** Example id → its tutorial page (examples without one fall back to the
 *  screen help). Paths are docs-site-relative, as showManual takes. */
export const EXAMPLE_HELP: Readonly<Record<string, string>> = {
  structural: "guide/tutorial-structural.html",
  eigen: "guide/tutorial-eigen.html",
  fluid: "guide/tutorial-fluid.html",
  rans: "guide/tutorial-rans.html",
  thermal: "guide/tutorial-thermal.html",
  "potential-flow": "guide/tutorial-potential-flow.html",
  "shallow-water": "guide/tutorial-shallow-water.html",
  fsi: "guide/tutorial-fsi.html",
  cosim: "guide/tutorial-cosimulation.html",
  "two-fluids": "guide/tutorial-two-fluids.html",
  "wind-tunnel": "guide/tutorial-wind-tunnel.html",
};

export interface PaletteHelpEnv {
  /** Settings category by entry id (the palette's own deps list). */
  settingsCategory?: (entryId: string) => string | undefined;
  /** Mode a recent file belongs to, by path. */
  recentMode?: (fsPath: string) => Mode | undefined;
  /** Mode of the catalogue the viewer rows came from, when listed. */
  viewerMode?: Mode;
  /** Manual path for the screen behind the palette (menu fallback). */
  screenHelp: string;
}

/**
 * F1-from-palette (roadmap item 12 remainder): the manual page explaining
 * one palette item. Manual items open themselves; settings jump to their
 * configuration section; viewer/tab/recent items land on their mode's page;
 * menu items and unmapped examples fall back to the focused screen's help.
 */
export function paletteHelpTarget(action: PaletteAction, env: PaletteHelpEnv): string {
  switch (action.kind) {
    case "manual": return action.path;
    case "settings": {
      const category = env.settingsCategory?.(action.entryId);
      return category && category in SETTINGS_CATEGORY_HELP
        ? settingsHelpPath(category as SettingCategory)
        : env.screenHelp;
    }
    case "viewer": return env.viewerMode ? helpPath(env.viewerMode) : env.screenHelp;
    case "tab": return helpPath(action.mode);
    case "recent": {
      const mode = env.recentMode?.(action.fsPath);
      return mode ? helpPath(mode) : env.screenHelp;
    }
    case "example": return EXAMPLE_HELP[action.id] ?? env.screenHelp;
    case "menu": return env.screenHelp;
  }
}

/** Manual pages by title — mirrors the VitePress sidebar in
 *  doc/.vitepress/config.ts (test/paletteCore.test.ts fails on drift).
 *  Paths are docs-site-relative (`guide/<page>.html`), as showManual takes. */
export const MANUAL_PAGES: readonly { title: string; path: string }[] = [
  { title: "Download", path: "download.html" },
  { title: "Getting Started", path: "guide/getting-started.html" },
  { title: "Project Hub and team setup", path: "guide/project-hub.html" },
  { title: "Code and research", path: "guide/studio.html" },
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
  { title: "Circular Pipe Flow", path: "guide/tutorial-pipe-flow.html" },
  { title: "Pipe Tee on Hexahedra", path: "guide/tutorial-pipe-tee.html" },
  { title: "Turbulent Obstacle Flow", path: "guide/tutorial-rans.html" },
  { title: "Conduction", path: "guide/tutorial-thermal.html" },
  { title: "Convective End", path: "guide/tutorial-thermal-convective.html" },
  { title: "Transient Wall Cooling", path: "guide/tutorial-wall-cooling.html" },
  { title: "Heat Generation", path: "guide/tutorial-thermal-generation.html" },
  { title: "NAFEMS Heat Benchmarks", path: "guide/tutorial-nafems.html" },
  { title: "NAFEMS Stress Benchmarks", path: "guide/tutorial-nafems-stress.html" },
  { title: "Cook’s Membrane", path: "guide/tutorial-cooks-membrane.html" },
  { title: "Spinning Disc Benchmark", path: "guide/tutorial-rotating-disc.html" },
  { title: "Large-Bend Cantilever", path: "guide/tutorial-large-bend.html" },
  { title: "Clamped Square Plate", path: "guide/tutorial-clamped-plate.html" },
  { title: "Pressurised Pipe", path: "guide/tutorial-pressurised-pipe.html" },
  { title: "Twisted Elliptical Bar", path: "guide/tutorial-elliptical-bar.html" },
  { title: "Buckling Column", path: "guide/tutorial-buckling-column.html" },
  { title: "Vibrating Bar Under Load", path: "guide/tutorial-loaded-bar.html" },
  { title: "Two Charged Spheres", path: "guide/tutorial-two-spheres.html" },
  { title: "Heated Wire", path: "guide/tutorial-heated-wire.html" },
  { title: "MBB Beam", path: "guide/tutorial-mbb-beam.html" },
  { title: "Stepped Shaft", path: "guide/tutorial-stepped-shaft.html" },
  { title: "Ball on a Plate", path: "guide/tutorial-ball-on-plate.html" },
  { title: "Plate with a Hole", path: "guide/tutorial-plate-hole.html" },
  { title: "Adaptive Refinement (L-Bracket)", path: "guide/tutorial-adaptive-l.html" },
  { title: "Shake-Table Sweep", path: "guide/tutorial-shake-table.html" },
  { title: "Natural Convection (Cavity)", path: "guide/tutorial-buoyancy-cavity.html" },
  { title: "Conjugate Heat Transfer (Channel)", path: "guide/tutorial-conjugate-channel.html" },
  { title: "Thermal Stress: Clamped Bar", path: "guide/tutorial-thermal-stress-clamped.html" },
  { title: "Thermal Stress: Free Expansion", path: "guide/tutorial-thermal-stress-free.html" },
  { title: "Bimetal Strip", path: "guide/tutorial-thermal-stress-bimetal.html" },
  { title: "Potential Flow", path: "guide/tutorial-potential-flow.html" },
  { title: "Shallow Water", path: "guide/tutorial-shallow-water.html" },
  { title: "FSI Coupling", path: "guide/tutorial-fsi.html" },
  { title: "FSI Interface Balance", path: "guide/tutorial-interface-balance.html" },
  { title: "CoSimulation Coupling", path: "guide/tutorial-cosimulation.html" },
  { title: "Virtual Wind Tunnel", path: "guide/tutorial-wind-tunnel.html" },
  { title: "Two-Fluid Dam Break", path: "guide/tutorial-two-fluids.html" },
  { title: "AI Simulation Walkthrough", path: "guide/tutorial-ai-simulation.html" },
  { title: "Worked Kratos Cases", path: "guide/tutorial-kratos-examples.html" },
  { title: "Kratos Example Downloads", path: "guide/kratos-upstream.html" },
  { title: "Assistant Extensions", path: "guide/assistant-extensions.html" },
  { title: "File Formats", path: "guide/file-formats.html" },
  { title: "Configuration", path: "guide/configuration.html" },
  { title: "Verification", path: "guide/verification.html" },
  { title: "Known Limitations", path: "guide/known-limitations.html" },
  { title: "Troubleshooting", path: "guide/troubleshooting.html" },
  { title: "Remote Sessions (SSH)", path: "guide/remote-sessions.html" },
  { title: "Architecture & Building", path: "guide/development.html" },
  { title: "Roadmap", path: "roadmap.html" },
  { title: "Web Deployment (Docker)", path: "guide/web-deployment.html" },
];
