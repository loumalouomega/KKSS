// Bundles the KKSS Electron app: main process, compute worker, preloads, and
// shell renderer — and copies the submodule-built webview bundles + WASM
// binaries into out/. esbuild owns all emit; `tsc` is type-check only
// (same convention as the cad/ and mesh/ submodules).
import * as esbuild from "esbuild";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { repairUnbalancedCss } from "./tools/lib/cssRepair.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const watch = process.argv.includes("--watch");
const out = (...p) => path.join(__dirname, "out", ...p);
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8"));

// ---- Preflight: the app consumes artifacts built inside the submodules ------
const required = [
  ["cad/media/viewer.js", "npm run build --prefix cad"],
  ["cad/media/viewer.css", "npm run build --prefix cad"],
  ["mesh-host/media/webview.js", "npm run package --prefix mesh-host"],
  ["mesh-host/media/style.css", "npm run package --prefix mesh-host"],
  // Shared token/base layer style.css builds on (mesh 3.0.0's design system).
  // Must be linked before style.css — see tools/webviewMarkup.ts.
  ["mesh-host/media/design-system.css", "npm run package --prefix mesh-host"],
  ["mesh-host/dist/mmgWorker.js", "npm run package --prefix mesh-host"],
  ["mesh-host/dist/streamlineWorker.js", "npm run package --prefix mesh-host"],
  ["mesh-host/dist/plotWorker.js", "npm run package --prefix mesh-host"],
  // mesh 5.4.0/5.5.0's cancellable worker fleet (each loads dist/meshio/ like
  // plotWorker): analysisWorker (probe/watertight/integrals/LOD/quality/
  // Hausdorff/periodic/feature/flow), seriesScanWorker (Plot-over-time +
  // Flow-balance All-steps), oracleOpWorker (smooth/reorder/gradient/repair…),
  // meshioWriteWorker (meshio++ saves/exports). Same __dirname-beside-main.js
  // contract as the MMG/streamline workers.
  ["mesh-host/dist/analysisWorker.js", "npm run package --prefix mesh-host"],
  ["mesh-host/dist/seriesScanWorker.js", "npm run package --prefix mesh-host"],
  ["mesh-host/dist/oracleOpWorker.js", "npm run package --prefix mesh-host"],
  ["mesh-host/dist/meshioWriteWorker.js", "npm run package --prefix mesh-host"],
  // mesh 5.10.0's meshio++ READ worker (meshioReadWorkerClient resolves it
  // beside main.js). configureMeshioReadRunner is what moves every extended
  // format's read — opening, timeline frames, metadata probes — off the main
  // process and into this worker, which is what makes mesh's new
  // parse-stage cancellation observable. Without it in out/, the reads are
  // still correct but synchronous on the UI thread.
  ["mesh-host/dist/meshioReadWorker.js", "npm run package --prefix mesh-host"],
  // mesh 5.18.0's derived-mesh / partition worker (slice, isosurface, grid,
  // decimate; curve and KaHIP partitions). derivedWorkerClient resolves it
  // beside main.js; the same copy serves out/mcpServer.js, whose own bootstrap
  // configures a stdio-capturing runner when it finds the file.
  ["mesh-host/dist/derivedWorker.js", "npm run package --prefix mesh-host"],
  ["mesh-host/media/plots.js", "npm run package --prefix mesh-host"],
  ["mesh-host/media/plots.css", "npm run package --prefix mesh-host"],
  ["mesh-host/media/plotly/plotly.min.js", "npm run package --prefix mesh-host"],
  ["mesh-host/media/plotly/LICENSE", "npm run package --prefix mesh-host"],
  ["mesh-host/dist/mmg-core.wasm", "npm run package --prefix mesh-host"],
  ["cad/dist/opencascade.wasm.wasm", "npm run build --prefix cad"],
  ["cad/dist/gmsh-core.wasm", "npm run build --prefix cad"],
  // cad 3.14.0's Draco decoders for compressed glTF (copyDracoDecoders):
  // the web pair three's DRACOLoader fetches, the Node wasm the kernel
  // worker hands to draco3d as wasmBinary, and the licence text.
  ["cad/dist/draco/draco_wasm_wrapper.js", "npm run build --prefix cad"],
  ["cad/dist/draco/draco_decoder.wasm", "npm run build --prefix cad"],
  ["cad/dist/draco/node/draco_decoder.wasm", "npm run build --prefix cad"],
  ["cad/dist/draco/LICENSE", "npm run build --prefix cad"],
  // cad 3.22.0's Manifold boolean kernel (copyManifold): the webview fetches
  // it from a URL derived from its own script URL and manifoldNode.ts reads it
  // as wasmBinary — same "a real file, not an inline bundle" reason as Draco.
  ["cad/dist/manifold/manifold.wasm", "npm run build --prefix cad"],
  // cad 3.47.0's Rust/WASM compute core (copyCadCore): the Node glue is loaded
  // from `<dirname>/cad-core/`, the webview fetches the same .wasm from
  // `../dist/cad-core/` beside its own script URL. Every caller falls back to
  // TypeScript when absent, but KKSS always stages it (like out/mdpa-core/).
  ["cad/dist/cad-core/cad_core.js", "npm run build --prefix cad"],
  ["cad/dist/cad-core/cad_core_bg.wasm", "npm run build --prefix cad"],
  // cad 4.0.0's constrained-sketch solver (sketchSolver.ts, FreeCAD's PlaneGCS
  // via @salusoft89/planegcs, LGPL-2.0-or-later). cad stages the package into
  // dist/planegcs/ itself (scripts/runtimeAssets.mjs) and resolves it through
  // runtimePackage.ts: `<bundle dir>/planegcs` then two levels up. One landing
  // place serves both workers — out/planegcs/ is `<bundle dir>/planegcs` for
  // the compute worker (__dirname = out/) and the two-levels-up candidate for
  // the MCP kernel worker at out/cad-runtime/dist/. Absent, every sketch solve
  // reports "was not found" while tools/list still succeeds.
  ["cad/dist/planegcs/dist/index.js", "npm run build --prefix cad"],
  ["cad/dist/planegcs/dist/planegcs_dist/planegcs.wasm", "npm run build --prefix cad"],
  // cad 3.11.0's MMG remeshing kernel (mmgService.ts getMmg joins
  // extensionPath/dist/mmg-core.wasm) — built by cad's own esbuild copy.
  ["cad/dist/mmg-core.wasm", "npm run build --prefix cad"],
  // cad 3.26.0's OpenSCAD WASM port (scadWasmService.ts convertScadViaWasm):
  // the 24 MB binary ships once as dist/openscad-core.wasm (copied by cad's
  // own esbuild) and is passed explicitly as `wasmBinary`, so the package's
  // own bundled copy is dead weight and is NOT staged (see copyArtifacts).
  ["cad/dist/openscad-core.wasm", "npm run build --prefix cad"],
  // cad 4.4.0's bundled font (Barlow, SIL OFL) for add_text / OpenSCAD text():
  // renderScadTextSvg reads <extensionPath>/dist/fonts/Barlow-Regular.ttf.
  ["cad/dist/fonts/Barlow-Regular.ttf", "npm run build --prefix cad"],
  ["cad/dist/fonts/OFL.txt", "npm run build --prefix cad"],
  // The OpenSCAD JS glue itself (scadWasmService.ts resolves it at runtime via
  // runtimePackage.ts: installed package, then <bundle dir>/openscad, then two
  // levels up — i.e. out/openscad/ for the interactive worker and
  // out/cad-runtime/openscad/ for the MCP kernel worker). KKSS ships no
  // node_modules, so the staged trees below are the only resolution left.
  ["cad/node_modules/@loumalouomega/openscad-wasm/dist/openscad.cjs", "npm ci --prefix cad"],
  // The MMG JS wrapper itself (mmgService.ts resolves it at runtime via
  // runtimePackage.ts: installed package, then <bundle dir>/mmg, then two
  // levels up — i.e. out/mmg/ for both the interactive worker and the MCP
  // kernel worker). KKSS ships no node_modules, so the staged tree below is
  // the only resolution left.
  ["cad/node_modules/@loumalouomega/mmg-wasm/dist/mmg.cjs", "npm ci --prefix cad"],
  // cad 2.7.0's bundled starter meshing presets (cad/esbuild.mjs copyMeshPresets).
  ["cad/dist/mesh-presets/starter-presets.json", "npm run build --prefix cad"],
  // cad 3.18.0's bundled printability process limits and build plates
  // (cad/esbuild.mjs copyProcessLimits). Read by the Printability panel's
  // port in cadHost and by the chat's cad MCP server — both through
  // bundledProcessLimitsPath(extensionPath), i.e. out/cad-runtime/dist/….
  ["cad/dist/process-limits/starter-limits.json", "npm run build --prefix cad"],
  // cad 3.16.0's bundled drawing-sheet templates (cad/esbuild.mjs
  // copySheetTemplates). The chat's cad MCP server reads them through
  // readBundledSheetTemplateLibrary for list_sheet_templates /
  // apply_sheet_template; the interactive form that also uses them is not
  // ported (KKSS's sheet flow has its own layer picker).
  ["cad/dist/sheet-templates/starter-templates.json", "npm run build --prefix cad"],
  // fTetWild, staged by cad 3.6.0's own build (scripts/runtimeAssets.mjs) and
  // resolved at runtime by cad's `runtimePackage.ts`.
  ["cad/dist/ftetwild/index.js", "npm run build --prefix cad"],
  // Stdio MCP servers spawned by the chat sidebar (app/main/services/chat/).
  ["cad/dist/mcp-server.js", "npm run build --prefix cad"],
  ["mesh-host/dist/mcpServer.js", "npm run package --prefix mesh-host"],
  // Flowgraph static server + its served assets (flowgraphController.ts).
  ["mesh-host/dist/flowgraphServer.js", "npm run package --prefix mesh-host"],
  ["mesh-host/dist/flowgraph", "npm run package --prefix mesh-host"],
  // meshio++ WASM tree backing the extended mesh formats (meshio.ts).
  ["mesh-host/dist/meshio/src/index.mjs", "npm run package --prefix mesh-host"],
  // mesh 5.42.0's Rust/WASM core (parse/write/summary/metrics/skin). Its
  // loader (mesh-host/src/parser/mdpaWasm.ts) resolves `__dirname/mdpa-core/`, i.e.
  // out/mdpa-core/ beside out/main.js, out/mcpServer.js and the workers.
  ["app/main/services/workflows/kkss_core.wasm", "npm run build:kkss-wasm"],
  ["node_modules/kkss-common/common.wasm", "npm ci"],
  ["node_modules/kkss-common/node.js", "npm ci"],
  ["node_modules/kkss-common/bind.js", "npm ci"],
  ["mesh-host/dist/mdpa-core/mdpa_core.js", "npm run package --prefix mesh-host"],
  ["mesh-host/dist/mdpa-core/mdpa_core_bg.wasm", "npm run package --prefix mesh-host"],
  // mesh's Python problemtype runtime (pyRuntime.ts resolves
  // `<__dirname>/pyodide/pyodide.js`, ~13 MB, plus the authoring API module
  // at `<__dirname>/problemtypes/kratos_problemtype.py`). __dirname is out/
  // for both main.js and mcpServer.js, so one staged pair serves the
  // interactive problemtype discovery and the MCP catalog scan. Absent,
  // every .py problemtype fails to load while .js ones still work.
  ["mesh-host/dist/pyodide/pyodide.js", "npm run package --prefix mesh-host"],
  ["mesh-host/dist/problemtypes/kratos_problemtype.py", "npm run package --prefix mesh-host"],
  // mesh 5.45.0 also runs that core in the webview: the --target web .wasm is
  // fetched from `data-mdpa-core-base` (rendererPage.ts). The glue is bundled
  // into webview.js, so only the binary is staged.
  ["mesh-host/media/mdpa-core/mdpa_core_bg.wasm", "npm run package --prefix mesh-host"],
  // cad 1.3.0 moved OCCT/Gmsh/meshio++/fTetWild into a forked child process;
  // dist/mcp-server.js reaches them only through it (kernelClient.ts forks
  // `<extensionPath>/dist/kernel-worker.js`, and extensionPath for the chat
  // sidebar's copy is out/cad-runtime — see services/chat/mcpManager.ts).
  ["cad/dist/kernel-worker.js", "npm run build --prefix cad"],
  // cad 4.9.x: the pure-calculation thread bundle `computePool.ts` starts from
  // `<__dirname>/compute-worker.js` (drawing sheets, arc fits) — staged beside
  // BOTH the compute worker (out/) and the kernel worker/MCP (out/cad-runtime/dist/).
  ["cad/dist/compute-worker.js", "npm run build --prefix cad"],
  // mesh 6.9.x thread pools (streamlinePool.ts / seriesStepPool.ts): one extra
  // worker per additional thread, beside out/main.js and out/mcpServer.js.
  ["mesh-host/dist/streamlineSeedWorker.js", "npm run package --prefix mesh-host"],
  ["mesh-host/dist/seriesStepWorker.js", "npm run package --prefix mesh-host"],
];
for (const [rel, fix] of required) {
  if (!fs.existsSync(path.join(__dirname, rel))) {
    console.error(
      `esbuild: missing submodule artifact "${rel}".\n` +
        `Run "npm run submodules:install" once, then "${fix}" (or just "npm run build").`
    );
    process.exit(1);
  }
}

