/**
 * Documentation screenshot generator — the KKSS counterpart of the cad
 * submodule's scripts/screenshots/ pipeline, but *more* end-to-end: instead
 * of a harness page fed with fixtures, it launches the REAL Electron app
 * (out/ layout) on real example files from the submodules and captures the
 * live windows with Playwright.
 *
 *   Session A  cad/examples/STP/bull.stp          → CAD viewer + panels + shell
 *   Session B  mesh/example/MDPA/double_arch.mdpa → mesh viewer + outline
 *   Session C  mesh/example/VTK/Main_0_6.vtk      → VTK timeline view
 *   Session D  no file                            → home screen (main menu)
 *
 * PNGs land in doc/public/screenshots/. Run bash tools/readme-gif.sh separately
 * to refresh the README animation from the fluid tutorial captures.
 *
 * Run (after a full `npm run build` at least once):
 *   env -u ELECTRON_RUN_AS_NODE xvfb-run -a npm run docs:screenshots
 *   npm run docs:screenshots -- --mesh-only  # mesh viewer/panels/timeline only
 *   npm run docs:screenshots -- --output-only # the bottom Output panel (terminals, Messages, Progress)
 *   npm run docs:screenshots -- --cad-only   # CAD viewer/panels/menus only
 *   npm run docs:screenshots -- --study-only # the study panel only
 *   npm run docs:screenshots -- --animations-only  # timeline GIFs for the fluid, FSI and CoSimulation tutorials only
 */
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { menu, launchApp, waitForMarkers, appWindow, closeApp, sleep, root, softwareGL } from "./e2eShared.mjs";

import { meshCommand } from "./viewerCommands.mjs";
import { jobsScenario } from "./jobs.e2e.mjs";
import { paletteScenario } from "./e2e/palette.mjs";
import { kratosStartupScenario } from "./kratosStartup.e2e.mjs";
import { manualTutorials, fitCadTutorials } from "./tutorials/manual.mjs";
import { captureAnimations } from "./tutorials/animations.mjs";
import { scriptedCapture } from "./tutorials/assistant.mjs";
import { mesh423Scenario } from "./e2e/mesh-423.mjs";
import { optimizationRunScenario } from "./e2e/optimization-run.mjs";

const OUT = path.join(root, "doc", "public", "screenshots");

/**
 * Every fixture is COPIED into the run's own temp tree before it is opened.
 * mesh 5.10.0 persists the open panels in `<stem>.kratosview.json`, so opening
 * a submodule's own example file leaves an artifact in the submodule working
 * tree — which would show up as an untracked file in the next submodule diff.
 */
const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-shots-"));
/** Copies a submodule fixture (or anything else, relative to the repo) and returns its temp path. */
const fixture = relative => {
  const dest = path.join(fixtureDir, path.basename(relative));
  fs.cpSync(path.join(root, relative), dest, { recursive: true });
  return dest;
};
// 2x pixel density, matching cad's deviceScaleFactor: 2 retina PNGs.
const EXTRA_ARGS = ["--force-device-scale-factor=2"];

/**
 * One throwaway profile shared by all four sessions, in order.
 *
 * Two reasons it must be isolated rather than the real ~/.config/kkss: the home
 * screen now lists recent files, so a committed PNG would otherwise capture
 * whatever the person regenerating it had open; and a fresh profile means
 * default theme/zoom/viewer settings, so the shots are reproducible rather than
 * reflecting one developer's preferences. Sharing it *across* sessions is what
 * makes Session D deterministic: A, B and C open bull.stp, double_arch.mdpa and
 * Main_0_6.vtk, so the home screen then shows exactly those three.
 */
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-docs-profile-"));
// The meshio++ FE generation gets its own profile: the shared one's recents list
// feeds the home-screen shot, and a second CAD document would displace bull.stp.
const meshioppProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-docs-meshiopp-"));
// The copied fixtures go in the profile's own temp tree, so one cleanup covers both.
const cleanupDirs = () => {
  for (const dir of [profileDir, meshioppProfileDir, fixtureDir]) fs.rmSync(dir, { recursive: true, force: true });
};

fs.mkdirSync(OUT, { recursive: true });

const warnings = [];

/** Full-page or element (`sel`) screenshot; element shots warn-only. */
async function shoot(page, file, sel) {
  const dest = path.join(OUT, file);
  try {
    if (sel) await page.locator(sel).screenshot({ path: dest });
    else await page.screenshot({ path: dest });
    console.log(`shot ${file}`);
  } catch (err) {
    if (sel) {
      warnings.push(`${file}: ${err instanceof Error ? err.message.split("\n")[0] : err}`);
    } else {
      throw err;
    }
  }
}

/**
 * Whole-window viewer shot. Deliberately the full page, not an element clip:
 * `#app` means different things in the two viewers — mesh's is the page root,
 * but cad's is only the canvas area inside `#layout`, so clipping to it would
 * silently crop cad's menubar and its `#side` panel column. With the window
 * sized and the scale pinned (`prepareWindow`), the page IS the window.
 */
/**
 * Wait until a mesh page has really finished loading: the loading cover is gone,
 * the status bar reports the model counts, and the render canvas fills its
 * pane (prepareWindow resizes the window, and the viewers reframe on a
 * ResizeObserver tick — a shot taken before that shows a partial viewport).
 */
async function settleMesh(page) {
  await page.waitForFunction(() => {
    const loading = document.getElementById("loading");
    if (loading && getComputedStyle(loading).display !== "none" && !loading.hidden) return false;
    const counts = document.getElementById("sb-count-model");
    if (!counts || counts.hidden || !counts.textContent) return false;
    const main = document.getElementById("main");
    const canvas = main && main.querySelector("canvas");
    if (!main || !canvas) return false;
    const m = (canvas.parentElement || main).getBoundingClientRect();
    const c = canvas.getBoundingClientRect();
    return c.width >= m.width * 0.9 && c.height >= m.height * 0.9;
  }, null, { timeout: 60_000 });
  await sleep(1_500);
}

