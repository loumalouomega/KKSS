/**
 * Generates out/renderer/cad/index.html and out/renderer/mesh/index.html from
 * the submodules' own vscode-free markup modules, so the pages always carry
 * the exact DOM the extensions ship — never a hand-copied snapshot.
 *
 * cad page body   = viewerBodyHtml() from cad/src/viewerDom.ts
 * mesh page body  = the shared preview skeleton, which since mesh 3.15.0 lives
 *                   in webviewChrome.buildPreviewHtml (both editor providers and
 *                   the standalone empty panel go through previewHtml.ts to
 *                   reach it), assembled here from mesh/src/webviewChrome.ts +
 *                   toolbarIcons.ts.
 *
 * This file is bundled by tools/gen-webview-html.mjs and run under Node; it
 * must not import `vscode` (the modules above are vscode-free by design).
 */
import * as fs from "fs";
import * as path from "path";
import { viewerBodyHtml } from "../cad/src/viewerDom";
import {
  ADVANCED_MENU_HTML,
  COMMANDLINE_HTML,
  CUT_PANEL_HTML,
  FLOWGRAPH_PANE_HTML,
  LOADING_HTML,
  MENUBAR_HTML,
  RIBBON_HTML,
  SIDEBAR_HTML,
  STATUSBAR_HTML,
  TOOLBAR_HTML,
  VIEW_MENU_HTML,
} from "../mesh/src/webviewChrome";
import { TOOLBAR_ICONS } from "../mesh/src/toolbarIcons";
import { PLOT_PANE_HTML, plotHtml } from "../mesh/src/parser/plot/html";

/**
 * The same helper `webviewChrome.ts` calls `ic()`. The toolbar and both popups
 * embed their own icons, so this is only needed for the find bar's close
 * button, which `buildPreviewHtml` inlines rather than exporting.
 */
function icon(id: keyof typeof TOOLBAR_ICONS): string {
  return `<span class="toolbar-icon">${TOOLBAR_ICONS[id]}</span>`;
}

/**
 * `css` is an ordered list because mesh needs two sheets: design-system.css
 * defines the `--ds-*` tokens style.css resolves, so it must be linked first
 * (`buildPreviewHtml` does the same), and the KKSS-only overrides come last so
 * they win.
 */