/**
 * Same plugin as cad/esbuild.mjs: intercepts `.wasm` imports (opencascade.js)
 * and resolves the binary path at runtime relative to the bundle. The compute
 * worker lives at out/cadCompute.worker.js and the WASM under
 * out/cad-runtime/dist/ (the `dist/`-shaped layout occtService expects).
 */
const wasmPathPlugin = (relativePath) => ({
  name: "wasm-path",
  setup(build) {
    build.onLoad({ filter: /\.wasm$/ }, () => ({
      contents: `module.exports = require("path").join(__dirname, ${JSON.stringify(relativePath)});`,
      loader: "js",
    }));
  },
});

/** Restores a real `import.meta.url` for bundled ESM deps (see cad/esbuild.mjs). */
const importMetaShim = {
  banner: {
    js: `const import_meta_url = require("url").pathToFileURL(__filename).href;`,
  },
  define: {
    "import.meta.url": "import_meta_url",
    __KKSS_BUNDLED__: "true",
    __KKSS_COMMON_WASM__: JSON.stringify(fs.readFileSync(path.join(__dirname, "node_modules/kkss-common/common.wasm"), "base64")),
  },
};

// Force the CJS build of mmg-wasm, same as mesh/esbuild.js: the ESM entry's
// import.meta.url-based wasm lookup breaks inside a CJS bundle.
const mmgAlias = {
  "@loumalouomega/mmg-wasm": path.join(
    __dirname,
    "mesh-host/node_modules/@loumalouomega/mmg-wasm/dist/mmg.cjs"
  ),
};