async function shootViewer(page, file) {
  await page.screenshot({ path: path.join(OUT, file) });
  console.log(`shot ${file}`);
}

/** Click a selector if present (panel toggles); ignore absence. */
async function click(page, sel) {
  try {
    await page.locator(sel).click({ timeout: 3_000 });
    await sleep(400);
  } catch {
    warnings.push(`click ${sel} skipped`);
  }
}

/** Runs a mesh command wherever the ribbon keeps it; ignore absence like `click`. */
async function runMesh(page, action) {
  try {
    await meshCommand(page, action);
    await sleep(400);
  } catch (err) {
    warnings.push(`command ${action} skipped: ${err.message.split("\n")[0]}`);
  }
}

/** The viewer with several sidebar sections open together, each added from the icons on the left. */
async function shootTogether(page, file, first, others) {
  await page.locator(".panel-tools select").selectOption(first);
  for (const id of others) await page.locator(`.panel-rail [data-panel="${id}"]`).click();
  await page.mouse.move(0, 0);
  await sleep(500);
  await shootViewer(page, file);
}

/** The ribbon with one section's list open, and the top of the view under it. */
async function shootSection(page, file, section) {
  const title = page.locator(`.ribbon-section[data-section="${section}"]`);
  await title.click();
  const list = page.locator(`.ribbon-section-menu[data-section="${section}"]`);
  await list.waitFor();
  await sleep(300);
  const [bar, menu, view] = await Promise.all([page.locator("#ribbon").boundingBox(), list.boundingBox(), page.evaluate(() => innerWidth)]);
  await page.screenshot({ path: path.join(OUT, file), clip: { x: 0, y: bar.y, width: Math.min(1100, view), height: menu.y + menu.height + 16 - bar.y } });
  console.log(`shot ${file}`);
  await title.click();
}

/**
 * The viewers' chrome grew with cad 1.2 / mesh 3.0 (toolbar dropdowns, the
 * one-row nav dock with its inline Clip group and ⋯ popover), and no longer
 * fits the default 1360×860 window — the nav dock and the sidebar labels clip.
 *
 * The fix is a bigger capture window, NOT a smaller interface scale: measured
 * against the running app, `setZoomFactor` scales the rendered content but the
 * mode views' layout viewport stays at the same CSS-pixel count, so a
 * zoomed-out view paints into only that fraction of its bounds and the shot
 * comes back framed in dead space.
 *
 * Use the same dimensions for both viewer captures. Open each panel from
 * the rail before taking its element screenshot, including Advanced tools.
 */
const SHOT_SIZE = { width: 1760, height: 1600 };

/**
 * Sizes the window for capture and pins the interface scale to 100%.
 *
 * The scale matters because it is persisted (`uiZoom`): without pinning it, a
 * run would inherit whatever the developer last set, and a zoomed-out view
 * leaves an unpainted band — `setZoomFactor` scales the rendered content while
 * the view's layout viewport stays at the same CSS-pixel count, so the page
 * covers only that fraction of its bounds. Whatever scale was found is put
 * back before the session ends, so generating docs never rewrites the user's
 * own preference.
 */
async function prepareWindow(app, deadline, size = SHOT_SIZE) {
  await app.evaluate(async ({ BaseWindow }, size) => {
    // One BaseWindow hosts every view (app/main/windows.ts); its own resize
    // listener re-runs layout(), so the views follow.
    const win = BaseWindow.getAllWindows()[0];
    if (win) win.setContentSize(size.width, size.height);
  }, size);
  const shell = await appWindow(app, "/renderer/shell/", deadline);
  const previousZoom = await shell.locator("#zoom-select").inputValue();
  if (previousZoom !== "1") await shell.selectOption("#zoom-select", "1");
  await sleep(800); // relayout + the viewers' ResizeObserver reframing
  return { shell, previousZoom };
}

async function restoreWindow(prepared) {
  if (!prepared || prepared.previousZoom === "1") return;
  try {
    await prepared.shell.selectOption("#zoom-select", prepared.previousZoom);
    await sleep(400); // let the stateStore write land before the app closes
  } catch {
    warnings.push(`could not restore the interface scale to ${prepared.previousZoom}`);
  }
}

// ---- Session A: CAD mode on bull.stp ----------------------------------------

async function sessionCad() {
  const { app, output } = await launchApp(fixture("cad/examples/STP/bull.stp"), { extraArgs: EXTRA_ARGS, userDataDir: profileDir });
  const deadline = Date.now() + 120_000;
  let prepared;
  try {
    await waitForMarkers(output, ["[cad] host → webview: geometry", "[cad] host → webview: tree"], deadline);
    const page = await appWindow(app, "/renderer/cad/", deadline);
    await page.waitForSelector("#app", { state: "attached", timeout: 15_000 });
    await sleep(2_500); // let the geometry decode + first frames render
    prepared = await prepareWindow(app, deadline);

    await shootViewer(page, "cad-viewer.png");
    await shoot(page, "cad-ribbon.png", "#ribbon");
    await shootSection(page, "cad-ribbon-section.png", "model/Features");
    await shootTogether(page, "cad-multi.png", "tree-panel", ["parts-panel", "layers-panel", "edits-panel"]);
    await shoot(page, "cad-view-controls.png", "#view-controls");
    await page.locator('.panel-tools select').selectOption('edits-panel');
    await shoot(page, "cad-edits-panel.png", "#edits-panel");
    await page.locator('.panel-tools select').selectOption('parts-panel');
    await shoot(page, "cad-parts-panel.png", "#parts-panel");
    await page.locator('.panel-tools select').selectOption('meshing-panel');
    await shoot(page, "cad-fe-mesh-panel.png", "#meshing-panel");

    // The components tree (#tree-panel) is open by default for B-rep sources —
    // don't "helpfully" click #tree-toggle first, that closes it.
    await page.locator('.panel-tools select').selectOption('tree-panel');
    await shoot(page, "cad-components-tree.png", "#tree-panel");

    // cad 3.32.0's Surface Tools panel lives inside the collapsed Advanced
    // group and only shows for a STEP/IGES source (bull.stp qualifies). The
    // actions need native dialogs, so this is the panel as it opens.
    await page.locator('.panel-tools select').selectOption('advanced-group');
    if (await page.evaluate(() => document.getElementById("advanced-group")?.classList.contains("collapsed") ?? false)) {
      await click(page, "#advanced-header > .panel-chevron");
      await sleep(300);
    }
    await shoot(page, "cad-surface-tools.png", "#surface-tools-panel");

    await click(page, "#file-menu");
    await shoot(page, "cad-file-menu.png", "#file-dropdown");

    // The shell toolbar (mode toggle + Open), from its own view.
    await shoot(await appWindow(app, "/renderer/shell/", deadline), "shell-toolbar.png");
  } finally {
    await restoreWindow(prepared);
    await closeApp(app);
  }
}