function page(opts: {
  title: string;
  csp: string;
  bundle: string;
  css: string[];
  body: string;
}): string {
  const links = opts.css.map((f) => `  <link href="./${f}" rel="stylesheet" />`).join("\n");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${opts.csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link href="../theme/vscode-vars.css" rel="stylesheet" />
${links}
  <title>${opts.title}</title>
</head>
<body>
${opts.body}
  <script src="./shim.js"></script>
  <script${opts.bundle === "webview.js" ? ' id="preview-main" data-plot-library="./plotly/plotly.min.js"' : ""} src="./${opts.bundle}"></script>
</body>
</html>`;
}

// CSP mirrors each provider's directives (cad/src/provider.ts getHtml,
// mesh/src/webviewChrome.ts buildPreviewHtml), with the kkss: app scheme in
// place of webview.cspSource and kkss-file: allowed for cad's loadUrl fetch
// pipeline.
const CAD_CSP = [
  `default-src 'none'`,
  `img-src kkss: blob: data:`,
  `style-src kkss: 'unsafe-inline'`,
  // cad 3.14.0 compressed glTF: 'wasm-unsafe-eval' lets the Draco/meshopt
  // decoders compile their WASM; worker-src blob: is for DRACOLoader's Blob
  // worker. Neither opens string-eval (no eval(), no 'unsafe-eval').
  `script-src kkss: 'wasm-unsafe-eval'`,
  `worker-src blob:`,
  `connect-src kkss: kkss-file: blob: data:`,
].join("; ");

const MESH_CSP = [
  `default-src 'none'`,
  `img-src kkss: https: data: blob:`,
  `style-src kkss: 'unsafe-inline'`,
  // vtk.js needs nothing beyond the scheme. mesh 4.8.0's experimental VTK-wasm
  // renderer adds exactly `'wasm-unsafe-eval'` so WebAssembly may compile —
  // never `'unsafe-eval'`, since the prepared glue is rewritten at build time
  // to need no dynamic code. That one token, and the two body attributes below,
  // are added per page load by app/main/mesh/rendererPage.ts (through the
  // kkss://app handler), never baked in here: the page is a build artifact, so
  // the runtime choice cannot be known when it is written.
  `script-src kkss:`,
  `worker-src blob:`,
  // The embedded Flowgraph editor is served from a localhost port (or an
  // https tunnel) resolved via asExternalUri at runtime, so frame-src is
  // scoped by scheme/host rather than an exact port (mdpaEditorProvider.ts /
  // vtkEditorProvider.ts getHtml).
  `frame-src http://localhost:* http://127.0.0.1:* https:`,
  `child-src blob:`,
  // connect-src already carries this scheme, which is what the VTK-wasm glue
  // needs to fetch its own .wasm (upstream adds `connect-src <cspSource>`, and
  // it is already there).
  `connect-src kkss: blob: data:`,
].join("; ");

/**
 * Replica of `webviewChrome.buildPreviewHtml`'s body — mirror it element for
 * element on every mesh bump. `buildPreviewHtml` cannot be called directly: it
 * bakes in one `<script>` and exactly two `<link>`s, while KKSS additionally
 * links `vscode-vars.css` and `mesh-overrides.css` and must load `shim.js`
 * BEFORE the bundle. Everything that can come from `webviewChrome.ts` does; the
 * only markup written out here is what that module inlines rather than exports.
 *
 * `buildPreviewHtml`'s `data-renderer` / `data-vtk-wasm-base` /
 * `data-renderer-fallback` attributes (mesh 4.8.0's renderer choice) are the
 * one thing deliberately NOT replicated: they depend on a user setting, and
 * this page is written once at build time. The kkss://app handler injects them
 * per load — see app/main/mesh/rendererPage.ts, which mirrors `buildCsp`'s
 * single `'wasm-unsafe-eval'` addition. The `<body …>` tag in `page()` is
 * therefore load-bearing: the injection appends to it and throws if it is gone.
 *
 * `MENUBAR_HTML` is emitted in full, but KKSS hides only its File pill and the
 * scene-theme picker (mesh-overrides.css) — the native menu owns both — while
 * the strip and its document chip (`#doc-chip`, fed by `documentInfo`) stay
 * visible. `webview/main.ts` looks the hidden nodes up by id, including
 * `#theme-select`, which the shared `sceneTheme` setting drives through
 * `initialState`, so dropping them would leave those lookups null.
 * `STATUSBAR_HTML` is the last child of `#app`, after `#main`, exactly as in
 * `buildPreviewHtml`, with mesh 5.10.0's `COMMANDLINE_HTML` between them — the
 * bottom command bar that runs every operation and UI action as text. It is
 * purely webview-side (its own View-menu button and `/` focus shortcut), so
 * like the panes it arrives with the markup rather than through host plumbing.
 *
 * Deliberately NOT mirrored: `buildPreviewHtml`'s `startEmpty` branch (the
 * `data-start-empty` body attribute and the `#empty-hint` overlay, added in
 * mesh 3.15.0 for its standalone empty panel). KKSS has no such state — a mode
 * screen always holds at least one tab — and `webview/main.ts` guards the whole
 * branch on `document.body.dataset.startEmpty`, so omitting it is inert.
 */
function meshBody(): string {
  return `  ${LOADING_HTML}
  <div id="app" style="display:none">
    ${MENUBAR_HTML}
    ${RIBBON_HTML}
    <div id="main">
    ${SIDEBAR_HTML}
    <div id="sidebar-resizer" role="separator" aria-orientation="vertical" tabindex="0" title="Drag or press ArrowLeft/ArrowRight to resize the sidebar"></div>
    <div id="viewport">
      <div id="vtk-sub">
      <div id="cut-panel" class="hidden">${CUT_PANEL_HTML}
      </div>
      <div id="toolbar">${TOOLBAR_HTML}
      </div>
      ${VIEW_MENU_HTML}
      ${ADVANCED_MENU_HTML}
      <div id="find-bar">
        <select id="find-type">
          <option>Node</option>
          <option>Element</option>
          <option>Condition</option>
          <option>Geometry</option>
        </select>
        <input id="find-id" type="number" min="1" placeholder="ID" />
        <button id="find-go">Go</button>
        <button id="find-label" title="Locate it and label it">Label</button>
        <button id="find-close" title="Close">${icon("close")}</button>
        <span id="find-status"></span>
      </div>
      <div id="label-bar"><span>Label by</span>
        <select id="label-source">
          <option value="id">Id</option>
          <option value="propertyId">Properties id</option>
          <option value="smp">SubModelPart</option>
          <option value="field">Active field</option>
        </select>
      </div>
      <div id="render-root"></div>
      </div>
      ${FLOWGRAPH_PANE_HTML}
      ${PLOT_PANE_HTML}
    </div>
    </div>
    ${COMMANDLINE_HTML}
    ${STATUSBAR_HTML}
  </div>`;
}

const outDir = path.join(process.cwd(), "out", "renderer");
fs.mkdirSync(path.join(outDir, "cad"), { recursive: true });
fs.mkdirSync(path.join(outDir, "mesh"), { recursive: true });

fs.writeFileSync(
  path.join(outDir, "cad", "index.html"),
  page({
    title: "KKSS — CAD Preview",
    csp: CAD_CSP,
    bundle: "viewer.js",
    css: ["viewer.css", "cad-overrides.css"],
    body: `  ${viewerBodyHtml()}`,
  })
);
fs.writeFileSync(
  path.join(outDir, "mesh", "index.html"),
  page({
    title: "KKSS — Mesh Preview",
    csp: MESH_CSP,
    bundle: "webview.js",
    css: ["design-system.css", "style.css", "plots.css", "mesh-overrides.css"],
    body: meshBody(),
  })
);

// Standalone plotting shares the upstream skeleton and the same isolated bridge.
fs.writeFileSync(path.join(outDir, "mesh", "plots.html"),
  plotHtml("./plots.js", "./plotly/plotly.min.js", "./design-system.css", "./plots.css", "kkss-plots", "kkss:")
    .replace("</head>", '<link rel="stylesheet" href="../theme/vscode-vars.css"></head>')
    .replace('<script nonce="kkss-plots"', '<script nonce="kkss-plots" src="./shim.js"></script><script nonce="kkss-plots"'));

console.log("gen-webview-html: wrote CAD, mesh and standalone plotting pages");
