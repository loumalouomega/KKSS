import { COLOR_SCHEMES } from "../../../shared/colorSchemes";
import { t } from "../../../shared/i18n";
/**
 * The settings registry — the single source of truth for every user setting
 * the Settings page shows, the vscode shim's `getConfiguration` serves, and the
 * native menu's quick toggles read.
 *
 * Pure (no Electron, no stateStore): entries are plain data, so the page can be
 * sent the whole schema over IPC, and test/settingsRegistry.test.ts can pin it
 * against both submodules' `contributes.configuration` — every property there
 * must be either an entry here with a `vscode` mapping or listed in
 * NOT_APPLICABLE with its reason. A submodule bump that adds a setting fails
 * that test until KKSS decides what to do with it, the toolPolicy.ts precedent.
 *
 * `storeKey` is the stateStore key. Settings that predate this module keep
 * their original key (cadUpAxis, sceneTheme, meshSummaryThresholdMb, …) so no
 * stored preference is lost. New mesh-backed keys are namespaced `kratos.*`:
 * mesh's globalState maps unprefixed onto the same store (meshHost.ts), and
 * none of its keys use that prefix.
 */

export type SettingType =
  | "boolean"
  | "enum"
  | "string"
  | "number"
  | "color"
  | "path"
  | "stringList"
  | "stringMap"
  | "secret"
  | "action";

/** When a change takes effect — shown next to the control. */
export type SettingApplies = "live" | "nextOpen" | "nextRun" | "nextShell" | "nextStart";

export type SettingCategory =
  | "Appearance"
  | "General"
  | "CAD Viewer"
  | "Mesh Viewer"
  | "Kratos"
  | "Text Editor"
  | "Terminal"
  | "LLM Assistant"
  | "MCP Server"
  | "Cloud Accounts"
  | "Remote"
  | "Advanced";

export const CATEGORIES: readonly SettingCategory[] = [
  "Appearance",
  "General",
  "CAD Viewer",
  "Mesh Viewer",
  "Kratos",
  "Text Editor",
  "Terminal",
  "LLM Assistant",
  "MCP Server",
  "Cloud Accounts",
  "Remote",
  "Advanced",
];

export type SettingValue = boolean | number | string | string[] | Record<string, string>;

export interface SettingAction {
  id: string;
  label: string;
  /** Rendered as the primary (filled) button. */
  primary?: boolean;
}

export interface SettingEntry {
  /** VS Code-style dotted id — shown on the page and matched by search. */
  id: string;
  label: string;
  category: SettingCategory;
  type: SettingType;
  description: string;
  /** stateStore key (or secrets.ts key for `secret`). Absent for `action`. */
  storeKey?: string;
  default?: SettingValue;
  enum?: ReadonlyArray<string | number>;
  enumLabels?: readonly string[];
  min?: number;
  max?: number;
  integer?: boolean;
  /** `path` only: what the Browse… button picks. */
  pathKind?: "file" | "folder";
  placeholder?: string;
  applies?: SettingApplies;
  /** Buttons on the row, dispatched to main as `action {id, action}`. */
  actions?: readonly SettingAction[];
  /** The `workspace.getConfiguration(section).get(key)` this entry answers. */
  vscode?: { section: string; key: string };
}

/**
 * Contributed configuration properties KKSS deliberately does not surface.
 * test/settingsRegistry.test.ts requires every other property of both
 * submodules' package.json to have a registry entry.
 */
export const NOT_APPLICABLE: Readonly<Record<string, string>> = {
  "cadPreview.ribbon":
    "Upstream default flipped to off in 3.46.0; KKSS keeps the ribbon on by default through its own `cadRibbon` row. The shim serves viewer defaults from the store, never from a mapped setting.",
  "kratos.showWhatsNew":
    "Read only by mesh's activate(), which KKSS never calls; KKSS's own What's New toggle is general.showWhatsNew.",
  "kratos.preview.autoSave":
    "Only relevant with VS Code's files.autoSave on; KKSS has no auto-save loop, so no automatic save is ever attempted.",
  "kratos.preview.ribbon":
    "VS Code's default is off; KKSS owns the default (on) through its own `meshRibbon` row, injected into the page as data-ribbon by app/main/mesh/rendererPage.ts.",
};

/** Terminal shell choices for this platform. `""` = platform default. */
function shellChoices(platform: string): { values: string[]; labels: string[] } {
  return platform === "win32"
    ? { values: ["", "cmd.exe"], labels: [t("PowerShell (default)"), t("Command Prompt")] }
    : { values: ["", "/bin/bash", "/bin/zsh"], labels: [t("System default ($SHELL)"), "bash", "zsh"] };
}

/** UI themes: the resolved kinds are VS Code's own body classes (uiTheme.ts). */
export const UI_THEMES = ["system", "dark", "light", "hcDark", "hcLight"] as const;
export type UiThemeSetting = (typeof UI_THEMES)[number];

/** Must match windows.ts's ZOOM_PRESETS (pinned by the registry test). */
export const ZOOM_CHOICES = [0.75, 0.9, 1, 1.1, 1.25, 1.5] as const;

export const CLOUD_PROVIDERS = [
  { id: "gdrive", label: t("Google Drive") },
  { id: "dropbox", label: t("Dropbox") },
  { id: "onedrive", label: t("OneDrive") },
] as const;