// ---- Session A2: CAD FE Mesh with the meshio++ volume engine ----------------

async function sessionCadMeshiopp() {
  const { app, output } = await launchApp(fixture("cad/examples/STP/block.stp"), { extraArgs: EXTRA_ARGS, userDataDir: meshioppProfileDir });
  const deadline = Date.now() + 180_000;
  let prepared;
  try {
    await waitForMarkers(output, ["[cad] host → webview: geometry", "[cad] host → webview: tree"], deadline);
    const page = await appWindow(app, "/renderer/cad/", deadline);
    await page.waitForSelector("#app", { state: "attached", timeout: 15_000 });
    await sleep(2_500);
    prepared = await prepareWindow(app, deadline);

    // A real generation: block.stp is a 3×4×5 box, and 2 mm is the probe's
    // target size (8 mm coarse at the default two levels), so the shot shows
    // the engine's own facts rather than a staged response. Size max lives in
    // the collapsed Advanced settings group.
    await page.locator('.panel-tools select').selectOption('meshing-panel');
    await page.locator(".meshing-section-header", { hasText: "Advanced settings" }).click();
    await sleep(250);
    const sizeMax = page.locator('#meshing-panel label.ui-field', { hasText: 'Size max' }).locator('input');
    await sizeMax.fill('2');
    await sizeMax.press('Tab');
    await page.evaluate(() => {
      for (const el of document.querySelectorAll("#meshing-panel select")) {
        if ([...el.options].some((o) => o.value === "meshiopp")) {
          el.value = "meshiopp";
          el.dispatchEvent(new Event("change", { bubbles: true }));
          return;
        }
      }
      throw new Error("meshiopp engine option not found");
    });
    await click(page, "#meshing-generate");
    await page.waitForFunction(
      () => document.getElementById("meshing-status")?.textContent?.includes("Meshio++:") ?? false,
      undefined,
      { timeout: 150_000 },
    );
    // Collapse Advanced so the shot frames the engine choice and its readout.
    await page.locator(".meshing-section-header", { hasText: "Advanced settings" }).click();
    await sleep(650);
    await shoot(page, "cad-fe-mesh-meshiopp.png", "#meshing-panel");
  } finally {
    await restoreWindow(prepared);
    await closeApp(app);
  }
}

// ---- Session B: mesh mode on an MDPA model ----------------------------------

async function sessionMdpa() {
  const { app, output } = await launchApp(fixture("mesh/example/MDPA/double_arch.mdpa"), { extraArgs: EXTRA_ARGS, userDataDir: profileDir });
  const deadline = Date.now() + 90_000;
  let prepared;
  try {
    await waitForMarkers(output, ["[mesh] host → webview: model", "[mesh] host → webview: opState"], deadline);
    const page = await appWindow(app, "/renderer/mesh/", deadline);
    await page.waitForSelector("#app", { state: "attached", timeout: 15_000 });
    await sleep(2_500);
    prepared = await prepareWindow(app, deadline);
    await settleMesh(page);

    await page.locator('.panel-tools select').selectOption('layers');
    await page.mouse.move(0, 0);
    await sleep(350);
    await shootViewer(page, "mesh-viewer.png");
    await shoot(page, "mesh-outline.png", "#sidebar");
    await shoot(page, "mesh-ribbon.png", "#ribbon");
    await shootSection(page, "mesh-ribbon-section.png", "view/Display");
    await shootTogether(page, "mesh-multi.png", "layers", ["edit", "variables"]);
    await page.locator(".panel-tools select").selectOption("layers");

    await runMesh(page, "selection");
    await shoot(page, "mesh-selection.png", "#selection-panel");
    await runMesh(page, "selection");

    // mesh 5.40.0: Adapt tetrahedra (size field) is the second form in the
    // collapsed Remeshing subsection; open both for the element shot.
    await page.locator('.panel-tools select').selectOption('mesh-mod');
    await click(page, '[data-subsection="remeshing"] > .sb-subsection-header');
    await sleep(250);
    await click(page, "#av-form > .edit-form-title");
    await sleep(250);
    // The default 272 px sidebar clips this form's widest rows (preserve
    // boundary/features); widen it to the width a user would drag for a
    // five-field row, then shoot the form itself.
    await page.evaluate(() => {
      document.getElementById("sidebar").style.width = "400px";
      document.documentElement.style.setProperty("--side-width", "400px");
    });
    await sleep(200);
    await shoot(page, "mesh-adapt-form.png", "#av-form");

  } finally {
    await restoreWindow(prepared);
    await closeApp(app);
  }
}

// A property-bearing frame makes the authoring controls visible in the guide.
async function sessionProperties() {
  const { app, output } = await launchApp(fixture("mesh/example/MDPA/portal_frame.mdpa"), { extraArgs: EXTRA_ARGS, userDataDir: profileDir });
  const deadline = Date.now() + 90_000;
  let prepared;
  try {
    await waitForMarkers(output, ["[mesh] host → webview: model"], deadline);
    const page = await appWindow(app, "/renderer/mesh/", deadline);
    prepared = await prepareWindow(app, deadline);
    await runMesh(page, "propertiesEditor");
    await shoot(page, "mesh-properties.png", "#properties-panel");
  } finally {
    await restoreWindow(prepared);
    await closeApp(app);
  }
}