// Same reason for gmsh-wasm: its ESM entry pulls in gmsh-core.mjs's top-level
// await, which esbuild cannot bundle into a CJS output. The .cjs entry uses a
// synchronous require("worker_threads") instead (see cad/src/gmshService.ts and
// cad's CLAUDE.md). cad marks the package external and ships it in node_modules;
// KKSS ships no node_modules, so it bundles the .cjs build directly — restoring
// what cad's own createRequire(...) resolution did before it switched to a
// static import.
const gmshAlias = {
  "@loumalouomega/gmsh-wasm": path.join(
    __dirname,
    "cad/node_modules/@loumalouomega/gmsh-wasm/dist/gmsh.cjs"
  ),
};

// cad 3.6.0 replaced both bare package imports with its own
// `runtimePackage.ts`, which resolves the installed package first and then a
// STAGED tree beside the bundle (`<dir>/meshio`, `<dir>/ftetwild`) or two levels
// above it — i.e. exactly KKSS's `out/meshio` and `out/ftetwild`, for the
// interactive worker (out/cadCompute.worker.js) and the MCP kernel
// (out/cad-runtime/dist/kernel-worker.js) alike. So the aliases KKSS used to
// interpose (app/main/cadMeshioLoader.ts, app/main/cadFtetwildLoader.ts) are
// gone, and neither bare specifier is ever bundled. What still matters is the
// `import.meta.url` shim above: the lookup is anchored to the bundle's own
// file, which in a cjs bundle only works with that shim.