export function buildRegistry(platform: string = process.platform): SettingEntry[] {
  const shells = shellChoices(platform);
  const entries: SettingEntry[] = [
    {
      id: "general.language", label: t("Language"), category: "General", type: "enum",
      storeKey: "uiLanguage", default: "en", enum: ["en", "es"], enumLabels: ["English", "Español"],
      applies: "nextStart", description: t("Language of the KKSS interface. Restart KKSS to apply. Embedded viewers keep their own language."),
    },
    // ---- Appearance ---------------------------------------------------------
    {
      id: "appearance.uiTheme",
      label: t("UI Theme"),
      category: "Appearance",
      type: "enum",
      storeKey: "uiTheme",
      default: "system",
      enum: UI_THEMES,
      enumLabels: [t("Follow system"), t("Dark"), t("Light"), t("High contrast (dark)"), t("High contrast (light)")],
      applies: "live",
      description:
        t("Colour theme of the whole application — menus, panels, both viewers' chrome and both 3D scenes (the mesh scene when its 3D Scene Theme is Auto)."),
    },
    {
      id: "appearance.colorScheme",
      label: t("Interface color scheme"),
      category: "Appearance",
      type: "enum",
      storeKey: "uiColorScheme",
      default: "ocean",
      enum: COLOR_SCHEMES,
      enumLabels: [t("Ocean"), t("Jade"), t("Violet"), t("Copper"), t("Graphite"), t("Custom"), t("Classic")],
      applies: "live",
      description: t("Applies to panels and controls in both viewers. Classic restores the original colors. High contrast takes priority."),
    },
    {
      id: "appearance.accentColor",
      label: t("Custom accent"),
      category: "Appearance",
      type: "color",
      storeKey: "uiAccentColor",
      default: "#1565c8",
      applies: "live",
      description: t("Choose Custom as the interface color scheme to use this accent."),
    },
    {
      id: "appearance.sceneTheme",
      label: t("3D Scene Theme"),
      category: "Appearance",
      type: "enum",
      storeKey: "sceneTheme",
      default: "auto",
      enum: ["auto", "dark", "light", "scientific"],
      enumLabels: [t("Auto (follow UI theme)"), t("Dark"), t("Light"), t("Scientific")],
      applies: "nextOpen",
      description: t("Background and palette of the mesh viewer's 3D scene. Shared with the mesh viewer's own theme toggle."),
    },
    {
      id: "appearance.fontFamily",
      label: t("UI Font Family"),
      category: "Appearance",
      type: "string",
      storeKey: "uiFontFamily",
      default: "",
      placeholder: t("System UI font"),
      applies: "live",
      description: t("CSS font-family for the application chrome. Empty uses the system UI font."),
    },
    {
      id: "appearance.fontSize",
      label: t("UI Font Size"),
      category: "Appearance",
      type: "number",
      storeKey: "uiFontSize",
      default: 13,
      min: 10,
      max: 20,
      integer: true,
      applies: "live",
      description: t("Base font size (px) for the application chrome and both viewers' panels."),
    },
    {
      id: "appearance.zoom",
      label: t("Interface Scale"),
      category: "Appearance",
      type: "enum",
      storeKey: "uiZoom",
      default: 1,
      enum: ZOOM_CHOICES,
      enumLabels: ZOOM_CHOICES.map((z) => `${Math.round(z * 100)}%`),
      applies: "live",
      description: t("Zoom factor applied to every view, chrome included (View ▸ Zoom In/Out)."),
    },

    // ---- General ------------------------------------------------------------
    {
      id: "general.projectRoot",
      label: t("Project Folder"),
      category: "General",
      type: "action",
      storeKey: "projectRoot",
      actions: [
        { id: "choose", label: t("Choose…") },
        { id: "clear", label: t("Clear") },
      ],
      description:
        t("Default folder for the terminal, file dialogs and the assistant (File ▸ Open Folder…). It is a default, never a restriction."),
    },
    {
      id: "general.restoreSession",
      label: t("Restore Last Session"),
      category: "General",
      type: "boolean",
      storeKey: "restoreSession",
      default: true,
      applies: "nextStart",
      description: t("Reopen the previous run's documents, screen and panels at launch."),
    },
    {
      id: "general.osNotifications",
      label: t("Desktop Notifications"),
      category: "General",
      type: "boolean",
      storeKey: "osNotifications",
      default: true,
      applies: "live",
      description: t("Show an operating-system notification when a queue plan or a Kratos job finishes while the window is not focused. Nothing is transmitted."),
    },
    {
      id: "general.showWhatsNew",
      label: t("Show What's New After Updates"),
      category: "General",
      type: "boolean",
      storeKey: "showWhatsNew",
      default: true,
      applies: "nextStart",
      description: t("Show the release notes the first time a new version starts. Help ▸ What's New… always works."),
    },
    {
      id: "general.updateChannel",
      label: t("Update Channel"),
      category: "General",
      type: "enum",
      storeKey: "updateChannel",
      default: "stable",
      enum: ["stable", "prerelease"],
      enumLabels: [t("Stable releases"), t("Include prereleases")],
      applies: "live",
      description: t("Which releases Help ▸ About KKSS offers to install."),
    },
    {
      id: "files.autoReloadClean",
      label: t("Auto-reload clean tabs on external change"),
      category: "General",
      type: "boolean",
      storeKey: "filesAutoReloadClean",
      default: false,
      applies: "live",
      description: t("Reload open CAD and mesh tabs automatically when their file changes on disk and the tab has no unsaved edits."),
    },

    // ---- CAD Viewer (cadPreview.*) -------------------------------------------
    {
      id: "cadPreview.background",
      label: t("Background"),
      category: "CAD Viewer",
      type: "color",
      storeKey: "cadBackground",
      default: "#1e1e1e",
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "background" },
      description: t("Default 3D view background for newly opened models. The viewer's Appearance swatch still overrides it per session."),
    },
    {
      id: "cadPreview.upAxis",
      label: t("Up Axis"),
      category: "General",
      type: "enum",
      storeKey: "cadUpAxis",
      default: "y",
      enum: ["y", "z"],
      enumLabels: [t("Y up"), t("Z up")],
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "upAxis" },
      description: t("Default up-axis orientation for newly opened models."),
    },
    {
      id: "cadPreview.showGridAndAxesOnOpen",
      label: t("Show Grid & Axes on Open"),
      category: "CAD Viewer",
      type: "boolean",
      storeKey: "cadShowGridAndAxesOnOpen",
      default: true,
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "showGridAndAxesOnOpen" },
      description: t("Show the ground grid and axes helper when a model is opened."),
    },
    {
      id: "cadPreview.defaultMeshSizePreset",
      label: t("Default Mesh Size"),
      category: "CAD Viewer",
      type: "enum",
      storeKey: "cadDefaultMeshSizePreset",
      default: "medium",
      enum: ["coarse", "medium", "fine"],
      enumLabels: [t("Coarse"), t("Medium"), t("Fine")],
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "defaultMeshSizePreset" },
      description: t("FE mesh element-size preset seeded for models with no saved .mesh.json sidecar."),
    },
    {
      // One preset for both viewers (roadmap item 19): cad reads it through
      // the vscode mapping below; mesh previews receive the same value over
      // their embedder setNavPreset message (meshHost.applyNavPreset).
      id: "cadPreview.navigationPreset",
      label: t("Navigation Preset"),
      category: "General",
      type: "enum",
      storeKey: "cadNavigationPreset",
      default: "default",
      enum: ["default", "fusion", "touchpad"],
      enumLabels: [t("Default"), t("Fusion"), t("Touchpad")],
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "navigationPreset" },
      description: t("How the mouse and trackpad navigate both 3D views, CAD and mesh alike. Default: left-drag orbits, middle-drag zooms, right-drag pans. Fusion: middle-drag pans, Shift+middle-drag orbits, the left button stays free for selection. Touchpad: left-drag orbits, a two-finger scroll pans, a pinch zooms (a physical mouse wheel pans too). Otherwise the wheel zooms. CAD applies it on the next open; open mesh previews switch immediately."),
    },
    {
      // No `vscode` mapping on purpose: cad 3.46.0 flipped the upstream
      // default to off, while KKSS keeps it on; the registry test requires
      // mapped defaults to agree (the kratos.preview.ribbon precedent).
      id: "cadPreview.ribbon",
      label: t("Ribbon (Pre-Processing)"),
      category: "CAD Viewer",
      type: "boolean",
      storeKey: "cadRibbon",
      default: true,
      applies: "nextOpen",
      description: t("Show the ribbon (the tabbed command strip under the toolbar) when a model opens. Hiding or showing it in a model is remembered with that model and wins over this setting."),
    },
    {
      id: "cadPreview.ribbonCommands",
      label: t("Ribbon Commands (Pre-Processing)"),
      category: "CAD Viewer",
      type: "enum",
      storeKey: "cadRibbonCommands",
      default: "essential",
      enum: ["essential", "full"],
      enumLabels: [t("Everyday commands"), t("Every command")],
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "ribbonCommands" },
      description: t("Which commands the ribbon shows as buttons. With Everyday commands, the name of each section opens the rest, and any of them can be pinned. The ribbon's Customize window can override this."),
    },
    {
      id: "cadPreview.singleKeyCommands",
      label: t("Single-Key Commands"),
      category: "CAD Viewer",
      type: "boolean",
      storeKey: "cadSingleKeyCommands",
      default: false,
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "singleKeyCommands" },
      description: t("Single-letter command keys in the viewer: E Extrude, R Revolve, F Fillet, C Chamfer, H Hole, M Move, S Shell, P Linear Pattern, Q Measure, and Shift+R to repeat the last command. Off by default; they never fire in a text field. Ctrl+K opens the command search regardless."),
    },
    {
      id: "cadPreview.keymap",
      label: t("Single-Key Shortcut Overrides"),
      category: "CAD Viewer",
      type: "stringMap",
      storeKey: "cadKeymap",
      default: {},
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "keymap" },
      description: t("Overrides for the viewer's single-key shortcuts: a command id (such as extrude, fillet or measure-toggle) as the name and one character as the value, or an empty value to unbind it. The keyboard shortcuts sheet (?) reports unknown ids and duplicate keys."),
    },
    {
      id: "cadPreview.showStepColors",
      label: t("Show STEP Face Colours"),
      category: "CAD Viewer",
      type: "boolean",
      storeKey: "cadShowStepColors",
      default: true,
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "showStepColors" },
      description: t("Show the per-face colours a STEP file carries. Display-only and lowest priority: a Part colour always wins, and nothing is written to the file or a sidecar. Only an unedited document shows them, because a topology-changing edit renumbers faces. Takes effect when a document is (re)loaded."),
    },
    {
      id: "cadPreview.detailEdgeAreaRatio",
      label: t("Detail Edge Area Ratio"),
      category: "CAD Viewer",
      type: "number",
      storeKey: "cadDetailEdgeAreaRatio",
      default: 0.01,
      min: 0,
      max: 1,
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "detailEdgeAreaRatio" },
      description: t("Area-ratio threshold for View > Hide detail edges: a straight edge between two small faces is classified as detail when the smaller adjacent face's area divided by the model bounding-box diagonal squared is below this value, and both adjacent faces' bounding-box diagonals are at most 10% of the model diagonal. 0 disables detail flagging. Re-read on the next load/edit."),
    },
    {
      id: "cadPreview.tessellationQuality",
      label: t("Tessellation Quality"),
      category: "CAD Viewer",
      type: "enum",
      storeKey: "cadTessellationQuality",
      default: "standard",
      enum: ["draft", "standard", "fine"],
      enumLabels: [t("Draft (fastest)"), t("Standard"), t("Fine (most detail)")],
      applies: "nextRun",
      vscode: { section: "cadPreview", key: "tessellationQuality" },
      description: t("B-rep tessellation for STEP/IGES/BREP. Re-read on every edit or reopen. Does not affect FE meshing."),
    },
    {
      id: "cadPreview.openscadBinary",
      label: t("OpenSCAD Binary"),
      category: "CAD Viewer",
      type: "path",
      pathKind: "file",
      storeKey: "cadOpenscadBinary",
      default: "openscad",
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "openscadBinary" },
      description: t("Fallback executable for .scad to .csg conversion when the bundled OpenSCAD build declines a model (import()/surface(), a missing include, over the staging caps). A bare name is looked up on PATH."),
    },
    {
      id: "cadPreview.openscadBackend",
      label: t("OpenSCAD Backend"),
      category: "CAD Viewer",
      type: "enum",
      storeKey: "cadOpenscadBackend",
      default: "auto",
      enum: ["auto", "cgal", "manifold"],
      enumLabels: [t("Auto (no flag)"), t("CGAL"), t("Manifold (2025+)")],
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "openscadBackend" },
      description: t("Geometry engine OpenSCAD evaluates .scad sources with. Auto passes no flag (Manifold in the bundled build). Manifold needs a recent OpenSCAD for the binary fallback."),
    },
    {
      id: "cadPreview.openscadLibraryPaths",
      label: t("OpenSCAD Library Folders"),
      category: "CAD Viewer",
      type: "stringList",
      storeKey: "cadOpenscadLibraryPaths",
      default: [],
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "openscadLibraryPaths" },
      description: t("Extra OpenSCAD library folders prepended to OPENSCADPATH for the conversion only. Absolute paths."),
    },
    {
      id: "cadPreview.frameProfileLibraryPaths",
      label: t("Frame Profile Library Files"),
      category: "CAD Viewer",
      type: "stringList",
      storeKey: "cadFrameProfileLibraryPaths",
      default: [],
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "frameProfileLibraryPaths" },
      description: t("Extra frame-profile library JSON or FreeCAD CSV files merged over the bundled starter table for the Frame form's Profile select. Paths may be absolute or relative to the model folder; later files win same-name collisions and unreadable or empty files warn and are skipped. Read when a viewer opens."),
    },
    {
      id: "cadPreview.kernelTimeoutMinutes",
      label: t("Kernel Job Timeout (minutes)"),
      category: "CAD Viewer",
      type: "number",
      storeKey: "cadKernelTimeoutMinutes",
      default: 5,
      min: 0.1,
      max: 120,
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "kernelTimeoutMinutes" },
      description: t("Maximum time for a single CAD kernel job before its worker is restarted. Applies to newly opened models."),
    },
    {
      // cad 4.0.0. The interactive viewer reads this itself; the value here is
      // also the one the assistant's cad MCP child gets as its env twin,
      // CAD_PREVIEW_KERNEL_MEMORY_LIMIT_MB (mcpManager's resolveEnv).
      id: "cadPreview.kernelMemoryLimitPercent",
      label: t("Kernel Memory Ceiling (% of RAM)"),
      category: "CAD Viewer",
      type: "number",
      storeKey: "cadKernelMemoryLimitPercent",
      default: 0,
      min: 0,
      max: 90,
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "kernelMemoryLimitPercent" },
      description: t(
        "Memory ceiling for the CAD kernel worker as a percentage of total system memory; 0 is off. A job whose worker exceeds it is killed with a kernel-memory error. The WASM kernels idle near 1.3 GB, so very small values kill ordinary jobs. Linux only; applies to newly opened models."
      ),
    },
    {
      // cad 4.9.x. The interactive host runs sweeps on its own compute worker;
      // the value is the env twin CAD_PREVIEW_PARALLEL_JOBS for the assistant's cad child.
      id: "cadPreview.parallelJobs",
      label: t("Parallel Kernel Jobs"),
      category: "CAD Viewer",
      type: "number",
      storeKey: "cadParallelJobs",
      default: 0,
      min: 0,
      max: 4,
      applies: "nextOpen",
      vscode: { section: "cadPreview", key: "parallelJobs" },
      description: t(
        "How many files of a batch export, or sizes of a mesh refinement sweep, may run at the same time in the assistant's CAD server. 0 is automatic, 1 is one at a time. Each extra job runs in its own kernel process and needs its own memory."
      ),
    },

    // ---- Mesh Viewer (kratos.preview / flowgraph) -----------------------------
    {
      id: "kratos.preview.summaryThresholdMb",
      label: t("Large-Mesh Summary Threshold (MB)"),
      category: "Mesh Viewer",
      type: "number",
      storeKey: "meshSummaryThresholdMb",
      default: 250,
      min: 0,
      applies: "nextOpen",
      vscode: { section: "kratos", key: "preview.summaryThresholdMb" },
      description:
        t("Meshes above this size open as a header summary (counts, blocks, fields) with an “Open full mesh anyway” button. 0 always loads in full."),
    },
    {
      id: "kratos.preview.frameCacheMb",
      label: t("Timeline Frame Cache (MB)"),
      category: "Mesh Viewer",
      type: "number",
      storeKey: "meshFrameCacheMb",
      default: 256,
      min: 0,
      applies: "live",
      vscode: { section: "kratos", key: "preview.frameCacheMb" },
      description:
        t("Memory budget for keeping recently viewed timeline frames parsed, so moving back and forth through a time series does not reread files. 0 turns the cache off."),
    },
    {
      id: "kratos.preview.renderer",
      label: t("3D Renderer"),
      category: "Mesh Viewer",
      type: "enum",
      storeKey: "kratos.preview.renderer",
      default: "vtkwasm",
      enum: ["vtkwasm", "vtkjs"],
      enumLabels: [t("VTK-wasm (default)"), t("vtk.js (legacy)")],
      applies: "nextOpen",
      vscode: { section: "kratos", key: "preview.renderer" },
      description: t(
        "Rendering backend for mesh previews. VTK-wasm is the default: VTK's own C++ renderer compiled to WebAssembly, shipped with the app (no download at runtime). vtk.js is retained as a legacy fallback. Applies to previews opened after the change; if VTK-wasm cannot start, the preview falls back to vtk.js automatically and says why."
      ),
    },
    {
      // No `vscode` mapping on purpose: the extension's own default is off,
      // KKSS's is on, and the registry test requires mapped defaults to agree.
      id: "meshViewer.ribbon",
      label: t("Ribbon (Post-Processing)"),
      category: "Mesh Viewer",
      type: "boolean",
      storeKey: "meshRibbon",
      default: true,
      applies: "nextOpen",
      description: t("Show the ribbon of common view, result, inspection and mesh actions under the Post-Processing menu bar. A choice made inside a document is remembered with it. Applies to previews opened after the change."),
    },
    {
      id: "kratos.preview.ribbonCommands",
      label: t("Ribbon Commands (Post-Processing)"),
      category: "Mesh Viewer",
      type: "enum",
      storeKey: "meshRibbonCommands",
      default: "essential",
      enum: ["essential", "full"],
      enumLabels: [t("Everyday commands"), t("Every command")],
      applies: "nextOpen",
      vscode: { section: "kratos.preview", key: "ribbonCommands" },
      description: t("Which commands the ribbon shows as buttons. With Everyday commands, the name of each section opens the rest, and any of them can be pinned. The ribbon's Customize window can override this."),
    },
    {
      id: "kratos.plots.persistentCache",
      label: t("Plot Extraction Cache"),
      category: "Mesh Viewer",
      type: "boolean",
      storeKey: "kratos.plots.persistentCache",
      default: false,
      applies: "live",
      vscode: { section: "kratos.plots", key: "persistentCache" },
      description: t(
        "Keep a bounded on-disk cache of disk-backed plot extractions under the app's mesh storage, so reopening a plot after a restart does not reread its files. An entry is reused only while the source, its companions and its timeline are unchanged. Live-mesh snapshots are never cached. Off by default."
      ),
    },
    {
      id: "kratos.export.provenance",
      label: t("Mesh Export Provenance"),
      category: "Mesh Viewer",
      type: "enum",
      storeKey: "kratos.export.provenance",
      default: "auto",
      enum: ["auto", "sidecar", "none"],
      enumLabels: [t("Automatic"), t("Write a full sidecar report"), t("Do not record provenance")],
      applies: "live",
      vscode: { section: "kratos.export", key: "provenance" },
      description: t("Embed provenance in supported native comments and meshio++ headers. Sidecar also writes a .kratosexport.json report (one per series); problem archives keep their record inside the ZIP. None adds no new provenance; reports remain available."),
    },
    {
      id: "kratos.flowgraph.splitOrientation",
      label: t("Flowgraph Split"),
      category: "Mesh Viewer",
      type: "enum",
      storeKey: "kratos.flowgraph.splitOrientation",
      default: "horizontal",
      enum: ["horizontal", "vertical"],
      enumLabels: [t("Below the 3D view"), t("Beside the 3D view")],
      applies: "nextOpen",
      vscode: { section: "kratos.flowgraph", key: "splitOrientation" },
      description: t("Where the Flowgraph problemtype's node editor opens relative to the 3D view."),
    },

    // ---- Kratos -------------------------------------------------------------
    {
      id: "kratos.threads", label: t("Solver Threads"), category: "Kratos", type: "number",
      storeKey: "kratos.threads", default: 0, min: 0, integer: true, applies: "nextRun",
      description: t("0 selects Auto (available CPUs minus one, minimum one). Queued previews freeze the allocation; changing it requires a new preview."),
    },
    {
      id: "kratos.mpiRanks", label: t("MPI Ranks"), category: "Kratos", type: "number",
      storeKey: "kratos.mpiRanks", default: 0, min: 0, integer: true, applies: "nextRun",
      description: t("0 runs guided solves with OpenMP threads. A positive count launches the solve under MPI with that many ranks on one node; Solver Threads then means threads per rank (Auto uses 1). Needs an MPI launcher and an MPI-enabled Kratos build; queued previews freeze the allocation and refuse when MPI is unavailable."),
    },
    {
      id: "kratos.pythonPath",
      label: t("Python Interpreter"),
      category: "Kratos",
      type: "path",
      pathKind: "file",
      storeKey: "kratos.pythonPath",
      default: "",
      placeholder: platform === "win32" ? t("python") : t("python3"),
      applies: "nextRun",
      vscode: { section: "kratos", key: "pythonPath" },
      description: t("Python used to run `python MainKratos.py` for a problemtype case. Empty uses python3 (python on Windows)."),
    },
    {
      // mesh 6.0.0. Probed, never driven: mesh_capabilities reports what this
      // interpreter can import (classic meshio, meshioplusplus, zarr) and what
      // only it writes. Nothing is installed; the assistant's mesh MCP child
      // receives it as MDPA_PYTHON_COMPANION (mcpManager's resolveEnv).
      id: "kratos.pythonCompanionPath",
      label: t("Meshio Companion Python"),
      category: "Kratos",
      type: "path",
      pathKind: "file",
      storeKey: "meshPythonCompanionPath",
      default: "",
      placeholder: platform === "win32" ? t("python") : t("python3"),
      applies: "nextRun",
      vscode: { section: "kratos", key: "pythonCompanionPath" },
      description: t("Optional Python interpreter probed for meshio-companion imports (classic meshio, meshioplusplus, zarr). Empty uses the interpreter above, else the platform default. Capability discovery only: nothing is installed or run through it."),
    },
    {
      id: "kratos.installPath",
      label: t("Kratos Install"),
      category: "Kratos",
      type: "path",
      pathKind: "folder",
      storeKey: "kratos.installPath",
      default: "",
      placeholder: t("pip-installed Kratos"),
      applies: "nextRun",
      vscode: { section: "kratos", key: "installPath" },
      description:
        t("Root of a compiled Kratos install, or a source checkout built in-tree. Added to PYTHONPATH and the shared-library path for case runs and the Kratos assistant tools."),
    },
    {
      id: "kratos.extraEnv",
      label: t("Extra Environment"),
      category: "Kratos",
      type: "stringMap",
      storeKey: "kratos.extraEnv",
      default: {},
      applies: "nextRun",
      vscode: { section: "kratos", key: "extraEnv" },
      description: t("Extra environment variables for Kratos runs and the Kratos assistant tools. They override computed values."),
    },
    {
      id: "kratos.problemtypes.extraPaths",
      label: t("Problemtype Folders"),
      category: "Kratos",
      type: "stringList",
      storeKey: "kratos.problemtypes.extraPaths",
      default: [".kratos/problemtypes"],
      applies: "nextOpen",
      vscode: { section: "kratos", key: "problemtypes.extraPaths" },
      description:
        t("Folders (relative to the project folder) scanned for user problemtypes. Only used once a project folder is chosen."),
    },
    {
      id: "kratos.materials.extraPaths",
      label: t("Material Library Folders"),
      category: "Kratos",
      type: "stringList",
      storeKey: "kratos.materials.extraPaths",
      default: [".kratos/materials"],
      applies: "nextOpen",
      vscode: { section: "kratos", key: "materials.extraPaths" },
      description: t("Folders (relative to the project folder) scanned for user material presets. Imported values are copied into a case as a snapshot."),
    },
    {
      id: "kratos.recipes.extraPaths",
      label: t("Batch Recipe Folders"),
      category: "Kratos",
      type: "stringList",
      storeKey: "kratos.recipes.extraPaths",
      default: [".kratos/recipes"],
      applies: "nextOpen",
      vscode: { section: "kratos", key: "recipes.extraPaths" },
      description: t("Folders (relative to the project folder) scanned for batch recipe presets. The batch command and mesh_batch_transform resolve named presets against these directories."),
    },
    {
      id: "kratos.run.launchMode",
      label: t("Run Launch Mode"),
      category: "Kratos",
      type: "enum",
      storeKey: "kratos.run.launchMode",
      default: "output",
      enum: ["output", "terminal"],
      enumLabels: [t("Tracked output process"), t("Embedded terminal")],
      applies: "nextRun",
      vscode: { section: "kratos", key: "run.launchMode" },
      description: t("How the mesh Problemtype Run action launches the solver. Output runs a tracked child process with its output in the Log tab; Terminal opens a tracked shell in KKSS's embedded terminal (interactive prompts, conda activate) whose generated driver writes its run sidecar and stop sentinel — the run still shows progress, convergence and Stop, and a hand-started run there is adopted as a manual run."),
    },
    {
      id: "kratos.run.stopOnWindowClose",
      label: t("Stop Runs on Quit"),
      category: "Kratos",
      type: "boolean",
      storeKey: "kratos.run.stopOnWindowClose",
      default: true,
      applies: "live",
      vscode: { section: "kratos", key: "run.stopOnWindowClose" },
      description: t("Kill running solvers when KKSS quits. Off leaves them running and re-adopts them on the next launch."),
    },
    {
      id: "kratos.run.guardWallClockSeconds",
      label: t("Run Guard: Wall-Clock Limit (s)"),
      category: "Kratos",
      type: "number",
      storeKey: "kratos.run.guardWallClockSeconds",
      default: 0,
      min: 0,
      applies: "live",
      vscode: { section: "kratos", key: "run.guardWallClockSeconds" },
      description: t("Stop a tracked run after this many seconds, through the cooperative stop so the last frame is finalized. 0 disables the guard. A per-run guard overrides it."),
    },
    {
      id: "kratos.run.guardDivergenceFactor",
      label: t("Run Guard: Divergence Factor"),
      category: "Kratos",
      type: "number",
      storeKey: "kratos.run.guardDivergenceFactor",
      default: 0,
      min: 0,
      applies: "live",
      vscode: { section: "kratos", key: "run.guardDivergenceFactor" },
      description: t("Stop a tracked run when the latest convergence residual reaches this multiple of the best seen so far (after a warm-up), or a step publishes no usable residual. Above 1 to arm; 0 disables."),
    },
    {
      id: "kratos.run.guardPlateauWindowFrames",
      label: t("Run Guard: Plateau Window (frames)"),
      category: "Kratos",
      type: "number",
      storeKey: "kratos.run.guardPlateauWindowFrames",
      default: 0,
      min: 0,
      integer: true,
      applies: "live",
      vscode: { section: "kratos", key: "run.guardPlateauWindowFrames" },
      description: t("Stop a tracked run when every saved monitor changed by at most the plateau tolerance over this many evaluated frames. At least 2 to arm; 0 disables."),
    },
    {
      id: "kratos.run.guardPlateauTolerance",
      label: t("Run Guard: Plateau Tolerance"),
      category: "Kratos",
      type: "number",
      storeKey: "kratos.run.guardPlateauTolerance",
      default: 0,
      min: 0,
      applies: "live",
      vscode: { section: "kratos", key: "run.guardPlateauTolerance" },
      description: t("The absolute per-monitor change (in each monitor's own unit) the plateau window must stay within. 0 means exactly settled. Only arms with a plateau window of at least 2 frames."),
    },
    {
      id: "kratos.run.isolate",
      label: t("Isolate Runs"),
      category: "Kratos",
      type: "boolean",
      storeKey: "kratos.run.isolate",
      default: false,
      applies: "nextRun",
      vscode: { section: "kratos", key: "run.isolate" },
      description: t("Give every Mesh Problemtype run its own workspace (<case folder>/<runs folder>/<stem>-<run id>/): the mesh and case state are copied there, the case files are generated there and the solver writes vtk_output/ there. Off by default, where a run uses the case folder itself."),
    },
    {
      id: "kratos.run.runsFolder",
      label: t("Runs Folder"),
      category: "Kratos",
      type: "string",
      storeKey: "kratos.run.runsFolder",
      default: "runs",
      applies: "nextRun",
      vscode: { section: "kratos", key: "run.runsFolder" },
      description: t("Folder under the case folder for isolated run workspaces. Only a relative path is used; an absolute path or one containing .. falls back to runs."),
    },
    {
      id: "kratos.environment",
      label: t("Simulation Environment"),
      category: "Kratos",
      type: "action",
      actions: [{ id: "check", label: t("Check simulation environment") }],
      description: t("Check manual and assistant runtimes independently, without installing software. Results appear on Home."),
    },
    {
      id: "kratos.tools",
      label: t("Kratos Assistant Tools"),
      category: "Kratos",
      type: "action",
      actions: [{ id: "restart", label: t("Restart with current environment") }],
      description: t("The assistant's Kratos tool server reads the environment above when it starts. Restart it to apply a change now."),
    },

    // ---- Text Editor ----------------------------------------------------------
    {
      id: "editor.fontSize",
      label: t("Font Size"),
      category: "Text Editor",
      type: "number",
      storeKey: "editor.fontSize",
      default: 13,
      min: 8,
      max: 32,
      integer: true,
      applies: "live",
      description: t("Text editor font size (px)."),
    },
    {
      id: "editor.fontFamily",
      label: t("Font Family"),
      category: "Text Editor",
      type: "string",
      storeKey: "editor.fontFamily",
      default: "",
      placeholder: t("Default monospace"),
      applies: "live",
      description: t("CSS font-family for the text editor. Empty uses the default monospace stack."),
    },
    {
      id: "editor.tabSize",
      label: t("Tab Size"),
      category: "Text Editor",
      type: "number",
      storeKey: "editor.tabSize",
      default: 4,
      min: 1,
      max: 8,
      integer: true,
      applies: "live",
      description: t("Width of a tab and of one indentation level."),
    },
    {
      id: "editor.wordWrap",
      label: t("Word Wrap"),
      category: "Text Editor",
      type: "boolean",
      storeKey: "editor.wordWrap",
      default: false,
      applies: "live",
      description: t("Wrap long lines at the editor width instead of scrolling horizontally."),
    },
    {
      id: "editor.lineNumbers",
      label: t("Line Numbers"),
      category: "Text Editor",
      type: "boolean",
      storeKey: "editor.lineNumbers",
      default: true,
      applies: "live",
      description: t("Show the line-number gutter."),
    },

    // ---- Terminal -------------------------------------------------------------
    {
      id: "terminal.shell",
      label: t("Shell"),
      category: "Terminal",
      type: "enum",
      storeKey: "terminalShell",
      default: "",
      enum: shells.values,
      enumLabels: shells.labels,
      applies: "nextShell",
      description: t("Shell started by the embedded terminal."),
    },
    {
      id: "terminal.fontSize",
      label: t("Font Size"),
      category: "Terminal",
      type: "number",
      storeKey: "terminal.fontSize",
      default: 13,
      min: 8,
      max: 32,
      integer: true,
      applies: "live",
      description: t("Terminal font size (px)."),
    },
    {
      id: "terminal.fontFamily",
      label: t("Font Family"),
      category: "Terminal",
      type: "string",
      storeKey: "terminal.fontFamily",
      default: "",
      placeholder: t("Consolas, 'Courier New', monospace"),
      applies: "live",
      description: t("CSS font-family for the terminal. Empty uses the default monospace stack."),
    },
    {
      id: "terminal.scrollback",
      label: t("Scrollback Lines"),
      category: "Terminal",
      type: "number",
      storeKey: "terminal.scrollback",
      default: 5000,
      min: 0,
      max: 100000,
      integer: true,
      applies: "live",
      description: t("Lines kept above the visible terminal area."),
    },
    {
      id: "output.showMemory",
      label: t("Show Memory Usage"),
      category: "Terminal",
      type: "boolean",
      storeKey: "output.showMemory",
      default: true,
      applies: "live",
      description: t("Show the application's and the system's memory use in the bottom panel's footer."),
    },
    {
      id: "output.autoReveal",
      label: t("Open Messages on Errors"),
      category: "Terminal",
      type: "boolean",
      storeKey: "output.autoReveal",
      default: false,
      applies: "live",
      description: t("Open the bottom panel on its Messages tab when an error is reported."),
    },
    {
      id: "terminal.cursorStyle",
      label: t("Cursor Style"),
      category: "Terminal",
      type: "enum",
      storeKey: "terminal.cursorStyle",
      default: "block",
      enum: ["block", "underline", "bar"],
      enumLabels: [t("Block"), t("Underline"), t("Bar")],
      applies: "live",
      description: t("Shape of the terminal cursor."),
    },
    {
      id: "terminal.cursorBlink",
      label: t("Cursor Blink"),
      category: "Terminal",
      type: "boolean",
      storeKey: "terminal.cursorBlink",
      default: true,
      applies: "live",
      description: t("Blink the terminal cursor."),
    },

    // ---- LLM Assistant --------------------------------------------------------
    {
      id: "llm.provider",
      label: t("Provider"),
      category: "LLM Assistant",
      type: "enum",
      storeKey: "llmProvider",
      default: "anthropic",
      enum: ["anthropic", "openai", "opencode-zen", "opencode-go", "codex", "claude-code"],
      enumLabels: [t("Anthropic (Claude)"), t("OpenAI-compatible"), t("OpenCode Zen"), t("OpenCode Go"), t("ChatGPT subscription (Codex)"), t("Claude subscription (Claude Code)")],
      applies: "live",
      description: t("Which backend the chat sidebar talks to."),
    },
    {
      id: "llm.toolApproval",
      label: t("Tool Approval"),
      category: "LLM Assistant",
      type: "enum",
      storeKey: "llmToolApproval",
      default: "askOnWrite",
      enum: ["askOnWrite", "askAlways", "never"],
      enumLabels: [t("Ask before tools that change files"), t("Ask before every tool"), t("Never ask")],
      applies: "live",
      description: t("When the assistant must ask before running a tool. “Never ask” is confirmed once."),
    },
    ...(
      [
        ["toolProfileAnthropic", "llmToolProfileAnthropic", "Anthropic", "full"],
        ["toolProfileOpenai", "llmToolProfileOpenai", "OpenAI-compatible", "readAndApprovedWrites"],
        ["toolProfileZen", "llmToolProfileZen", "OpenCode Zen", "readAndApprovedWrites"],
        ["toolProfileGo", "llmToolProfileGo", "OpenCode Go", "readAndApprovedWrites"],
        ["toolProfileCodex", "llmToolProfileCodex", "Codex", "full"],
        ["toolProfileClaudeCode", "llmToolProfileClaudeCode", "Claude Code", "full"],
      ] as const
    ).map(([idSuffix, storeKey, providerTitle, defaultProfile]) => ({
      id: `llm.${idSuffix}`,
      label: `${providerTitle} — ${t("Tool Profile")}`,
      category: "LLM Assistant" as const,
      type: "enum" as const,
      storeKey,
      default: defaultProfile,
      enum: ["full", "readAndApprovedWrites", "readOnly", "servers"],
      enumLabels: [t("Full toolset"), t("Read and approved writes"), t("Read only"), t("Named servers")],
      applies: "live" as const,
      description: t("Filters which tools are offered to this provider per turn. Can only narrow the approval policy, never widen it."),
    })),
    {
      id: "llm.toolProfileServers",
      label: t("Tool Profile Servers"),
      category: "LLM Assistant",
      type: "string",
      storeKey: "llmToolProfileServers",
      default: "",
      placeholder: "app, cad, mesh",
      applies: "live",
      description: t("Comma-separated server ids (for example app, cad, mesh, kratos, pdf) used when a provider's tool profile is set to Named servers."),
    },
    {
      id: "llm.assistantDefs",
      label: t("Standing Instructions & Skills"),
      category: "LLM Assistant",
      type: "boolean",
      storeKey: "llmAssistantDefs",
      default: true,
      applies: "live",
      description: t("Send your instructions.md and a catalog of your skills with each message, and expand /name prompt templates. Turn off to send nothing and expand nothing."),
    },
    {
      id: "llm.assistantDefsFolder",
      label: t("Instructions, Skills & Prompts Folder"),
      category: "LLM Assistant",
      type: "action",
      actions: [{ id: "open", label: t("Open folder…") }],
      description: t("The folder holding instructions.md, skills/<name>/SKILL.md and prompts/<name>.md. A trusted project folder can add its own under .kkss/assistant/. These are plain text and can never change what a tool is allowed to do."),
    },
    {
      id: "llm.hooks",
      label: t("Lifecycle Hooks"),
      category: "LLM Assistant",
      type: "boolean",
      storeKey: "llmHooks",
      default: true,
      applies: "live",
      description: t("Run the commands in your hooks.json (and a trusted project folder's) before and after the assistant's tool calls and messages. A hook can refuse a call or make it ask first; it can never approve one. Turn off to run none."),
    },
    {
      id: "llm.kraty",
      label: t("Kraty"),
      category: "LLM Assistant",
      type: "boolean",
      storeKey: "llmKraty",
      default: false,
      applies: "live",
      description: t("Show Kraty, a small animated face in the chat sidebar that reacts to what the assistant is doing. It only reflects the sidebar's own state and never speaks unprompted."),
    },
    {
      id: "llm.viewSnapshot",
      label: t("View Snapshot"),
      category: "LLM Assistant",
      type: "boolean",
      storeKey: "llmViewSnapshot",
      default: true,
      applies: "live",
      description: t("Let the assistant capture the focused CAD or mesh view (app__view_snapshot) so it can see what you see when you refer to the screen. Only a mode view is captured — never the chat, the terminal or Settings. Turn off to refuse every snapshot."),
    },
    {
      id: "llm.mcpServers",
      label: t("MCP Servers"),
      category: "LLM Assistant",
      type: "action",
      actions: [{ id: "open", label: t("Open manager…") }],
      description: t("Add your own MCP servers (a local command or an HTTP URL), enable, disable or restart them, mark which of their tools are read-only, and trust a project folder's .kkss/assistant/mcp.json. Tools you have not marked always ask first."),
    },
    {
      id: "llm.anthropicKey",
      label: t("Anthropic API Key"),
      category: "LLM Assistant",
      type: "secret",
      storeKey: "llmKeyAnthropic",
      placeholder: t("sk-ant-…"),
      applies: "live",
      description: t("Stored encrypted with the operating system's keychain. Never shown again once saved."),
    },
    {
      id: "llm.anthropicModel",
      label: t("Anthropic Model"),
      category: "LLM Assistant",
      type: "string",
      storeKey: "llmModelAnthropic",
      default: "",
      placeholder: t("Default model"),
      applies: "live",
      description: t("Model id for the Anthropic provider. Empty uses KKSS's default."),
    },
    {
      id: "llm.openaiKey",
      label: t("OpenAI-compatible API Key"),
      category: "LLM Assistant",
      type: "secret",
      storeKey: "llmKeyOpenai",
      placeholder: t("sk-… (empty for keyless backends such as Ollama)"),
      applies: "live",
      description: t("Stored encrypted. Never shown again once saved."),
    },
    {
      id: "llm.openaiBaseUrl",
      label: t("OpenAI-compatible Base URL"),
      category: "LLM Assistant",
      type: "string",
      storeKey: "llmOpenaiBaseUrl",
      default: "",
      placeholder: "https://api.openai.com/v1",
      applies: "live",
      description: t("Endpoint for the OpenAI-compatible provider (OpenAI, Ollama, vLLM, llama.cpp, …)."),
    },
    {
      id: "llm.openaiModel",
      label: t("OpenAI-compatible Model"),
      category: "LLM Assistant",
      type: "string",
      storeKey: "llmModelOpenai",
      default: "",
      placeholder: t("Default model"),
      applies: "live",
      description: t("Model id for the OpenAI-compatible provider."),
    },
    {
      id: "llm.opencodeKey",
      label: t("OpenCode API Key"),
      category: "LLM Assistant",
      type: "secret",
      storeKey: "llmKeyOpencode",
      placeholder: t("opencode-…"),
      applies: "live",
      description: t("One key for both OpenCode Zen and OpenCode Go (from https://opencode.ai/auth). Stored encrypted. Never shown again once saved."),
    },
    {
      id: "llm.zenModel",
      label: t("OpenCode Zen Model"),
      category: "LLM Assistant",
      type: "string",
      storeKey: "llmModelZen",
      default: "",
      placeholder: t("Default model"),
      applies: "live",
      description: t("Model id for the OpenCode Zen provider. Empty uses KKSS's default."),
    },
    {
      id: "llm.goModel",
      label: t("OpenCode Go Model"),
      category: "LLM Assistant",
      type: "string",
      storeKey: "llmModelGo",
      default: "",
      placeholder: t("Default model"),
      applies: "live",
      description: t("Model id for the OpenCode Go provider. Empty uses KKSS's default."),
    },
    {
      id: "llm.codexModel",
      label: t("Codex Model"),
      category: "LLM Assistant",
      type: "string",
      storeKey: "llmModelCodex",
      default: "",
      placeholder: t("Runtime default"),
      applies: "live",
      description: t("Model for the ChatGPT-subscription (Codex) provider."),
    },
    {
      id: "llm.codexExecutable",
      label: t("Codex Executable"),
      category: "LLM Assistant",
      type: "path",
      pathKind: "file",
      storeKey: "llmCodexExecutable",
      default: "",
      placeholder: t("Automatic detection"),
      applies: "live",
      description: t("Absolute path to the codex executable."),
    },
    {
      id: "llm.claudeCodeModel",
      label: t("Claude Code Model"),
      category: "LLM Assistant",
      type: "string",
      storeKey: "llmModelClaudeCode",
      default: "",
      placeholder: t("Runtime default"),
      applies: "live",
      description: t("Model for the Claude-subscription (Claude Code) provider."),
    },
    {
      id: "llm.claudeCodeExecutable",
      label: t("Claude Code Executable"),
      category: "LLM Assistant",
      type: "path",
      pathKind: "file",
      storeKey: "llmClaudeCodeExecutable",
      default: "",
      placeholder: t("Automatic detection"),
      applies: "live",
      description: t("Absolute path to the claude executable."),
    },
    {
      id: "llm.thinking",
      label: t("Thinking"),
      category: "LLM Assistant",
      type: "enum",
      storeKey: "llmThinking",
      default: "auto",
      enum: ["auto", "off", "low", "high"],
      enumLabels: [t("Auto"), t("Off"), t("Low effort"), t("High effort")],
      applies: "live",
      description: t("How hard the model reasons before answering (also in the chat sidebar). Auto keeps the provider's default; Off asks for no thinking where the model allows it. Not available for the Codex and Claude Code subscription providers. A model that rejects the setting is retried without it."),
    },
    {
      id: "llm.maxOutputTokens",
      label: t("Max Output Tokens"),
      category: "LLM Assistant",
      type: "number",
      storeKey: "llmMaxOutputTokens",
      min: 256,
      max: 128000,
      integer: true,
      placeholder: t("Provider default"),
      applies: "live",
      description: t("Upper bound on one reply. Empty keeps the built-in 16000 (Anthropic) or the gateway's default. A model that rejects the value is retried without it."),
    },
    {
      id: "llm.maxToolResultChars",
      label: t("Max Tool-Result Characters Sent"),
      category: "LLM Assistant",
      type: "number",
      storeKey: "llmMaxToolResultChars",
      default: 0,
      min: 0,
      max: 2000000,
      integer: true,
      placeholder: t("Unlimited"),
      applies: "live",
      description: t("Per-turn character cap on tool results sent to the provider (0 leaves them uncapped). Applied to the request copy only; the stored transcript is unchanged."),
    },
    {
      id: "llm.imageInput",
      label: t("Allow Image Attachments (OpenAI-compatible)"),
      category: "LLM Assistant",
      type: "boolean",
      storeKey: "llmImageInput",
      default: false,
      applies: "live",
      description: t("Lets the chat composer attach images for the OpenAI, OpenCode Zen and OpenCode Go providers. KKSS cannot tell whether a gateway's model reads images, so this is off until you say it does. Anthropic always accepts images and PDFs; the Codex and Claude Code subscription providers accept neither."),
    },
    // User-supplied figures for models the reviewed table (chat/modelInfo.ts) does
    // not list — an OpenAI-compatible gateway, a local server. A listed model is
    // never overridden. Cost needs both the input and output price.
    {
      id: "llm.customContextWindow",
      label: t("Custom Context Window (tokens)"),
      category: "LLM Assistant",
      type: "number",
      storeKey: "llmCustomContextWindow",
      min: 1,
      integer: true,
      placeholder: t("Unknown"),
      applies: "live",
      description: t("Context window of the current model, used only when KKSS has no reviewed figures for it. Shows how full the context is and enables early compaction."),
    },
    {
      id: "llm.customInputPrice",
      label: t("Custom Input Price (USD per 1M tokens)"),
      category: "LLM Assistant",
      type: "number",
      storeKey: "llmCustomInputPrice",
      min: 0,
      placeholder: t("Unknown"),
      applies: "live",
      description: t("Price of uncached input tokens for a model KKSS has no reviewed figures for. A cost estimate needs both the input and output price. Stays on this computer."),
    },
    {
      id: "llm.customOutputPrice",
      label: t("Custom Output Price (USD per 1M tokens)"),
      category: "LLM Assistant",
      type: "number",
      storeKey: "llmCustomOutputPrice",
      min: 0,
      placeholder: t("Unknown"),
      applies: "live",
      description: t("Price of output tokens for a model KKSS has no reviewed figures for."),
    },
    {
      id: "llm.customCacheReadPrice",
      label: t("Custom Cache Read Price (USD per 1M tokens)"),
      category: "LLM Assistant",
      type: "number",
      storeKey: "llmCustomCacheReadPrice",
      min: 0,
      placeholder: t("Input price"),
      applies: "live",
      description: t("Price of cached input tokens. Empty assumes no discount, i.e. the input price."),
    },
    {
      id: "llm.customCacheWritePrice",
      label: t("Custom Cache Write Price (USD per 1M tokens)"),
      category: "LLM Assistant",
      type: "number",
      storeKey: "llmCustomCacheWritePrice",
      min: 0,
      placeholder: t("Input price"),
      applies: "live",
      description: t("Price of tokens written to the cache. Empty assumes the input price."),
    },

    // ---- MCP Server -----------------------------------------------------------
    {
      id: "mcpServer.enabled",
      label: t("Enable External Access"),
      category: "MCP Server",
      type: "boolean",
      storeKey: "metaServerEnabled",
      default: false,
      applies: "live",
      description:
        t("Expose the CAD, mesh and Kratos tools over a localhost HTTP MCP endpoint for an external LLM client. Bearer-token protected."),
    },
    {
      id: "mcpServer.port",
      label: t("Port"),
      category: "MCP Server",
      type: "number",
      storeKey: "metaServerPort",
      default: 7391,
      min: 1,
      max: 65535,
      integer: true,
      applies: "nextStart",
      description: t("Localhost port. Applies the next time the server is enabled."),
    },
    {
      id: "mcpServer.access",
      label: t("Allowed Tools"),
      category: "MCP Server",
      type: "enum",
      storeKey: "metaServerAccess",
      default: "readOnly",
      enum: ["readOnly", "readListed", "all"],
      enumLabels: [t("Read-only tools"), t("Read-only tools and the listed write tools"), t("All tools")],
      applies: "live",
      description:
        t("Which tools an external client may call. Calls to other tools are refused with an error. Read-only is the default for a newly enabled server; “All tools” can modify files and run solvers."),
    },
    {
      id: "mcpServer.allowedWrites",
      label: t("Allowed Write Tools"),
      category: "MCP Server",
      type: "stringList",
      storeKey: "metaServerAllowedTools",
      default: [],
      applies: "live",
      description: t("Full tool names (for example cad__apply_edit_ops) an external client may call in addition to read-only tools. Used only by “Read-only tools and the listed write tools”."),
    },
    {
      id: "mcpServer.token",
      label: t("Address & Token"),
      category: "MCP Server",
      type: "action",
      actions: [
        { id: "copy", label: t("Copy address & token") },
        { id: "regenerate", label: t("Regenerate token…") },
      ],
      description: t("Copy the client configuration, or rotate the bearer token (connected clients must be updated)."),
    },

    // ---- Cloud Accounts -------------------------------------------------------
    ...CLOUD_PROVIDERS.flatMap((p): SettingEntry[] => [
      {
        id: `cloud.${p.id}.clientId`,
        label: t("{0} Client ID", {0: p.label}),
        category: "Cloud Accounts",
        type: "string",
        storeKey: `cloud.${p.id}.clientId`,
        default: "",
        applies: "live",
        description: t("Your own {0} OAuth desktop-app client ID. KKSS ships none.", {0: p.label}),
      },
      {
        id: `cloud.${p.id}.clientSecret`,
        label: t("{0} Client Secret", {0: p.label}),
        category: "Cloud Accounts",
        type: "secret",
        storeKey: `cloud.${p.id}.clientSecret`,
        applies: "live",
        description: t("Only needed where the provider issues one for desktop clients. Stored encrypted."),
      },
      {
        id: `cloud.${p.id}.account`,
        label: t("{0} Account", {0: p.label}),
        category: "Cloud Accounts",
        type: "action",
        actions: [
          { id: "connect", label: t("Connect…"), primary: true },
          { id: "disconnect", label: t("Disconnect") },
        ],
        description: t("Sign in through the browser (PKCE, loopback redirect)."),
      },
    ]),
    {
      id: "cloud.cacheLimitMb",
      label: t("Cache Size Limit (MB)"),
      category: "Cloud Accounts",
      type: "number",
      storeKey: "cloudCacheLimitMb",
      default: 2048,
      min: 1,
      integer: true,
      applies: "live",
      description: t("Local staging cache for cloud documents. Open documents are never evicted."),
    },
    {
      id: "cloud.cache",
      label: t("Cloud Cache"),
      category: "Cloud Accounts",
      type: "action",
      actions: [{ id: "clear", label: t("Clear cache…") }],
      description: t("Delete every cached cloud document that is not currently open."),
    },

    // ---- Remote (SSH) ---------------------------------------------------------
    {
      id: "remote.hosts",
      label: t("SSH Hosts"),
      category: "Remote",
      type: "stringList",
      storeKey: "remote.hosts",
      default: [],
      applies: "live",
      description: t("ssh aliases or user@host entries (your ~/.ssh/config applies) offered by File ▸ Open Remote… and the remote terminal. Hosts must be reachable without a password prompt."),
    },
    {
      id: "remote.kratosHost",
      label: t("Run Kratos tools on"),
      category: "Remote",
      type: "string",
      storeKey: "remote.kratosHost",
      default: "",
      applies: "nextStart",
      description: t("An ssh host that runs the Kratos MCP server (uvx kratos-mcp-server) for the assistant and the Jobs panel. Leave empty to run it on this machine."),
    },
    {
      // Roadmap item 28. KKSS-own row (no vscode mapping): the glue in
      // services/sshControl.ts reads it; Windows resolves to no sharing.
      id: "remote.sshShareAuth",
      label: t("Reuse SSH Sign-In"),
      category: "Remote",
      type: "boolean",
      storeKey: "remote.sshShareAuth",
      default: true,
      applies: "live",
      description: t("Sign in once in a remote shell (View ▸ New Remote Shell…) and batch ssh calls reuse that session through a short-lived control socket, so hosts needing a password work without KKSS ever seeing it. Not supported on Windows."),
    },
    {
      id: "remote.sshSessions",
      label: t("Shared SSH Sessions"),
      category: "Remote",
      type: "action",
      actions: [{ id: "status", label: t("Session status…") }],
      description: t("Which hosts hold a shared sign-in from this session, and the socket each uses. A master expires ten minutes after its last use and is closed when the app quits."),
    },

    {
      // Roadmap item *Scheduler submission on the ssh host*. KKSS-own rows
      // (no vscode mapping): services/workflows/schedulerRunner.ts reads them.
      id: "remote.scheduler",
      label: t("Batch Scheduler"),
      category: "Remote",
      type: "enum",
      storeKey: "remote.scheduler",
      default: "off",
      enum: ["off", "slurm", "pbs"],
      enumLabels: [t("Off"), "Slurm", "PBS"],
      applies: "live",
      description: t("Submit remote solves as batch jobs (sbatch/qsub) on the ssh host instead of launching them directly on its login node. Requires remote.kratosHost and the scheduler on that host; MPI-ranked solves keep their launcher path."),
    },
    {
      id: "remote.schedulerPartition",
      label: t("Scheduler Partition / Queue"),
      category: "Remote",
      type: "string",
      storeKey: "remote.schedulerPartition",
      default: "",
      applies: "live",
      description: t("Slurm partition (--partition) or PBS queue (-q) for submitted solves. Empty leaves the scheduler default."),
    },
    {
      id: "remote.schedulerAccount",
      label: t("Scheduler Account"),
      category: "Remote",
      type: "string",
      storeKey: "remote.schedulerAccount",
      default: "",
      applies: "live",
      description: t("Slurm account (--account) or PBS account (-A) for submitted solves. Empty leaves the scheduler default."),
    },
    {
      id: "remote.schedulerWalltime",
      label: t("Scheduler Wall Time"),
      category: "Remote",
      type: "string",
      storeKey: "remote.schedulerWalltime",
      default: "",
      placeholder: "02:00:00",
      applies: "live",
      description: t("Wall-time limit for submitted solves (Slurm --time / PBS -l walltime=). Empty sets no limit."),
    },
    {
      id: "remote.schedulerDirectives",
      label: t("Extra Scheduler Directives"),
      category: "Remote",
      type: "string",
      storeKey: "remote.schedulerDirectives",
      default: "",
      placeholder: "--mem=8G --cpus-per-task=4",
      applies: "live",
      description: t("Extra sbatch/qsub arguments for submitted solves, whitespace-separated and passed verbatim (each token is shell-quoted). The generated submit command is part of the run record."),
    },

    // ---- Advanced -------------------------------------------------------------
    {
      id: "advanced.settingsBackup",
      label: t("Back up and move settings"),
      category: "Advanced",
      type: "action",
      actions: [
        { id: "export", label: t("Export…") },
        { id: "import", label: t("Import…") },
        { id: "restore", label: t("Restore a backup…") },
      ],
      description: t("Save these settings and your keyboard shortcuts to a file, or load one. KKSS also keeps a dated copy for the last seven days. API keys, tokens, cloud accounts and the MCP server settings are never included, and you see what would change before it is applied."),
    },
    {
      id: "kratos.flowgraph.assetPathOverride",
      label: t("Flowgraph Asset Override"),
      category: "Advanced",
      type: "path",
      pathKind: "folder",
      storeKey: "kratos.flowgraph.assetPathOverride",
      default: "",
      placeholder: t("Bundled Flowgraph"),
      applies: "nextStart",
      vscode: { section: "kratos.flowgraph", key: "assetPathOverride" },
      description:
        t("Development only: serve a local @kratos-flowgraph/flowgraph checkout instead of the bundled one. Applies when the Flowgraph server next starts."),
    },
  ];
  return entries;
}