// ---- Session B2: mesh Problemtype sidebar on the Kratos 3D hook -------------
//
// Documents the mesh 5.11.0 problemtype families (Structural Optimization,
// the four ROM trainers, strong CoSimulation) against OptimizationApplication's
// own 3D hook case from ~/src/Examples: a tetrahedral SmallDisplacementElement3D4N
// volume mesh whose SubModelParts are named exactly what the panels talk about
// (domain, design_surface_1, main_load_1, support_*, tip_1, non_design_*), plus
// its implicit-vertex-morphing optimization_parameters.json and a solver-written
// summary (the mesh submodule's own gradient-projection fixture) for the
// Optimization progress panel. Each stage launches with a seeded
// `<stem>.kratoscase.json` so the sidebar renders populated forms. The outline's
// default visibility keeps the shaded boundary skin shown (the tetra block is
// hidden behind those real surface parts) — the prettiest honest mesh view, so
// the harness leaves it as the viewer opens it. Skips cleanly where
// ~/src/Examples is absent (CI): the committed PNGs stay as they are.
// `--disable-gpu` pins the renderer to software GL: on GPU-composited
// desktops the vtk.js scene build can lose its WebGL context mid-build
// (observed on a GL-flaky workstation, where the unhandled exception left
// `#app { display:none }` behind), while SwiftShader produces identical doc
// frames deterministically.
const PROBLEMTYPE_EXAMPLES = () => path.join(os.homedir(), "src", "Examples");
const HOOK_SUBDIR = path.join("optimization_application", "use_cases", "3d_hook");
const problemaState = () => ({
  version: 1,
  values: {},
  assignments: [],
  materials: [],
  output: { format: "ascii", controlType: "step", interval: 1, nodalVariables: [] },
});

async function shotProblemtypeStage(name, problemtypeId, caseStateFile) {
  const stage = path.join(fixtureDir, name);
  fs.mkdirSync(stage, { recursive: true });
  fs.cpSync(path.join(PROBLEMTYPE_EXAMPLES(), HOOK_SUBDIR, "hook.mdpa"), path.join(stage, "hook.mdpa"));
  fs.writeFileSync(path.join(stage, "hook.kratoscase.json"),
    JSON.stringify({ ...problemaState(), problemtypeId, ...caseStateFile }, null, 2));
  const { app, output } = await launchApp(path.join(stage, "hook.mdpa"), { extraArgs: [...EXTRA_ARGS, "--disable-gpu"], userDataDir: profileDir });
  const deadline = Date.now() + 180_000;
  let prepared;
  try {
    await waitForMarkers(output, ["[mesh] host → webview: model"], deadline);
    const page = await appWindow(app, "/renderer/mesh/", deadline);
    // The first `progress` message hides `#app` behind the loading overlay
    // until the model is applied to the scene; the selects live inside it.
    await page.waitForFunction(() => getComputedStyle(document.querySelector("#app")).display !== "none", null, { timeout: 60_000 });
    await page.locator('.panel-tools select').selectOption('problemtype');
    await page.waitForSelector("#pt-select", { state: "visible", timeout: 20_000 });
    await sleep(1_200);
    // Resolution: a larger frame just for these captures — at the shared 2×
    // device scale the full-window PNGs come out ~4400×3800, so the sidebar
    // cards and the hook render at full doc legibility.
    prepared = await prepareWindow(app, deadline, { width: 2200, height: 1900 });
    await sleep(400);
    await page.selectOption("#pt-select", problemtypeId);
    await page.waitForFunction(() => document.querySelectorAll("#pt-collections .pt-card, #pt-forms .pt-card").length > 0, null, { timeout: 20_000 });
    await sleep(2_500); // scene settle (a 10 MB tetra mesh) before framing
    await click(page, "#nav-fit"); // fit the whole model deterministically
    await page.keyboard.press("i"); // the isometric corner view (`1–6`/`i` presets)
    await sleep(800); // snap + repaint
    return { page, caseDir: stage, close: async () => { await restoreWindow(prepared); await closeApp(app); } };
  } catch (err) {
    try { await restoreWindow(prepared); await closeApp(app); } catch { /* surface the real error */ }
    throw err;
  }
}

/** Expands the `.pt-card` whose title label matches, inside the given host. */
async function expandProblemtypeCards(page, titles) {
  await page.evaluate((wanted) => {
    for (const title of document.querySelectorAll("#pt-forms .pt-card > .edit-form-title, #pt-collections .pt-card > .edit-form-title")) {
      const label = title.querySelector(".pt-card-title")?.textContent ?? title.textContent ?? "";
      if (wanted.includes(label)) title.click();
    }
  }, titles);
  await sleep(600);
}

/**
 * Layer un-hide helper for meshes whose visibility defaults hide a needed
 * block (a shell `3D4N` mesh decodes to a volume, so upstream's outline
 * default hides it behind surface blocks). The 3D hook needs no un-hide —
 * its shaded boundary skin is the intended view — but the helper stays so a
 * future fixture with the same shape can still be framed honestly.
 */
async function ensureBlockVisible(page, labelPart) {
  await page.evaluate((part) => {
    for (const row of document.querySelectorAll("#sidebar label")) {
      const text = row.textContent ?? "";
      if (text.includes(part)) {
        const box = row.querySelector("input[type=checkbox]");
        if (box && !box.checked) box.click();
        return;
      }
    }
  }, labelPart);
  await sleep(900); // scene re-render
}

/**
 * Scrolls the mesh viewer's sidebar so `wanted` (a container id or a card
 * title) is at the top — the sidebar is its own scroll container, the mesh
 * view on the right never moves. `shootFull` then takes a WHOLE-WINDOW shot:
 * problemtype panel left, the loaded mesh right (side-by-side context, as in
 * the other viewer figures), with the pointer parked off the chrome.
 */
