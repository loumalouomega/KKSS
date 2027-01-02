// Generated reference tables for doc/guide/configuration.md. Pure: takes the
// registry rows and the policy tables as arguments so a test can render the
// same islands the page holds and fail when they drift.
import type { SettingEntry } from "./settings/registry";
import type { ShortcutCommand } from "./keybindingsCore";

export const REFERENCE_ISLANDS = ["settings-reference", "tool-reference"] as const;
export type ReferenceIsland = (typeof REFERENCE_ISLANDS)[number];

export const referenceMarkers = (name: string) => ({
  begin: `<!-- reference:${name}:begin -->`,
  end: `<!-- reference:${name}:end -->`,
});

const cell = (text: unknown) => String(text).replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
const code = (text: unknown) => "`" + String(text).replace(/`/g, "'") + "`";

function defaultText(entry: SettingEntry): string {
  const d = entry.default;
  if (d === undefined) return "—";
  if (Array.isArray(d)) return d.length ? code(JSON.stringify(d)) : "empty";
  if (typeof d === "object") return Object.keys(d).length ? code(JSON.stringify(d)) : "empty";
  return d === "" ? "empty" : code(d);
}

/** One table per category, in registry order. Secrets show no value, only that they are stored. */
export function settingsReference(entries: readonly SettingEntry[], categories: readonly string[]): string {
  const out: string[] = [];
  for (const category of categories) {
    const rows = entries.filter((e) => e.category === category);
    if (!rows.length) continue;
    out.push(`#### ${category}`, "", "| Setting | Id | Type | Default | Applies | Store key |", "| --- | --- | --- | --- | --- | --- |");
    for (const e of rows) {
      const type = e.enum ? `one of ${e.enum.map((v) => code(v)).join(", ")}` : e.type;
      out.push(`| ${cell(e.label)} | ${code(e.id)} | ${cell(type)} | ${e.type === "secret" ? "—" : defaultText(e)} | ${e.applies ?? "—"} | ${e.storeKey ? code(e.storeKey) : "—"} |`);
    }
    out.push("");
  }
  return out.join("\n").trimEnd();
}

/** Tool name → class, grouped by the namespace before `__`; `scoped` marks project-folder grants. */
export function toolReference(access: Readonly<Record<string, string>>, scoped: Readonly<Record<string, readonly string[]>>): string {
  const groups = new Map<string, string[]>();
  for (const name of Object.keys(access).sort()) {
    const ns = name.split("__")[0];
    (groups.get(ns) ?? groups.set(ns, []).get(ns)!).push(name);
  }
  const out: string[] = ["| Server | Tools | Read | Write | Path-scoped |", "| --- | --- | --- | --- | --- |"];
  for (const [ns, names] of groups) {
    out.push(`| ${code(ns)} | ${names.length} | ${names.filter((n) => access[n] === "read").length} | ${names.filter((n) => access[n] === "write").length} | ${names.filter((n) => scoped[n]).length} |`);
  }
  out.push("");
  for (const [ns, names] of groups) {
    out.push(`<details><summary><code>${ns}</code> (${names.length})</summary>`, "", "| Tool | Class | Project-folder grant |", "| --- | --- | --- |");
    for (const n of names) out.push(`| ${code(n)} | ${access[n]} | ${scoped[n] ? "paths: " + scoped[n].map((p) => code(p)).join(", ") : "—"} |`);
    out.push("", "</details>", "");
  }
  return out.join("\n").trimEnd();
}

/** Replace the text between an island's markers; throws when the markers are missing. */
export function replaceIsland(page: string, name: string, body: string): string {
  const { begin, end } = referenceMarkers(name);
  const a = page.indexOf(begin), b = page.indexOf(end);
  if (a < 0 || b < a) throw new Error(`Island ${name} markers missing`);
  return `${page.slice(0, a + begin.length)}\n\n${body}\n\n${page.slice(b)}`;
}

// ---------------------------------------------------------------------------
// "Coming from …" migration pages and the problemtype chooser (roadmap items
// 39–40). The prose lives on the pages; the tables are generated from the
// rows below so test/docsReference.test.ts can fail when a referenced
// setting id, tool name, problemtype id or guide anchor stops existing.
// ---------------------------------------------------------------------------

export type MigrationRefKind = "setting" | "tool" | "anchor" | "problemtype" | "none";

export interface MigrationRow {
  from: string;
  to: string;
  kind: MigrationRefKind;
  /** Setting id, tool name, `page#anchor`, problemtype id, or "" for "none". */
  ref: string;
}

export const GID_ROWS: readonly MigrationRow[] = [
  { from: "Groups (gid problemtype `.bas` groups)", to: "SubModelParts in Post-Processing, Parts in CAD", kind: "anchor", ref: "mesh-mode#problemtypes-kratos-case-setup" },
  { from: "Conditions assigned per group/entity", to: "Problemtype Conditions on SubModelParts", kind: "anchor", ref: "mesh-mode#problemtypes-kratos-case-setup" },
  { from: "GiD materials (`.mat`, problemtype-defined)", to: "Mesh material presets and CAD Part material/density", kind: "tool", ref: "mesh__material_preset_list" },
  { from: "Mesh generation (GiD mesher)", to: "FE Mesh panel (Gmsh, octree, meshcad, meshiopp engines)", kind: "tool", ref: "cad__generate_mesh" },
  { from: "`.post.msh` / `.post.res` results", to: "Meshio++ readers and the timeline/Field panel", kind: "anchor", ref: "mesh-mode#timeline-discovery" },
  { from: "Animation (time-step playback)", to: "Timeline scrubber, frame cache and recording", kind: "setting", ref: "kratos.preview.frameCacheMb" },
  { from: "Custom problemtype (`.tcl`, GiD scripting)", to: "Workspace `.js`/`.py` problemtypes (sandboxed / Pyodide)", kind: "anchor", ref: "problemtypes#assistant-and-mcp" },
  { from: "Batch execution outside the GUI", to: "Guided queue and `kkss --headless study run`", kind: "anchor", ref: "getting-started#guided-simulation-work" },
  { from: "GiD macros", to: "CAD saved macros and mesh op recipes", kind: "anchor", ref: "cad-mode#sidecar-files" },
  { from: "Solving with another solver from GiD", to: "Not offered — KKSS generates and verifies Kratos cases only", kind: "none", ref: "" },
];

export const PARAVIEW_ROWS: readonly MigrationRow[] = [
  { from: "Clip / Slice filters", to: "Clip plane or a round or box cut in the viewer; slice as a mesh operation", kind: "tool", ref: "mesh__mesh_derive" },
  { from: "Contour filter", to: "Field colouring with range/threshold in the Field panel", kind: "anchor", ref: "mesh-mode#import-meshes-and-work-with-field-units" },
  { from: "Threshold filter", to: "Selection by field window (formula sets)", kind: "tool", ref: "mesh__mesh_select" },
  { from: "Calculator filter", to: "Derived fields (Variables panel / mesh_derive)", kind: "tool", ref: "mesh__mesh_derive" },
  { from: "Glyph filter", to: "Vector/sphere/beam rendering in the Field panel", kind: "anchor", ref: "mesh-mode#reading-the-window-at-a-glance" },
  { from: "Stream Tracer", to: "Streamlines panel (seeded traces, worker-traced; also lines along the principal stress)", kind: "anchor", ref: "mesh-mode#reading-the-window-at-a-glance" },
  { from: "Programmable Filter (Python)", to: "Not offered — mesh operations and the meshio companion probe instead", kind: "none", ref: "" },
  { from: "Animation timeline", to: "Timeline scrubber with frame cache", kind: "setting", ref: "kratos.preview.frameCacheMb" },
  { from: "Spreadsheet / data table view", to: "Data-table export and the plot builder's tables", kind: "tool", ref: "mesh__mesh_export_table" },
  { from: "Save/export (CGNS, Exodus, VTK…)", to: "Mesh Convert across the meshio++ format list", kind: "tool", ref: "mesh__mesh_convert" },
];

export const SALOME_ROWS: readonly MigrationRow[] = [
  { from: "Geometry builder (primitives, booleans, sewing)", to: "CAD edit ops: booleans, primitives, feature modeling", kind: "anchor", ref: "cad-mode#reading-the-window-at-a-glance" },
  { from: "SMESH meshing (Netgen/Gmsh)", to: "FE Mesh panel engines incl. meshcad/meshiopp", kind: "tool", ref: "cad__generate_mesh" },
  { from: "MED files (mesh and field)", to: "Meshio++ MED reader/writer", kind: "tool", ref: "mesh__mesh_convert" },
  { from: "XAO geometry with groups", to: "Opens with its groups as Parts; any B-rep model exports back to XAO", kind: "tool", ref: "cad__export_brep" },
  { from: "Groups of elements/nodes", to: "SubModelParts and named selection sets", kind: "tool", ref: "mesh__mesh_select" },
  { from: "Study/post-processing (VISU)", to: "Field panel, timelines and the case/queue review", kind: "anchor", ref: "mesh-mode#selection-properties-and-line-probes" },
  { from: "Code_Aster study workbench", to: "Kratos problemtypes and the guided queue (no second solver)", kind: "anchor", ref: "getting-started#guided-simulation-work" },
  { from: "Salome Python console / scripts", to: "Headless CLI and the assistant's MCP tools", kind: "anchor", ref: "getting-started#ai-assistant" },
  { from: "Export to UNV/Medit/CGNS", to: "Meshio++ writers in Mesh Convert", kind: "tool", ref: "mesh__mesh_convert" },
];

function migrationRefText(row: MigrationRow): string {
  switch (row.kind) {
    case "setting": return code(row.ref);
    case "tool": return code(row.ref);
    case "problemtype": return `[${code(row.ref)}](/guide/problemtypes)`;
    case "anchor": {
      const [page, anchor] = row.ref.split("#");
      return anchor ? `[${page} § ${anchor}](/guide/${page}#${anchor})` : `[${page}](/guide/${page})`;
    }
    case "none": return `[Known limitations](/guide/known-limitations)`;
  }
}

/** One "there → here" table for a migration page, generated from its rows. */
export function migrationReference(rows: readonly MigrationRow[]): string {
  const out = ["| There | Here | Reference |", "| --- | --- | --- |"];
  for (const row of rows) out.push(`| ${cell(row.from)} | ${cell(row.to)} | ${migrationRefText(row)} |`);
  return out.join("\n");
}

export interface ChooserRow {
  problem: string;
  /** A built-in problemtype id (see BUILTIN_PROBLEMTYPES in the mesh submodule). */
  id: string;
  fidelity: string;
  needs: string;
  /** `page` or `page#anchor` of the tutorial that shows it; "" when none does. */
  tutorial: string;
}

export const CHOOSER_ROWS: readonly ChooserRow[] = [
  { problem: "Will this bracket bend, yield or resonate?", id: "structural", fidelity: "Linear/nonlinear solid mechanics; verified against beam theory in the tutorial", needs: "Standard Kratos application set", tutorial: "tutorial-structural" },
  { problem: "What are its first mode shapes and frequencies?", id: "structural", fidelity: "Eigenvalue analysis on the structural case", needs: "Standard Kratos application set", tutorial: "tutorial-eigen" },
  { problem: "Does this building or rack withstand an earthquake?", id: "structural", fidelity: "Peaks of the vibration modes from a response spectrum (EN 1998-1 or a table), linear", needs: "Standard Kratos application set", tutorial: "" },
  { problem: "How does air or water flow through this passage?", id: "fluid", fidelity: "Incompressible Navier–Stokes, laminar model", needs: "FluidDynamicsApplication", tutorial: "tutorial-fluid" },
  { problem: "Turbulent flow past an obstacle — separation and wake?", id: "rans", fidelity: "RANS with k–ε/k–ω SST turbulence models", needs: "FluidDynamics + turbulence applications", tutorial: "tutorial-rans" },
  { problem: "Gas at speed, compressibility matters (low supersonic)?", id: "compressibleFluid", fidelity: "Compressible potential-flow formulation", needs: "CompressiblePotentialFlowApplication", tutorial: "" },
  { problem: "Free-surface or two-fluid sloshing/breaking?", id: "freeSurface", fidelity: "VOF-style free surface on the fluid solver", needs: "FluidDynamicsApplication", tutorial: "" },
  { problem: "Two fluids that must not mix (dam break, tanks)?", id: "twoFluids", fidelity: "Two-fluid level-set formulation", needs: "FluidDynamicsApplication", tutorial: "tutorial-two-fluids" },
  { problem: "How hot does this part get?", id: "convectionDiffusion", fidelity: "Transient/stable heat conduction with convection boundaries", needs: "ConvectionDiffusionApplication", tutorial: "tutorial-thermal" },
  { problem: "What is the capacitance, or how strong is the electric field?", id: "electrostatics", fidelity: "Steady field between electrodes, with several dielectrics", needs: "ConvectionDiffusionApplication", tutorial: "tutorial-two-spheres" },
  { problem: "How hot does a conductor get from its current?", id: "jouleHeating", fidelity: "Direct current, steady or over time, with a resistance that depends on temperature", needs: "ConvectionDiffusionApplication", tutorial: "tutorial-heated-wire" },
  { problem: "A heated plate in still air — natural convection?", id: "buoyancy", fidelity: "Boussinesq natural convection", needs: "FluidDynamicsApplication", tutorial: "" },
  { problem: "Chip on a heatsink in a duct — conjugate heat transfer?", id: "conjugateHeatTransfer", fidelity: "Coupled fluid/solid thermal solve", needs: "FluidDynamics + ConvectionDiffusion applications", tutorial: "" },
  { problem: "How do heat and deformation affect each other?", id: "thermoMechanical", fidelity: "Two-way thermal and structural coupling on a shared mesh", needs: "StructuralMechanics + ConvectionDiffusion applications", tutorial: "" },
  { problem: "Lift on a wing in inviscid flow?", id: "potentialFlow", fidelity: "Potential flow (no stall, no viscous drag — stated on the tutorial page)", needs: "PotentialFlowApplication", tutorial: "tutorial-potential-flow" },
  { problem: "Shallow water, floods, dam-break depth?", id: "shallowWater", fidelity: "Shallow-water equations", needs: "ShallowWaterApplication", tutorial: "tutorial-shallow-water" },
  { problem: "A flexible wall in a flow channel (FSI)?", id: "fsi", fidelity: "Partitioned ALE fluid–structure coupling (Mok benchmark tutorial)", needs: "FSIApplication", tutorial: "tutorial-fsi" },
  { problem: "Couple two existing solvers weakly?", id: "cosim", fidelity: "Weak/strong CoSimulation coupling over interfaces", needs: "CoSimulationApplication", tutorial: "tutorial-cosimulation" },
  { problem: "What happens when particles hit something that bends?", id: "demStructure", fidelity: "DEM particles and a moving shell or solid, coupled every step", needs: "DEMApplication, StructuralMechanicsApplication, CoSimulationApplication, MappingApplication", tutorial: "tutorial-ball-on-plate" },
  { problem: "Many queries of a trained case, fast?", id: "romStructural", fidelity: "POD-Galerkin ROM trained over sampled case values", needs: "RomApplication (+ TensorFlow only for ANN decoders)", tutorial: "" },
  { problem: "Lighten this part under load (topology/shape)?", id: "optimization", fidelity: "Structural optimization on design fields", needs: "StructuralMechanicsApplication", tutorial: "" },
  { problem: "A wind-tunnel virtual test of a body?", id: "fluid", fidelity: "Wind-tunnel wizard case on the fluid/RANS solvers", needs: "FluidDynamicsApplication", tutorial: "tutorial-wind-tunnel" },
  { problem: "Granular material, particles over walls?", id: "dem", fidelity: "DEM with FEM walls", needs: "DEMApplication", tutorial: "" },
  { problem: "Large-deformation soil/impact (MPM)?", id: "mpm", fidelity: "Material Point Method", needs: "MPMApplication", tutorial: "" },
  { problem: "Something this list does not cover", id: "", fidelity: "—", needs: "See Known limitations; a workspace `.js`/`.py` problemtype can add one", tutorial: "" },
];

// ---------------------------------------------------------------------------
// Keyboard shortcuts island (roadmap item 15): the customisable accelerators
// for getting-started.md, generated from menu.ts's own accel(id, fallback)
// calls cross-checked against keybindingsCore's SHORTCUT_COMMANDS — a menu
// id with no table row (unrebindable), a table row with no menu call, or a
// disagreeing default all fail the generator (and therefore the test).
// ---------------------------------------------------------------------------

export interface MenuAccelCall {
  id: string;
  /** The literal fallback, or null for a conditional (platform-split) one. */
  accelerator: string | null;
}

/** Every `accel("id", ...)` call in menu.ts source, in source order. */
export function menuAccelCalls(menuSource: string): MenuAccelCall[] {
  const calls: MenuAccelCall[] = [];
  for (const m of menuSource.matchAll(/accel\(\s*"([^"]+)"/g)) {
    const literal = new RegExp(`accel\\(\\s*"${m[1]}"\\s*,\\s*"([^"]*)"`).exec(menuSource);
    calls.push({ id: m[1], accelerator: literal?.[1] ?? null });
  }
  return calls;
}

function shortcutDisplay(accelerator: string): string {
  const shown = accelerator.replace(/CmdOrCtrl/g, "Ctrl");
  return shown.includes("`") ? `\`\` ${shown} \`\`` : code(shown);
}

/** The customisable-accelerators table for the guide, from the menu calls. */
export function shortcutReference(menuSource: string, commands: readonly ShortcutCommand[]): string {
  const calls = menuAccelCalls(menuSource);
  const byId = new Map(commands.map((c) => [c.id, c]));
  const seen = new Set<string>();
  for (const call of calls) {
    const cmd = byId.get(call.id);
    if (!cmd) throw new Error(`menu.ts accel("${call.id}") has no SHORTCUT_COMMANDS row — add one in keybindingsCore.ts`);
    if (call.accelerator !== null && call.accelerator !== cmd.defaultAccelerator) {
      throw new Error(`menu.ts default for "${call.id}" is "${call.accelerator}" but SHORTCUT_COMMANDS says "${cmd.defaultAccelerator}"`);
    }
    seen.add(call.id);
  }
  for (const cmd of commands) {
    if (!seen.has(cmd.id)) throw new Error(`SHORTCUT_COMMANDS "${cmd.id}" has no accel() call in menu.ts`);
  }
  const out = ["| Shortcut | Command | Menu |", "| --- | --- | --- |"];
  for (const cmd of commands) out.push(`| ${shortcutDisplay(cmd.defaultAccelerator)} | ${cell(cmd.label)} | ${cell(cmd.group)} |`);
  return out.join("\n");
}

/** The problem → problemtype table for the chooser page. */
export function problemtypeChooserReference(rows: readonly ChooserRow[]): string {
  const out = ["| Problem | Problemtype | Fidelity | Needs | Tutorial |", "| --- | --- | --- | --- | --- |"];
  for (const row of rows) {
    const tutorial = !row.tutorial
      ? "—"
      : row.tutorial.includes("#")
        ? (() => { const [p, a] = row.tutorial.split("#"); return `[${p}](/guide/${p}#${a})`; })()
        : `[${row.tutorial}](/guide/${row.tutorial})`;
    out.push(`| ${cell(row.problem)} | ${row.id ? code(row.id) : "—"} | ${cell(row.fidelity)} | ${cell(row.needs)} | ${tutorial} |`);
  }
  return out.join("\n");
}