let cached: SettingEntry[] | undefined;
export function resetRegistry(): void { cached = undefined; }
/** The registry for the running platform (memoised). */
export function registry(): SettingEntry[] {
  return (cached ??= buildRegistry());
}

export function entryById(id: string): SettingEntry | undefined {
  return registry().find((e) => e.id === id);
}

/** The entry answering `getConfiguration(section).get(key)`, if any. */
export function entryForVscode(section: string | undefined, key: string): SettingEntry | undefined {
  const full = section ? `${section}.${key}` : key;
  return registry().find((e) => e.vscode && `${e.vscode.section}.${e.vscode.key}` === full);
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/**
 * Coerces a raw stored/submitted value to the entry's type. Returns undefined
 * when it is invalid — callers then fall back to the default. Never throws.
 *
 * Numbers are also accepted as numeric strings: the native menu's old
 * promptValue stored meshSummaryThresholdMb and metaServerPort as strings.
 */
export function normalize(entry: SettingEntry, raw: unknown): SettingValue | undefined {
  if (raw === undefined || raw === null) return undefined;
  switch (entry.type) {
    case "boolean":
      return typeof raw === "boolean" ? raw : undefined;
    case "number": {
      const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
      if (!Number.isFinite(n)) return undefined;
      if (entry.integer && !Number.isInteger(n)) return undefined;
      if (entry.min !== undefined && n < entry.min) return undefined;
      if (entry.max !== undefined && n > entry.max) return undefined;
      return n;
    }
    case "enum": {
      const values = entry.enum ?? [];
      const match = values.find((v) => v === raw || (typeof v === "number" && typeof raw === "string" && String(v) === raw));
      return match;
    }
    case "color":
      return typeof raw === "string" && HEX_COLOR.test(raw) ? raw.toLowerCase() : undefined;
    case "string":
    case "path":
      return typeof raw === "string" ? raw : undefined;
    case "stringList":
      return Array.isArray(raw) && raw.every((s) => typeof s === "string") ? [...raw] : undefined;
    case "stringMap":
      return raw && typeof raw === "object" && !Array.isArray(raw) &&
        Object.values(raw).every((v) => typeof v === "string")
        ? { ...(raw as Record<string, string>) }
        : undefined;
    default:
      return undefined;
  }
}

/**
 * What to persist for a submitted value: the normalized value, or `undefined`
 * (delete the key) when it equals the default or is an empty string/path —
 * the menu's old "empty clears" contract, so a cleared field falls back to the
 * default rather than pinning "". Returns `{ok:false}` for an invalid value.
 */
export function toStored(entry: SettingEntry, raw: unknown): { ok: true; value: SettingValue | undefined } | { ok: false } {
  if (raw === undefined) return { ok: true, value: undefined };
  if ((entry.type === "string" || entry.type === "path") && typeof raw === "string") {
    const trimmed = raw.trim();
    return { ok: true, value: trimmed === "" || trimmed === entry.default ? undefined : trimmed };
  }
  const value = normalize(entry, raw);
  if (value === undefined) return { ok: false };
  return { ok: true, value: sameValue(value, entry.default) ? undefined : value };
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The effective value for display: stored (if valid), else the default. */
export function effective(entry: SettingEntry, stored: unknown): SettingValue | undefined {
  return normalize(entry, stored) ?? entry.default;
}