async function ptScroll(page, wanted) {
  await page.evaluate((key) => {
    if (key.startsWith("#")) {
      document.querySelector(key)?.scrollIntoView({ block: "start" });
      return;
    }
    for (const card of document.querySelectorAll("#pt-forms .pt-card, #pt-collections .pt-card")) {
      const label = card.querySelector(".pt-card-title")?.textContent ?? "";
      if (label === key) { card.scrollIntoView({ block: "start" }); break; }
    }
  }, wanted);
  await sleep(500);
}

const shootFull = async (page, file) => {
  await page.mouse.move(0, 0);
  await sleep(300);
  await shootViewer(page, file);
};

async function sessionProblemtypes() {
  const paramsSrc = path.join(PROBLEMTYPE_EXAMPLES(), HOOK_SUBDIR, "implicit_vertex_morphing", "optimization_parameters.json");
  const summarySrc = path.join(root, "mesh-host", "src", "test", "fixtures", "optimization", "gradient_projection_cut.csv");
  const meshSrc = path.join(PROBLEMTYPE_EXAMPLES(), HOOK_SUBDIR, "hook.mdpa");
  for (const f of [meshSrc, paramsSrc, summarySrc]) {
    if (!fs.existsSync(f)) {
      warnings.push(`problemtypes session skipped: missing ${f}`);
      return;
    }
  }

  // 1 — Structural Optimization: seeded responses/controls/constraints, then
  // the progress panel fed by the hook's own optimization_parameters.json +
  // the solver summary fixture.
  {
    const { page, caseDir, close } = await shotProblemtypeStage("opt-optimization", "optimization", {
      values: {
        algorithm: { algorithmType: "algorithm_gradient_projection" },
      },
      // A real primal load on the hook's own load face clears the preflight
      // "strain-energy needs a loaded primal" finding the seeded template
      // would otherwise show in the committed solver-cards figure.
      assignments: [{ conditionId: "surfacePressure", smpPath: "main_load_1", values: {} }],
      collections: {
        responses: [
          { name: "mass", type: "mass", parts: [], values: {} },
          { name: "strain_energy", type: "strainEnergy", parts: [], values: {} },
        ],
        controls: [{ name: "shape_control", type: "shape", parts: ["design_surface_1"], values: {} }],
        constraints: [{ name: "mass_limit", type: "limit", parts: [], values: { response: "mass", relation: "<=", refMode: "initial" } }],
      },
    });
    try {
      // Full window: Setup collections left, mesh right.
      await ptScroll(page, "#pt-collections");
      await shootFull(page, "problemtype-optimization.png");
      // Detail crop: the three setup collections alone.
      await shoot(page, "problemtype-optimization-setup.png", "#pt-collections");
      await expandProblemtypeCards(page, ["Optimization"]);
      await ptScroll(page, "Optimization");
      await shootFull(page, "problemtype-optimization-algorithm.png");

      // The staged case: the optimizer's own document names summary.csv.
      fs.cpSync(paramsSrc, path.join(caseDir, "optimization_parameters.json"));
      fs.cpSync(summarySrc, path.join(caseDir, "summary.csv"));
      await runMesh(page, "optimizationProgress");
      await page.waitForSelector("#optimization-panel", { state: "visible", timeout: 20_000 });
      await sleep(1_500);
      // Panel docked left with the real objective/constraint charts; the
      // whole window for the mesh context (no element clip).
      await shootFull(page, "problemtype-optimization-progress.png");
    } finally { await close(); }
  }

  // 2 — ROM · Structural Mechanics over a young-modulus material parameter.
  {
    const { page, close } = await shotProblemtypeStage("opt-rom", "romStructural", {
      materials: [{ smpPath: "domain", lawId: "linear_elastic_3d", values: { YOUNG_MODULUS: 210000, DENSITY: 7850, POISSON_RATIO: 0.3 } }],
      collections: {
        parameters: [{ name: "young_modulus", type: "range", parts: [], values: { target: "material:domain/YOUNG_MODULUS", min: 150000, max: 250000 } }],
      },
    });
    try {
      await expandProblemtypeCards(page, ["Reduced-order model", "Sampling"]);
      await ptScroll(page, "Reduced-order model");
      await shootFull(page, "problemtype-rom.png");
      await shoot(page, "problemtype-rom-parameters.png", "#pt-collections");
    } finally { await close(); }
  }

  // 3 — Generic Coupling (CoSimulation): strong coupling options over the
  // hook's real boundary parts (the load face as the fluid side, the tip as
  // the structure side).
  {
    const { page, close } = await shotProblemtypeStage("opt-cosim", "cosim", {
      values: {
        coupling: {
          couplingType: "strong",
          numCouplingIterations: 10,
          absTolerance: 1e-5,
          relTolerance: 1e-5,
          accelerator: "mvqn",
          predictor: "linear",
          mapperType: "nearest_element",
          aleMesh: true,
          meshSolver: "structural_similarity",
        },
      },
      assignments: [
        { conditionId: "fluidInterface", smpPath: "main_load_1", values: {} },
        { conditionId: "structureInterface", smpPath: "tip_1", values: {} },
      ],
    });
    try {
      await ptScroll(page, "Coupling");
      await shootFull(page, "problemtype-coupling.png");
    } finally { await close(); }
  }
}

// ---- Session C: mesh mode on a VTK time series --------------------------------