/** @type {import('esbuild').BuildOptions} */
const mainConfig = {
  entryPoints: ["app/main/index.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  outfile: "out/main.js",
  // node-pty is the app's only native module: kept external and shipped as
  // node_modules/node-pty in the package (see electron-builder.yml files).
  // @meshioplusplus/wasm stays external (mirroring mesh's own esbuild.js): the
  // bundled meshio.ts has a `require.resolve("@meshioplusplus/wasm/package.json")`
  // literal esbuild would try to resolve at build time (this repo has no such
  // module), and its ESM-only glue must never be inlined. At runtime meshio.ts
  // falls back to `__dirname/meshio`, i.e. the out/meshio/ tree copied below.
  external: ["electron", "node-pty", "@meshioplusplus/wasm", "@meshioplusplus/wasm/*"],
  // `vscode` (imported by the reused mesh host modules) resolves to our shim.
  alias: { ...mmgAlias, ...gmshAlias, vscode: path.join(__dirname, "app/main/vscodeShim.ts") },
  ...importMetaShim,
  define: {
    ...importMetaShim.define,
    // The About dialog's author line, straight from package.json.
    __KKSS_AUTHOR__: JSON.stringify(pkg.author),
  },
  sourcemap: true,
  logLevel: "info",
};

/** @type {import('esbuild').BuildOptions} */
const cadWorkerConfig = {
  entryPoints: ["app/main/cadCompute.worker.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  outfile: "out/cadCompute.worker.js",
  plugins: [wasmPathPlugin("cad-runtime/dist/opencascade.wasm.wasm")],
  // gmshService.ts (bundled into this worker) imports gmsh-wasm — force its
  // CJS build so the top-level await in the ESM entry never reaches this CJS
  // bundle. meshio++ and fTetWild need no alias at all: cad 3.6.0 resolves both
  // from the staged out/meshio/ and out/ftetwild/ trees through its own
  // runtimePackage.ts (see the note above).
  alias: { ...gmshAlias },
  // gmsh-core.cjs's emscripten runtime has a `require("ws")` in its Node
  // WebSocket-socket branch — dead code for mesh generation (no networking) and
  // ws isn't even a declared dep. Keep it external so it never has to resolve.
  external: ["ws"],
  ...importMetaShim,
  sourcemap: true,
  logLevel: "info",
};

/** Heavy workflow analyses; reads kkss_core.wasm beside itself. */
/** @type {import('esbuild').BuildOptions} */
const analysisWorkerConfig = {
  entryPoints: ["app/main/services/workflows/workflowAnalysis.worker.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  outfile: "out/workflowAnalysis.worker.js",
  define: { __KKSS_BUNDLED__: "true" },
  sourcemap: true,
  logLevel: "info",
};

// The upstream worker leaves its WASM packages external for VS Code's
// node_modules. Bundle the unchanged entry with the same loaders as the UI
// worker; the MCP server forks it beside the OCCT/Gmsh binaries.
const cadMcpWorkerConfig = {
  ...cadWorkerConfig,
  entryPoints: ["cad/src/kernelWorker.ts"],
  outfile: "out/cad-runtime/dist/kernel-worker.js",
  plugins: [wasmPathPlugin("opencascade.wasm.wasm")],
  external: ["ws", "playwright"],
};

/** @type {import('esbuild').BuildOptions} */
const preloadConfig = {
  entryPoints: [
    "app/preload/viewPreload.ts",
    "app/preload/shellPreload.ts",
    "app/preload/tabsPreload.ts",
    "app/preload/pickerPreload.ts",
    "app/preload/homePreload.ts",
    "app/preload/aboutPreload.ts",
    "app/preload/shortcutsPreload.ts",
    "app/preload/whatsNewPreload.ts",
    "app/preload/licensePreload.ts",
    "app/preload/terminalPreload.ts",
    "app/preload/studioPreload.ts",
    "app/preload/editorPreload.ts",
    "app/preload/chatPreload.ts",
    "app/preload/jobsPreload.ts",
    "app/preload/studyPreload.ts",
    "app/preload/projectPreload.ts",
    "app/preload/splitterPreload.ts",
    "app/preload/settingsPreload.ts",
  ],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  outdir: "out/preload",
  external: ["electron"],
  sourcemap: true,
  logLevel: "info",
};

/** @type {import('esbuild').BuildOptions} */
const shellRendererConfig = {
  entryPoints: [
    "app/renderer/shell/shell.ts",
    "app/renderer/tabs/tabs.ts",
    "app/renderer/picker/picker.ts",
    "app/renderer/home/home.ts",
    "app/renderer/about/about.ts",
    "app/renderer/shortcuts/shortcuts.ts",
    "app/renderer/whatsnew/whatsnew.ts",
    "app/renderer/license/license.ts",
    "app/renderer/terminal/terminal.ts",
    "app/renderer/studio/studio.ts",
    "app/renderer/editor/editor.ts",
    "app/renderer/chat/chat.ts",
    "app/renderer/jobs/jobs.ts",
    "app/renderer/study/study.ts",
    "app/renderer/project/project.ts",
    "app/renderer/splitter/splitter.ts",
    "app/renderer/settings/settings.ts",
  ],
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "es2021",
  outdir: "out/renderer",
  outbase: "app/renderer",
  sourcemap: true,
  logLevel: "info",
};

/** The acquireVsCodeApi shim loaded by both webview pages before the bundle. */
const shimConfigs = ["cad", "mesh"].map((mode) => ({
  entryPoints: ["app/renderer/view/shim.ts"],
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "es2021",
  outfile: `out/renderer/${mode}/shim.js`,
  sourcemap: false,
  logLevel: "silent",
}));

// Help ▸ Examples ships the tutorial cases (one zip each, ~11 MB together) so
// they open without the website. tutorial-cases.zip is the bundle of all of
// them and stays on the site.
function exampleCopies() {
  const dir = "doc/public/examples/tutorials";
  const zips = fs.readdirSync(path.join(__dirname, dir)).filter((f) => f.endsWith(".zip") && f !== "tutorial-cases.zip");
  return [...zips, "LICENSE"].map((f) => [`${dir}/${f}`, out(`examples/${f}`)]);
}

async function copyArtifacts() {
  const copies = [
    ...exampleCopies(),
    // The pinned requirements and hash lock the `-kratos` image installs; the
    // app-managed solver runtime (services/workflows/solverRuntime.ts) reads them
    // from out/kratos/ so the app and the image cannot drift.
    ["docker/kratos/requirements.in", out("kratos/requirements.in")],
    ["docker/kratos/requirements.lock", out("kratos/requirements.lock")],
    // Submodule webview bundles + styles, untouched.
    ["cad/media/viewer.js", out("renderer/cad/viewer.js")],
    ["cad/media/viewer.css", out("renderer/cad/viewer.css")],
    // render_snapshot serves the same CAD webview bundle from the MCP
    // extension root (`out/cad-runtime/media`) in a headless browser.
    ["cad/media/viewer.js", out("cad-runtime/media/viewer.js")],
    ["cad/media/viewer.css", out("cad-runtime/media/viewer.css")],
    ["mesh-host/media/webview.js", out("renderer/mesh/webview.js")],
    ["mesh-host/media/plots.js", out("renderer/mesh/plots.js")],
    ["mesh-host/media/plots.css", out("renderer/mesh/plots.css")],
    ["mesh-host/media/plotly/plotly.min.js", out("renderer/mesh/plotly/plotly.min.js")],
    ["mesh-host/media/plotly/LICENSE", out("renderer/mesh/plotly/LICENSE")],
    ["mesh-host/dist/plotWorker.js", out("plotWorker.js")],
    // design-system.css defines the --ds-* tokens style.css resolves; the
    // generated page links it first (tools/webviewMarkup.ts).
    ["mesh-host/media/design-system.css", out("renderer/mesh/design-system.css")],
    ["mesh-host/media/style.css", out("renderer/mesh/style.css")],
    // KKSS-only overrides for the CAD webview (same pattern as mesh-overrides
    // below, linked by tools/webviewMarkup.ts after the submodule's own CSS).
    ["app/renderer/theme/cad-overrides.css", out("renderer/cad/cad-overrides.css")],
    // mesh 5.44.0's headless `view_render` (headlessRender.ts findMediaDir):
    // the render page loads `media/webview.js` + the two stylesheets through a
    // file:// media base resolved by walking up from the bundled server's
    // directory. In KKSS that is out/mcpServer.js (__dirname = out/), so the
    // tree is staged as out/media/ — the same three files the interactive page
    // uses above, without KKSS's overrides (the render page links only the
    // upstream pair). Without it the tool answers supported:false.
    ["mesh-host/media/webview.js", out("media/webview.js")],
    ["mesh-host/media/design-system.css", out("media/design-system.css")],
    ["mesh-host/media/style.css", out("media/style.css")],
    // KKSS-only overrides, linked last: the app has a native menu bar, so the
    // webview's own in-flow menubar is emitted (main.ts queries its nodes) but
    // hidden.
    ["app/renderer/theme/mesh-overrides.css", out("renderer/mesh/mesh-overrides.css")],
    // MMG worker pair must sit next to out/main.js (mmgWorkerClient resolves
    // the worker via __dirname; the wasm is fed by configureMmg at startup).
    ["mesh-host/dist/mmgWorker.js", out("mmgWorker.js")],
    // mesh 4.21.0 traces streamlines off the host thread. Its client resolves
    // this entry beside the main bundle, exactly like the MMG worker.
    ["mesh-host/dist/streamlineWorker.js", out("streamlineWorker.js")],
    ["mesh-host/dist/streamlineSeedWorker.js", out("streamlineSeedWorker.js")],
    ["mesh-host/dist/seriesStepWorker.js", out("seriesStepWorker.js")],
    ["cad/dist/compute-worker.js", out("compute-worker.js")],
    ["cad/dist/compute-worker.js", out("cad-runtime/dist/compute-worker.js")],
    // mesh 5.4.0/5.5.0's cancellable worker fleet — same beside-main.js
    // contract (see the preflight entries above).
    ["mesh-host/dist/analysisWorker.js", out("analysisWorker.js")],
    ["mesh-host/dist/seriesScanWorker.js", out("seriesScanWorker.js")],
    ["mesh-host/dist/oracleOpWorker.js", out("oracleOpWorker.js")],
    ["mesh-host/dist/meshioWriteWorker.js", out("meshioWriteWorker.js")],
    // mesh 5.10.0's meshio++ read worker — same beside-main.js contract, and
    // the client only picks the runner up when this file is present.
    ["mesh-host/dist/meshioReadWorker.js", out("meshioReadWorker.js")],
    // mesh 5.18.0's derived/partition worker — same beside-main.js contract;
    // out/main.js and out/mcpServer.js share this one copy.
    ["mesh-host/dist/derivedWorker.js", out("derivedWorker.js")],
    ["mesh-host/dist/mmg-core.wasm", out("mmg-core.wasm")],
    // OCCT + Gmsh WASM in the dist/-shaped layout the cad services expect
    // (extensionPath = out/cad-runtime).
    ["cad/dist/opencascade.wasm.wasm", out("cad-runtime/dist/opencascade.wasm.wasm")],
    ["cad/dist/gmsh-core.wasm", out("cad-runtime/dist/gmsh-core.wasm")],
    // cad 3.11.0's MMG kernel — same <extensionPath>/dist/… convention
    // (mmgService.ts getMmg). Needed by both the interactive worker
    // (out/cadCompute.worker.js) and the MCP kernel worker.
    ["cad/dist/mmg-core.wasm", out("cad-runtime/dist/mmg-core.wasm")],
    // cad 3.26.0's OpenSCAD kernel — same <extensionPath>/dist/… convention
    // (scadWasmService.ts getScadWasmBinary reads extensionPath/dist/
    // openscad-core.wasm and passes it explicitly as `wasmBinary`, so the
    // binary stays separately replaceable). Needed by both workers, like MMG.
    ["cad/dist/openscad-core.wasm", out("cad-runtime/dist/openscad-core.wasm")],
    // cad 4.4.0's OFL font for renderScadTextSvg (add_text / text()).
    ["cad/dist/fonts/Barlow-Regular.ttf", out("cad-runtime/dist/fonts/Barlow-Regular.ttf")],
    ["cad/dist/fonts/OFL.txt", out("cad-runtime/dist/fonts/OFL.txt")],
    // cad 2.3.0's bundled starter macro library — same <extensionPath>/dist/…
    // convention as the WASM binaries above (bundledMacrosPath/getOcct both
    // join extensionPath the same way).
    [
      "cad/dist/macros/starter-library.json",
      out("cad-runtime/dist/macros/starter-library.json"),
    ],
    // cad 2.7.0's bundled starter meshing presets — same <extensionPath>/dist/…
    // convention (bundledMeshPresetsPath), and also what the chat sidebar's
    // cad MCP server reads for list/apply_mesh_preset.
    [
      "cad/dist/mesh-presets/starter-presets.json",
      out("cad-runtime/dist/mesh-presets/starter-presets.json"),
    ],
    // cad 3.16.0's bundled drawing-sheet templates — same <extensionPath>/dist/…
    // convention (bundledProcessLimitsPath's sibling, bundledSheetTemplatesPath /
    // readBundledSheetTemplateLibrary), read by the chat sidebar's cad MCP
    // server (the interactive form is not ported).
    [
      "cad/dist/sheet-templates/starter-templates.json",
      out("cad-runtime/dist/sheet-templates/starter-templates.json"),
    ],
    // cad 3.18.0's bundled printability process limits and build plates —
    // same <extensionPath>/dist/… convention (bundledProcessLimitsPath).
    [
      "cad/dist/process-limits/starter-limits.json",
      out("cad-runtime/dist/process-limits/starter-limits.json"),
    ],
    // Stdio MCP servers for the chat sidebar. cad's sits beside its WASM so
    // its extensionPath (= dirname/..) resolves to out/cad-runtime; mesh's
    // sits beside out/mmg-core.wasm (it reads __dirname/mmg-core.wasm).
    ["cad/dist/mcp-server.js", out("cad-runtime/dist/mcp-server.js")],
    // kernel-worker.js is built by cadMcpWorkerConfig, never overwritten by
    // the upstream artifact whose external packages do not ship here.
    ["mesh-host/dist/mcpServer.js", out("mcpServer.js")],
    // Flowgraph static server must sit next to out/main.js (flowgraphController
    // resolves both it and out/flowgraph/ via __dirname); its served assets
    // (public/views/LICENSE/vscode-bridge.js) are copied as a tree below.
    ["mesh-host/dist/flowgraphServer.js", out("flowgraphServer.js")],
    // Static app assets.
    ["icons/app/icon-256.png", out("icon.png")], // Linux window/taskbar icon
    ["app/renderer/theme/vscode-vars.css", out("renderer/theme/vscode-vars.css")],
    ["app/renderer/theme/kkss-ui.css", out("renderer/theme/kkss-ui.css")],
    ["app/renderer/shell/index.html", out("renderer/shell/index.html")],
    ["app/renderer/shell/shell.css", out("renderer/shell/shell.css")],
    // The tab-strip overlay view: same staging as the shell page whose row it
    // used to be (index.html + tabs.css beside the tabs.js bundle above).
    ["app/renderer/tabs/index.html", out("renderer/tabs/index.html")],
    ["app/renderer/tabs/tabs.css", out("renderer/tabs/tabs.css")],
    ["app/renderer/picker/picker.html", out("renderer/picker/picker.html")],
    ["app/renderer/picker/picker.css", out("renderer/picker/picker.css")],
    ...fs.readdirSync(path.join(__dirname, "app/renderer/picker/previews"))
      .filter(name => name.endsWith(".png"))
      .map(name => [`app/renderer/picker/previews/${name}`, out(`renderer/picker/previews/${name}`)]),
    ["app/renderer/home/index.html", out("renderer/home/index.html")],
    ["app/renderer/home/home.css", out("renderer/home/home.css")],
    ["icons/app/lips.svg", out("renderer/home/lips.svg")],
    ["app/renderer/about/about.html", out("renderer/about/about.html")],
    ["app/renderer/about/about.css", out("renderer/about/about.css")],
    ["app/renderer/shortcuts/shortcuts.html", out("renderer/shortcuts/shortcuts.html")],
    ["app/renderer/shortcuts/shortcuts.css", out("renderer/shortcuts/shortcuts.css")],
    ["app/renderer/whatsnew/whatsnew.html", out("renderer/whatsnew/whatsnew.html")],
    ["app/renderer/whatsnew/whatsnew.css", out("renderer/whatsnew/whatsnew.css")],
    ["app/renderer/license/license.html", out("renderer/license/license.html")],
    ["app/renderer/license/license.css", out("renderer/license/license.css")],
    // Read by services/whatsNew.ts (__dirname/CHANGELOG.md) to populate the
    // "What's New" dialog — the repo-root file, copied verbatim.
    ["CHANGELOG.md", out("CHANGELOG.md")],
    // Read by services/license.ts for Help ▸ License… — same pattern.
    ["LICENSE", out("LICENSE")],
    ["app/renderer/terminal/index.html", out("renderer/terminal/index.html")],
    ["app/renderer/terminal/terminal.css", out("renderer/terminal/terminal.css")],
    ["node_modules/@xterm/xterm/css/xterm.css", out("renderer/terminal/xterm.css")],
    ["app/renderer/studio/index.html", out("renderer/studio/index.html")],
    ["app/renderer/studio/studio.css", out("renderer/studio/studio.css")],
    ...["mermaid/LICENSE","mermaid/THIRD_PARTY_NOTICES","pdfjs-dist/LICENSE","katex/LICENSE"].map(file => ["node_modules/"+file, out("renderer/studio/notices/"+file)]),
    ["node_modules/mermaid/dist/mermaid.min.js", out("renderer/studio/mermaid.js")],
    ["node_modules/katex/dist/katex.min.css", out("renderer/studio/katex.min.css")],
    ["node_modules/pdfjs-dist/build/pdf.min.mjs", out("renderer/studio/pdf.js")],
    ["node_modules/pdfjs-dist/build/pdf.worker.min.mjs", out("renderer/studio/pdf.worker.js")],
    ["app/renderer/editor/index.html", out("renderer/editor/index.html")],
    ["app/renderer/editor/editor.css", out("renderer/editor/editor.css")],
    ["app/renderer/jobs/index.html", out("renderer/jobs/index.html")],
    ["app/renderer/jobs/jobs.css", out("renderer/jobs/jobs.css")],
    ["app/renderer/study/index.html", out("renderer/study/index.html")],
    ["app/renderer/study/study.css", out("renderer/study/study.css")],
    ["app/renderer/project/index.html", out("renderer/project/index.html")],
    ["app/renderer/project/project.css", out("renderer/project/project.css")],
    ...["structural", "thermal", "fluid"].flatMap(id => ["", "-dark"].map(suffix =>
      [`app/renderer/project/previews/hub-${id}${suffix}.png`, out(`renderer/project/${id}${suffix}.png`)])),
    ["app/renderer/splitter/index.html", out("renderer/splitter/index.html")],
    ["app/renderer/splitter/splitter.css", out("renderer/splitter/splitter.css")],
    ["app/renderer/chat/index.html", out("renderer/chat/index.html")],
    ["app/renderer/settings/index.html", out("renderer/settings/index.html")],
    ["app/renderer/settings/settings.css", out("renderer/settings/settings.css")],
    ["app/renderer/chat/chat.css", out("renderer/chat/chat.css")],
  ];
  for (const [srcRel, dst] of copies) {
    const src = path.join(__dirname, srcRel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (srcRel === "mesh-host/media/style.css") {
      // mesh 5.39.0 ships `.pt-flash {` without its closing brace, which nests the
      // whole ribbon block inside it (unstyled ribbon). We cannot edit the
      // submodule, so close it here; a no-op once upstream is fixed.
      const { css, repaired } = repairUnbalancedCss(fs.readFileSync(src, "utf8"));
      for (const r of repaired) console.warn(`esbuild: mesh style.css line ${r.line}: closed unterminated rule "${r.selector}" (upstream defect; drop tools/lib/cssRepair.mjs once fixed)`);
      fs.writeFileSync(dst, css);
      continue;
    }
    fs.copyFileSync(src, dst);
  }
  fs.cpSync(path.join(__dirname, "node_modules/katex/dist/fonts"), out("renderer/studio/fonts"), { recursive: true });
  // Flowgraph's served assets (public/views/LICENSE/vscode-bridge.js) are a
  // directory tree, not a single file — mirrored verbatim next to out/main.js.
  fs.cpSync(path.join(__dirname, "mesh-host/dist/flowgraph"), out("flowgraph"), { recursive: true });
  // meshio++ (@meshioplusplus/wasm) is another verbatim tree: meshio.ts loads
  // it via a runtime dynamic import of out/meshio/src/index.mjs + locateFile
  // pointing at out/meshio/dist/*.wasm (its packageDir() __dirname fallback).
  // One copy beside out/main.js serves the mesh host, out/mcpServer.js AND
  // cad's own `runtimePackage.ts` staged-layout lookup (cad 3.6.0 resolves an
  // installed package first, then `<bundle dir>/meshio`, then two levels up),
  // so CAD and the mesh viewer share ONE tested version. Both WASM variants
  // must be in that tree: the main process auto-selects the threaded one.
  fs.cpSync(path.join(__dirname, "mesh-host/dist/meshio"), out("meshio"), { recursive: true });
  // mesh 5.42.0's Rust/WASM core is the same beside-main.js contract:
  // mdpaWasm.ts loads `__dirname/mdpa-core/mdpa_core.js` (wasm-bindgen's Node
  // target then reads `mdpa_core_bg.wasm` next to it). The module is optional
  // upstream (TypeScript stays the fallback), but KKSS always stages it and
  // `test/meshMcpRuntime.test.ts` asserts the reported backend is rust-wasm.
  fs.cpSync(path.join(__dirname, "mesh-host/dist/mdpa-core"), out("mdpa-core"), { recursive: true });
  fs.copyFileSync(path.join(__dirname, "app/main/services/workflows/kkss_core.wasm"), out("kkss_core.wasm"));
  // Keep the published Node entry, Wasm, metadata and MIT notice together.
  fs.cpSync(path.join(__dirname, "node_modules/kkss-common"), out("kkss-common"), { recursive: true });
  fs.copyFileSync(path.join(__dirname, "crates/kkss-core/THIRD_PARTY_NOTICES.txt"), out("kkss-core-notices.txt"));
  // mesh's Pyodide runtime + problemtype authoring API (pyRuntime.ts): another
  // verbatim tree beside out/main.js and out/mcpServer.js (both bundles share
  // __dirname = out/). The pyodide package ships no LICENSE file (its
  // package.json license field is MPL-2.0), so the standard MPL-2.0 text is
  // staged beside it from mesh's own tree.
  fs.cpSync(path.join(__dirname, "mesh-host/dist/pyodide"), out("pyodide"), { recursive: true });
  fs.cpSync(path.join(__dirname, "mesh-host/dist/problemtypes"), out("problemtypes"), { recursive: true });
  fs.copyFileSync(path.join(__dirname, "mesh-host/node_modules/mediabunny/LICENSE"), out("pyodide/LICENSE"));
  // float-tetwild-wasm, cad's fourth WASM kernel. Since cad 3.6.0 the
  // submodule's own build stages it into dist/ftetwild (scripts/runtimeAssets.mjs
  // is also what its .vsix checker verifies), so KKSS copies cad's staged tree
  // rather than reaching into cad/node_modules. Resolved at runtime by cad's
  // `runtimePackage.ts` from the same staged-layout lookup as meshio++.
  fs.cpSync(path.join(__dirname, "cad/dist/ftetwild"), out("ftetwild"), { recursive: true });
  // @loumalouomega/mmg-wasm wrapper for cad 3.11.0's remeshing (see the
  // preflight entry above): the whole dist/ tree, so the wrapper's own
  // relative requires (./mmg-core.cjs, ./runtime.cjs, ./mmg-descriptor.cjs)
  // keep working. The remesh WASM binary itself stays at
  // out/cad-runtime/dist/mmg-core.wasm (getMmg reads it via extensionPath).
  fs.cpSync(path.join(__dirname, "cad/node_modules/@loumalouomega/mmg-wasm/dist"), out("mmg/dist"), {
    recursive: true,
  });
  // cad 4.0.0's constrained-sketch solver (@salusoft89/planegcs,
  // LGPL-2.0-or-later): the package's own staged tree plus its licence text.
  // One landing place serves the compute worker (out/planegcs/ beside
  // out/cadCompute.worker.js) and the MCP kernel worker (the two-levels-up
  // candidate from out/cad-runtime/dist/), exactly like MMG above.
  fs.cpSync(path.join(__dirname, "cad/dist/planegcs"), out("planegcs"), { recursive: true });
  fs.copyFileSync(
    path.join(__dirname, "cad/node_modules/@salusoft89/planegcs/LICENSE"),
    out("planegcs/LICENSE")
  );
  // cad 3.26.0's OpenSCAD WASM port — same staged-tree pattern as MMG above.
  // The binary ships ONCE at out/cad-runtime/dist/openscad-core.wasm (copied
  // below; scadWasmService passes it explicitly as `wasmBinary`), so the
  // package's own bundled copy is filtered out of the tree. The glue's
  // relative dynamic imports (./openscad.mjs → ./openscad-factory.mjs,
  // ./core.mjs, ./worker.mjs) keep working inside it. One landing place serves
  // both workers through runtimePackage.ts's two candidates: out/openscad/ is
  // `<bundle dir>/openscad` for the interactive worker
  // (out/cadCompute.worker.js, __dirname = out/) and two levels up for the MCP
  // kernel worker (out/cad-runtime/dist/kernel-worker.js).
  // The package's LICENSE/NOTICE/THIRD_PARTY_NOTICES.md ride alongside
  // (GPL-3.0-or-later attribution, same as cad's VSIX).
  const openscadDist = path.join(__dirname, "cad/node_modules/@loumalouomega/openscad-wasm/dist");
  fs.cpSync(openscadDist, out("openscad/dist"), {
    recursive: true,
    filter: (src, _dest) => !src.endsWith("openscad-core.wasm"),
  });
  for (const notice of ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"]) {
    fs.copyFileSync(
      path.join(__dirname, "cad/node_modules/@loumalouomega/openscad-wasm", notice),
      out("openscad", notice)
    );
  }
  // cad 3.14.0's Draco decoders for compressed glTF (copyDracoDecoders).
  // `dist/draco/` holds the web pair three's DRACOLoader fetches plus the
  // Node wasm gltfDecode.ts hands to draco3d as wasmBinary. Staged twice:
  // out/cad-runtime/dist/draco/ serves the MCP kernel worker (extensionPath
  // = out/cad-runtime) and the headless render_snapshot webview at
  // out/cad-runtime/media/viewer.js (../dist/draco/ from media/); the web
  // pair is also staged at out/renderer/dist/draco/ for the interactive
  // viewer at out/renderer/cad/viewer.js (../dist/draco/ from cad/).
  fs.cpSync(path.join(__dirname, "cad/dist/draco"), out("cad-runtime/dist/draco"), { recursive: true });
  fs.mkdirSync(out("renderer/dist/draco"), { recursive: true });
  for (const name of ["draco_wasm_wrapper.js", "draco_decoder.wasm"]) {
    fs.copyFileSync(
      path.join(__dirname, "cad/dist/draco", name),
      out("renderer/dist/draco", name)
    );
  }
  // cad 3.22.0's Manifold boolean kernel (manifold-3d, Apache-2.0). Both
  // consumers derive the path from their own bundle: the webview
  // (manifoldBrowser.ts) fetches `../dist/manifold/manifold.wasm` from its
  // script URL, and the Node half (manifoldNode.ts) reads
  // `<dirname>/manifold/manifold.wasm` — hence the same three landing places
  // as Draco: out/cad-runtime/dist/ serves the kernel worker AND the headless
  // render_snapshot page at out/cad-runtime/media/viewer.js, out/renderer/dist/
  // serves the interactive viewer at out/renderer/cad/viewer.js, and
  // out/manifold/ is what the compute worker's __dirname (out/) resolves.
  fs.cpSync(path.join(__dirname, "cad/dist/manifold"), out("cad-runtime/dist/manifold"), { recursive: true });
  fs.cpSync(path.join(__dirname, "cad/dist/manifold"), out("manifold"), { recursive: true });
  fs.cpSync(path.join(__dirname, "cad/dist/manifold"), out("renderer/dist/manifold"), { recursive: true });
  // cad 3.47.0's Rust/WASM compute core (crates/cad-core): the same three
  // landing places as Manifold. `cadCoreWasm.ts` reads `<dirname>/cad-core/`
  // (compute worker out/, kernel worker + MCP out/cad-runtime/dist/), and the
  // webview's `cadCoreWasm.webview.ts` fetches `../dist/cad-core/cad_core_bg.wasm`
  // from out/renderer/cad/viewer.js. The webview needs only the .wasm.
  fs.cpSync(path.join(__dirname, "cad/dist/cad-core"), out("cad-core"), { recursive: true });
  fs.cpSync(path.join(__dirname, "cad/dist/cad-core"), out("cad-runtime/dist/cad-core"), { recursive: true });
  fs.mkdirSync(out("renderer/dist/cad-core"), { recursive: true });
  fs.copyFileSync(path.join(__dirname, "cad/dist/cad-core/cad_core_bg.wasm"), out("renderer/dist/cad-core/cad_core_bg.wasm"));
  // mesh 5.45.0's webview Rust core (fetched via data-mdpa-core-base). One copy
  // beside the interactive page, one beside the headless view_render page.
  for (const dst of ["renderer/mesh/mdpa-core", "media/mdpa-core"]) {
    fs.mkdirSync(out(dst), { recursive: true });
    fs.copyFileSync(path.join(__dirname, "mesh-host/media/mdpa-core/mdpa_core_bg.wasm"), out(dst, "mdpa_core_bg.wasm"));
  }
  // mesh 4.8.0's experimental VTK-wasm renderer runtime:
  // the hash-verified, eval-free patched glue, its .wasm and both licence
  // notices, staged by mesh's production build. Served from beside the mesh
  // page, which imports vtkWebAssembly.mjs from this directory and points
  // locateFile at the .wasm next to it.
  //
  // Optional on purpose: mesh only prepares the runtime when it is missing, so
  // an offline build or an explicit KRATOS_VTK_WASM=skip produces none — and
  // must still build. The renderer setting then falls back to vtk.js with a
  // status line (app/main/mesh/rendererPage.ts), which is the documented
  // behaviour for an installation without the runtime. Hence a warning, not a
  // preflight entry in `required` above.
  const vtkWasm = path.join(__dirname, "mesh-host/media/vtk-wasm");
  if (fs.existsSync(vtkWasm)) {
    fs.cpSync(vtkWasm, out("renderer/mesh/vtk-wasm"), { recursive: true });
  } else {
    console.warn(
      "esbuild: mesh-host/media/vtk-wasm/ absent — the experimental VTK-wasm renderer will fall back to vtk.js.\n" +
        "  Run `npm run vtkwasm:prepare --prefix mesh` to prepare the runtime, or set KRATOS_VTK_WASM=skip to accept the fallback."
    );
  }

  // The in-app manual (Help ▸ KKSS Manual…) is the documentation site, built
  // by `npm run docs:build` into doc/.vitepress/dist and staged to out/docs/
  // — the examples tree (~28 MB of downloadable tutorial cases) is left to
  // the published site, and its links are rewritten to the site URL here, so
  // the manual window's rewritten-example links open in the OS browser (that
  // rewrite is what test/docsServe.test.ts pins in services/docsServe.ts).
  // Optional like vtk-wasm: a dev checkout without the build gets the
  // fallback page served for kkss://docs; packagers build it first.
  const docsDist = path.join(__dirname, "doc", ".vitepress", "dist");
  if (fs.existsSync(docsDist)) {
    const { rewriteExampleLinks } = await importDocsServe();
    const docsOut = out("docs");
    fs.rmSync(docsOut, { recursive: true, force: true });
    for (const entry of fs.readdirSync(docsDist)) {
      if (entry === "examples") continue;
      fs.cpSync(path.join(docsDist, entry), path.join(docsOut, entry), { recursive: true });
    }
    let rewritten = 0;
    const walk = (dir) => {
      for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, item.name);
        if (item.isDirectory()) walk(p);
        else if (item.name.endsWith(".html")) {
          const before = fs.readFileSync(p, "utf8");
          const fixed = rewriteExampleLinks(before);
          if (fixed !== before) {
            fs.writeFileSync(p, fixed);
            rewritten++;
          }
        }
      }
    };
    walk(docsOut);
    console.log(`esbuild: staged the manual into out/docs (${rewritten} pages' example links rewritten)`);
  } else {
    console.warn(
      "esbuild: doc/.vitepress/dist absent — Help ▸ KKSS Manual… will serve its fallback page.\n" +
        "  Run `npm run docs:build` to build the manual site."
    );
  }

  console.log(`Copied ${copies.length} artifacts into out/`);
}

/**
 * services/docsServe.ts pins the manual-staging rules (the `/examples/`
 * rewrite and the fallback page) in unit tests; the build uses THAT code, so
 * a test change cannot drift from what the app builds: the module is TS, so
 * it is transformed here (esbuild itself, no deps) and imported from a data
 * URL instead of duplicating its regex inline.
 */
async function importDocsServe() {
  const source = fs.readFileSync(path.join(__dirname, "app/main/services/docsServe.ts"), "utf8");
  const { code } = await esbuild.transform(source, { loader: "ts", format: "esm", target: "node20" });
  return await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}

const configs = [
  mainConfig,
  cadWorkerConfig,
  cadMcpWorkerConfig,
  analysisWorkerConfig,
  preloadConfig,
  shellRendererConfig,
  ...shimConfigs,
];

if (watch) {
  const contexts = await Promise.all(configs.map((c) => esbuild.context(c)));
  await Promise.all(contexts.map((c) => c.watch()));
  await copyArtifacts();
  console.log("esbuild: watching…");
} else {
  await Promise.all(configs.map((c) => esbuild.build(c)));
  await copyArtifacts();
}