async function sessionVtk() {
  const { app, output } = await launchApp(fixture("mesh/example/VTK/Main_0_6.vtk"), { extraArgs: EXTRA_ARGS, userDataDir: profileDir });
  const deadline = Date.now() + 90_000;
  let prepared;
  try {
    await waitForMarkers(output, ["[mesh] host → webview: vtkGroup", "[mesh] host → webview: vtkFrame"], deadline);
    const page = await appWindow(app, "/renderer/mesh/", deadline);
    await page.waitForSelector("#app", { state: "attached", timeout: 15_000 });
    await sleep(2_500);
    prepared = await prepareWindow(app, deadline);
    await settleMesh(page);
    // The timeline frame is framed against the pre-resize viewport; re-frame.
    await runMesh(page, "reset");
    await page.mouse.move(700, 600); // off the toolbar: no hover highlight in the shot
    await sleep(1_200);

    await shootViewer(page, "mesh-vtk-timeline.png");
  } finally {
    await restoreWindow(prepared);
    await closeApp(app);
  }
}

// ---- Session D: home screen (no file argument) --------------------------------

async function sessionHome() {
  const { app } = await launchApp(undefined, { extraArgs: EXTRA_ARGS, userDataDir: profileDir });
  const deadline = Date.now() + 60_000;
  try {
    const page = await appWindow(app, "/renderer/home/", deadline);
    await page.waitForSelector(".menu-btn", { timeout: 15_000 });
    // Park the pointer off the menu: the recents block shifts this centered
    // column upward, which otherwise leaves whichever button sits under the
    // default cursor position hover-highlighted in the committed PNG.
    await page.mouse.move(0, 0);
    await sleep(800);
    await shoot(page, "home-screen.png");

    // The Settings page, opened the way a user does (the same MenuItem.click()
    // handler as Ctrl+,), then a light-theme shot of the home screen driven
    // through it. The profile is this script's temp one, so nothing leaks.
    await app.evaluate(({ Menu }) => {
      const settings = Menu.getApplicationMenu().items.find((i) => i.label === "&Settings");
      settings.submenu.items.find((i) => i.label === "Open Settings…").click();
    });
    const settings = await appWindow(app, "/renderer/settings/", deadline);
    await settings.waitForSelector('.row[data-id="appearance.uiTheme"]', { timeout: 15_000 });
    await settings.mouse.move(0, 0);
    await sleep(600);
    await shoot(settings, "settings.png");
    await settings.selectOption('.row[data-id="appearance.uiTheme"] select', "light");
    await page.waitForFunction(() => document.body.classList.contains("vscode-light"), null, { timeout: 10_000 });
    await sleep(600);
    await shoot(page, "home-screen-light.png");
    await settings.selectOption('.row[data-id="appearance.uiTheme"] select', "dark");
  } finally {
    await closeApp(app);
  }
}

// A seeded local study exposes the actual quantity form without launching a solver.
async function sessionHomeWorkflow() {
  const project = path.join(profileDir, "Cantilever study");
  fs.mkdirSync(path.join(project, ".kkss"), { recursive: true });
  const profile = path.join(profileDir, "workflow-profile"); fs.mkdirSync(profile);
  fs.writeFileSync(path.join(profile, "state.json"), JSON.stringify({ uiTheme: "dark", projectRoot: project }));
  fs.writeFileSync(path.join(project, ".kkss/project.json"), JSON.stringify({ version: 1, id: "docs", revision: 1,
    activeStudyId: "baseline", activeRunId: "example-run", queue: { paused: true, tasks: [] },
    studies: [{ id: "baseline", name: "Cantilever", source: { kind: "project", path: "beam.step", revision: "example" }, meshing: {}, caseSettings: {},
      runs: [{ id: "example-run", studyId: "baseline", directory: ".kkss/runs/example-run", state: "succeeded", artifacts: [] }] }] }));
  const { app } = await launchApp(undefined, { extraArgs: EXTRA_ARGS, userDataDir: profile });
  try {
    const page = await appWindow(app, "/renderer/home/", Date.now() + 60000);
    await page.locator("#study-evaluate-quantity:enabled").click();
    await page.locator("#workflow-input-unit").fill("m");
    await page.locator("#workflow-form-title").click();
    await page.mouse.move(0, 0);
    await shoot(page, "home-workflow-form.png");
    await page.locator("#workflow-form .btn-secondary").click();
    await page.locator("#workflow").evaluate(element => { element.scrollTop = element.scrollHeight; });
    await page.waitForTimeout(250);
    await page.locator("#study-refinement:enabled").click();
    await page.locator("#workflow-form-title").click();
    await page.mouse.move(0, 0);
    await shoot(page, "home-refinement-form.png");
  } finally { await closeApp(app); }
}

async function sessionTutorialPicker() {
  const { app } = await launchApp(undefined, { extraArgs: EXTRA_ARGS, userDataDir: profileDir });
  try {
    const deadline = Date.now() + 60000;
    await appWindow(app, "/renderer/shell/", deadline);
    await menu(app, "Example gallery…");
    const page = await appWindow(app, "/renderer/picker/", deadline);
    await page.getByText("Structural cantilever", { exact: true }).first().waitFor();
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find(win => win.webContents.getURL().includes("/renderer/picker/")).setContentSize(1020, 752);
    });
    const cards = page.locator(".gallery-card");
    await page.locator(".gallery-card img").evaluateAll(images => Promise.all(images.map(img => img.decode())));
    if (!(await cards.evaluateAll(items => items.every(card => card.offsetHeight > 150)))) {
      throw new Error("Gallery cards collapsed");
    }
    await page.mouse.move(2, 2);
    await shoot(page, "examples-picker.png");
    const search = page.locator("#gallery-search");
    const family = page.locator("#gallery-family");
    await family.selectOption("Contact mechanics");
    await page.getByText("Hertz contact on a rigid plane", { exact: true }).waitFor();
    await shoot(page, "examples-contact.png");
    await search.fill("frictionless, hyperelastic");
    if (await cards.count() !== 2) throw new Error("Missing hyperelastic contact cases");
    await family.selectOption("");
    await search.fill("hydraulics, channel");
    await page.getByText("Wave past a backward step", { exact: true }).waitFor();
    await page.getByText("Mac Donald hydraulic jump", { exact: true }).waitFor();
    await search.fill("compressible, riemann");
    await page.getByText("Sod shock tube", { exact: true }).waitFor();
    await search.fill("slab, heat flux");
    await page.getByText("Transient wall cooling", { exact: true }).waitFor();
    await search.fill("FSI, MVQN");
    await page.getByText("Flexible wall in a channel", { exact: true }).waitFor();
    await search.fill("CFD, Poiseuille");
    await page.getByText("Pressure-driven pipe startup", { exact: true }).waitFor();
    await search.fill("injection, pore pressure");
    await page.getByText("Pumping into a fracture network", { exact: true }).waitFor();
    await search.fill("nonlinear, torsion");
    await page.getByText("Bathe and Bolourchi curved cantilever", { exact: true }).waitFor();
    await search.fill("truss, prescribed displacement");
    await page.getByText("Two-bar truss snap-through", { exact: true }).waitFor();
    await search.fill("static, pressure load");
    await page.getByText("Structural cantilever", { exact: true }).waitFor();
    await search.fill("static, pressure load, nonexistent");
    await page.locator("#gallery-cards p").filter({ hasText: "nonexistent" }).waitFor();
    await search.fill("");
    await page.locator("#gallery-family").selectOption("Potential flow");
    await page.getByText("Structural cantilever", { exact: true }).first().waitFor({ state: "detached" });
    await page.locator("#gallery-search").fill("no matches here");
    await page.locator("#gallery-cards p").waitFor();
    await page.locator("#gallery-search").fill("NACA 0012");
    await page.getByText("Transonic NACA 0012", { exact: true }).waitFor();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowRight");
    if (await cards.count() !== 2 || !await cards.nth(1).evaluate(card => card === document.activeElement)) {
      throw new Error("Gallery filtering or navigation failed");
    }
    // Exercise the filtered selection without granting network access.
    await app.evaluate(({ app, dialog }) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [app.getPath("temp")] });
      dialog.showMessageBox = async options => {
        app.galleryConfirmation = options.detail;
        return { response: 1 };
      };
    });
    await Promise.race([page.waitForEvent("close"), page.keyboard.press("Enter")]);
    const confirmation = await app.evaluate(({ app }) => app.galleryConfirmation);
    if (!confirmation?.includes("naca0012_transonic_scheme")) {
      throw new Error("Filtered selection did not request the transonic case");
    }
  } finally { await closeApp(app); }
}

async function sessionCommandFinder() {
  for (const [mode, source, query, target] of [
    ["cad", "cad/examples/STP/bull.stp", "Fillet", '[data-item="op:fillet"]'],
    ["mesh", "mesh/example/MDPA/double_arch.mdpa", "Quality", '[data-ribbon-action="quality"], [data-item="quality"], [data-action="quality"]'],
  ]) {
    const { app, output } = await launchApp(fixture(source), { extraArgs: softwareGL, userDataDir: profileDir });
    try {
      const deadline = Date.now() + 90000;
      await waitForMarkers(output, [mode === "cad" ? "[cad] host → webview: tree" : "[mesh] host → webview: opState"], deadline);
      const { shell } = await prepareWindow(app, deadline, { width: 1440, height: 900 });
      const viewer = await appWindow(app, "/renderer/" + mode + "/", deadline);
      await viewer.locator(".ribbon-tab:visible, #toolbar button:visible").first().waitFor({ timeout: 60000 });
      if (mode === "cad") await shoot(shell, "shell-toolbar.png");
      await shell.locator("#find-command").click();
      const picker = await appWindow(app, "/renderer/picker/", deadline);
      await picker.locator("#picker-input").fill(query);
      await picker.locator(".picker-item.selected").getByText(query, { exact: true }).waitFor({ timeout: 10000 });
      if (mode === "cad") await shoot(picker, "command-finder.png");
      await viewer.evaluate((selector) => {
        document.addEventListener("click", event => {
          if (event.target.closest(selector)) document.body.dataset.ranCommand = "yes";
        }, true);
      }, target);
      await Promise.race([picker.waitForEvent("close"), picker.keyboard.press("Enter")]);
      await viewer.waitForFunction(selector =>
        Array.from(document.querySelectorAll(selector)).some(el => el.offsetWidth && el.getAnimations().length),
        target, { timeout: 7000 });
      if (await viewer.locator("body").getAttribute("data-ran-command")) throw new Error("Finder executed the command");
      if (mode === "cad") await shoot(viewer, "command-highlight.png");
      console.log("Located", mode, query);
    } finally { await closeApp(app); }
  }
}

if (process.argv.includes("--command-finder-only")) {
  try { await sessionCommandFinder(); }
  finally { cleanupDirs(); }
  process.exit(0);
}
if (process.argv.includes("--tutorial-picker-only")) {
  try { await sessionTutorialPicker(); }
  finally { cleanupDirs(); }
  process.exit(0);
}
if (process.argv.includes("--home-workflow-only")) {
  try { await sessionHomeWorkflow(); }
  finally { cleanupDirs(); }
  process.exit(0);
}
if (process.argv.includes("--problemtypes-only")) {
  try { await sessionProblemtypes(); }
  finally { cleanupDirs(); }
  process.exit(0);
}
if (process.argv.includes("--animations-only")) {
  try { await captureAnimations(OUT); }
  finally { cleanupDirs(); }
  process.exit(0);
}
const meshOnly = process.argv.includes("--mesh-only");
// `--cad-only`: the CAD session alone, symmetric with `--mesh-only`. A cad bump
// moves the viewer's chrome (panels, menus, overlays), so the pre-processing
// captures can be regenerated without running the tutorial and solver sessions.
if (process.argv.includes("--cad-only")) {
  try { await sessionCad(); await sessionCadMeshiopp(); }
  finally { cleanupDirs(); }
  console.log("done");
  process.exit(0);
}
if (process.argv.includes("--output-only")) {
  const shot = spawnSync(process.execPath, [path.join(root, "tools/e2e/output-panel.mjs")], {
    stdio: "inherit", env: { ...process.env, KKSS_OUTPUT_SHOT_DIR: OUT },
  });
  cleanupDirs();
  process.exit(shot.status ?? 1);
}
if (process.argv.includes("--hub-only")) {
  for (const theme of ["light", "dark"]) {
    const name = theme === "light" ? "project-hub.png" : "project-hub-dark.png";
    const shot = spawnSync(process.execPath, [path.join(root, "tools/e2e/project-hub.mjs")], {
      stdio: "inherit", env: { ...process.env, KKSS_HUB_THEME: theme, KKSS_HUB_SHOT: path.join(OUT, name) },
    });
    cleanupDirs();
    if (shot.status !== 0) process.exit(shot.status ?? 1);
  }
  process.exit(0);
}
if (process.argv.includes("--study-only")) {
  const shot = spawnSync(process.execPath, [path.join(root, "tools/e2e/study-panel.mjs")], {
    stdio: "inherit", env: { ...process.env, KKSS_STUDY_SHOT: path.join(OUT, "study-panel.png") },
  });
  cleanupDirs();
  process.exit(shot.status ?? 1);
}
if (process.argv.includes("--optimization-run-only")) {
  try { await optimizationRunScenario(OUT); }
  finally { cleanupDirs(); }
  process.exit(0);
}
if (process.argv.includes("--fit-cad-only")) {
  try { await fitCadTutorials(OUT); }
  finally { cleanupDirs(); }
  process.exit(0);
}
// `--base-only`: the shared-profile base sessions (CAD, mesh, problemtypes,
// Home last so its recents are deterministic) without the tutorial/manual/
// assistant half. For shell-chrome changes, which every base capture shows.
if (process.argv.includes("--base-only")) {
  try {
    await sessionCad();
    await sessionCadMeshiopp();
    await sessionMdpa();
    await sessionVtk();
    await sessionProperties();
    await sessionProblemtypes();
    await mesh423Scenario(OUT);
    await sessionHome();
    await sessionHomeWorkflow();
    await sessionTutorialPicker();
  } finally { cleanupDirs(); }
  console.log("done");
  process.exit(0);
}
if (!meshOnly) await sessionCad();
if (!meshOnly) await sessionCadMeshiopp();
await sessionMdpa();
await sessionVtk();
await sessionProperties();
await sessionProblemtypes();
// Verified new mesh panels, using deterministic files and their real hosts.
await mesh423Scenario(OUT);
// A REAL Structural-Optimization run (Generate ▸ Run case with the pinned
// Kratos runtime) — skipped with a warning wherever its runtime is absent.
await optimizationRunScenario(OUT);
// Last, so its recents list contains the documents the sessions above opened.
if (!meshOnly) {
  await sessionHome();
  await sessionHomeWorkflow();
  await sessionTutorialPicker();
  await kratosStartupScenario(path.join(OUT, "chat-kratos-setup.png"));
  await jobsScenario(path.join(OUT, "kratos-jobs.png"));
  await paletteScenario(path.join(OUT, "command-palette.png"));
  const studyShot = spawnSync(process.execPath, [path.join(root, "tools/e2e/study-panel.mjs")], {
    stdio: "inherit", env: { ...process.env, KKSS_STUDY_SHOT: path.join(OUT, "study-panel.png") },
  });
  if (studyShot.status !== 0) throw new Error("study panel capture failed");
  // The bottom Output panel (terminals, Messages, Progress), captured from its own acceptance scenario.
  const outputShot = spawnSync(process.execPath, [path.join(root, "tools/e2e/output-panel.mjs")], {
    stdio: "inherit", env: { ...process.env, KKSS_OUTPUT_SHOT_DIR: OUT },
  });
  if (outputShot.status !== 0) throw new Error("Output panel capture failed");
  // The assistant's MCP manager, captured from the acceptance scenario itself.
  const mcpShot = spawnSync(process.execPath, [path.join(root, "tools/e2e/chat-mcp-manager.mjs")], {
    stdio: "inherit", env: { ...process.env, KKSS_MCP_SHOT: path.join(OUT, "chat-mcp-manager.png") },
  });
  if (mcpShot.status !== 0) throw new Error("chat MCP manager capture failed");
  const defsShot = spawnSync(process.execPath, [path.join(root, "tools/e2e/chat-defs.mjs")], {
    stdio: "inherit", env: { ...process.env, KKSS_DEFS_SHOT: path.join(OUT, "chat-assistant-defs.png") },
  });
  if (defsShot.status !== 0) throw new Error("chat assistant definitions capture failed");
  const hooksShot = spawnSync(process.execPath, [path.join(root, "tools/e2e/chat-hooks.mjs")], {
    stdio: "inherit", env: { ...process.env, KKSS_HOOKS_SHOT: path.join(OUT, "chat-hooks.png"), KKSS_HOOKS_PROMPT_SHOT: path.join(OUT, "chat-hooks-prompt.png") },
  });
  if (hooksShot.status !== 0) throw new Error("chat lifecycle hooks capture failed");
  const katyShot = spawnSync(process.execPath, [path.join(root, "tools/e2e/chat-kraty.mjs")], {
    stdio: "inherit", env: { ...process.env, KKSS_KRATY_SHOT: path.join(OUT, "chat-kraty.png") },
  });
  if (katyShot.status !== 0) throw new Error("chat Kraty capture failed");
  // These captures use the real CAD/mesh app, the configured manual Python
  // interpreter and actual solver-produced tutorial results. The companion uses
  // a local OpenAI-compatible fixture but routes every tool call through KKSS.
  await manualTutorials(OUT);
  // The mesh → CAD example's two CAD shots (committed STL skin + fitted STEP, no solver run).
  await fitCadTutorials(OUT);
  // Timeline GIFs from the tutorials' VTK series (no solver run; a series missing locally is skipped with a warning and its committed GIF stands).
  await captureAnimations(OUT);
  await scriptedCapture(OUT);
}

cleanupDirs();

if (warnings.length) {
  console.log(`\n${warnings.length} warning(s):\n  ${warnings.join("\n  ")}`);
}
console.log("done");
