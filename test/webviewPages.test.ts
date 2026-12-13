/**
 * Guards on the generated webview pages (out/renderer/{cad,mesh}/index.html).
 * Skipped when the build has not run — CI always builds first.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

const outDir = path.join(__dirname, "..", "out", "renderer");
const built = fs.existsSync(path.join(outDir, "cad", "index.html"));

describe.skipIf(!built)("generated webview pages", () => {
  const read = (mode: string) => fs.readFileSync(path.join(outDir, mode, "index.html"), "utf8");

  it("loads the shim before the extension bundle", () => {
    for (const [mode, bundle] of [
      ["cad", "viewer.js"],
      ["mesh", "webview.js"],
    ] as const) {
      const html = read(mode);
      const shimAt = html.indexOf("shim.js");
      const bundleAt = html.indexOf(bundle);
      expect(shimAt).toBeGreaterThan(-1);
      expect(bundleAt).toBeGreaterThan(shimAt);
    }
  });

  it("carries the cad viewer DOM from viewerDom.ts", () => {
    // Stable anchors of viewerBodyHtml(): app layout, file menu, edits panel.
    const html = read("cad");
    for (const anchor of ['id="app"', 'id="layout"', 'id="file-menu"', 'id="edits-panel"']) {
      expect(html).toContain(anchor);
    }
    // cad 1.10.0: New Blank Model in the File ▾ dropdown, and a collapse
    // chevron on every sidebar section header (setupCollapsiblePanels wires
    // them by class, so a stale page would leave all nine inert).
    expect(html).toContain('id="menu-new"');
    expect(html).toContain('class="panel-chevron"');
    // cad 3.0.0's chrome: the host fills these through `documentInfo` and
    // `kernelStatus`, so a page missing them would silently drop both messages.
    for (const anchor of ['id="statusbar"', 'id="doc-chip"', 'id="advanced-group"', 'id="kernel-status-text"']) {
      expect(html).toContain(anchor);
    }
    // cad 3.18.0's Printability panel: main.ts binds it by id, so a stale page
    // would leave its checks inert.
    expect(html).toContain('id="printability-panel"');
    // cad 3.28.0's Draft panel: same binding-by-id contract; without the panel
    // markup the draftRequest handler never gets a trigger.
    expect(html).toContain('id="draft-panel"');
    // cad 3.32.0: the Surface Tools panel and the hanging-node links toggle.
    expect(html).toContain('id="surface-tools-panel"');
    expect(html).toContain('id="meshing-links-toggle"');
    // cad 3.19.0's Mesh Health ▸ Fit to CAD… button (meshio++ fitCad): same
    // binding-by-id contract as the panel itself, and the host's
    // fitMeshToCadButtonClicked handler is what makes the click do anything.
    expect(html).toContain('id="mesh-health-fit"');
    // cad 3.24.0's Mesh Health ▸ Merge facets checkbox: promote posts
    // mergeFacets, so a stale page would silently drop the flag.
    expect(html).toContain('id="mesh-health-merge"');
    // cad 3.41/3.42: the sidebar Browser and the Zebra display mode.
    for (const anchor of ['id="browser-panel"', 'id="vc-zebra-group"']) expect(html).toContain(anchor);
    // cad 3.35.0's ribbon command strip and the collapsible op grid toggle: the
    // ribbon script builds into these containers by id.
    for (const anchor of ['id="ribbon"', 'id="ribbon-tabs"', 'id="ribbon-groups"', 'id="ribbon-more"', 'id="edits-grid-toggle"']) {
      expect(html).toContain(anchor);
    }
  });

  it("carries the mesh provider skeleton", () => {
    const html = read("mesh");
    // #menubar + #main arrived with mesh 3.0.0's unified chrome; style.css's
    // whole layout hangs off them.
    for (const anchor of [
      'id="loading"',
      'id="app"',
      'id="menubar"',
      'id="main"',
      'id="sidebar"',
      'id="render-root"',
      'id="find-bar"',
      'data-action="selection"',
      'data-action="propertiesEditor"',
    ]) {
      expect(html).toContain(anchor);
    }
    // The redesigned sidebar (mesh 4.x on the CAD v3 chrome): webview/sidebar.ts
    // wires each section's collapse by the chevron BUTTON, and the read-only
    // sections live in the collapsed Advanced group. A stale page would leave
    // every section header inert.
    for (const anchor of [
      'class="panel-chevron"',
      'id="advanced-group"',
      'id="advanced-count"',
      'id="sidebar-resizer" role="separator"',
    ]) {
      expect(html).toContain(anchor);
    }
    // mesh 5.29.0's Mesh Modification forms (Select region, Wall thickness) and
    // the optimizeVolume objective/ring fields arrive with the imported sidebar
    // fragment; webview/meshMod.ts binds each by id.
    // mesh 5.32.0's ALE quality panel and mirror/revolve/sector view modes are
    // menu buttons with no native-menu fallback.
    for (const action of ["aleQuality", "mirror", "revolve", "sector", "recoverFlux", "sectionResultant", "loadCombine", "modeAnimation"]) {
      expect(html).toContain(`data-action="${action}"`);
    }
    // mesh 5.31.0's seven meshio++ 18.1 forms ride the same fragment.
    for (const anchor of ['id="untangle-form"', 'id="morph-form"', 'id="registerRigid-form"', 'id="geodesicDistance-form"', 'id="prepareMetric-form"']) {
      expect(html).toContain(anchor);
    }
    for (const anchor of ['id="selreg-form"', 'id="thick-form"', 'data-op="selectRegion"', 'data-op="thickness"', 'id="ov-ring"']) {
      expect(html).toContain(anchor);
    }
    // mesh 5.40.0's Adapt tetrahedra (size field) form rides the same fragment;
    // webview/meshMod.ts binds av-hmin … av-iter and the adaptVolume op.
    for (const anchor of ['id="av-form"', 'data-op="adaptVolume"', 'id="av-hmin"', 'id="av-size"', 'id="av-metric"', 'id="av-iter"']) {
      expect(html).toContain(anchor);
    }
    // #stats is filled by renderStats() wherever it sits — it must still exist.
    expect(html).toContain('id="stats"');
    // mesh 4.x's document chip and status bar: the providers post `documentInfo`
    // and `engineStatus` and statusBar.ts looks these up by id, so a stale
    // meshBody() would silently drop both in KKSS only.
    for (const anchor of ['id="statusbar"', 'id="doc-chip"', 'id="engine-status"', 'id="sb-cursor"', 'id="ribbon"', 'id="ribbon-tabs"', 'id="ribbon-body"']) {
      expect(html).toContain(anchor);
    }
    // The status bar is the LAST child of #app, after #main.
    expect(html.indexOf('id="statusbar"')).toBeGreaterThan(html.indexOf('id="main"'));
    expect(html.indexOf('id="statusbar"')).toBeGreaterThan(html.indexOf('id="render-root"'));
  });

  it("carries the View and Advanced menus (meshBody() replicates the providers' toolbar)", () => {
    // Node IDs / Grid / Screenshot live in #view-popup and Mesh Size / Spheres
    // / Face normals / Export skin / Lighting / Bookmarks in #advanced-popup,
    // both siblings of #toolbar — webview/main.ts looks them up by id, so a
    // stale meshBody() would leave every one of them dead in KKSS only.
    const html = read("mesh");
    expect(html).toContain('id="view-popup"');
    expect(html).toContain('id="advanced-popup"');
    for (const action of ["viewMenu", "advanced", "inspect"]) {
      expect(html).toContain(`data-action="${action}"`);
    }
    // "edges" is mesh 3.14.4's global edge-line toggle — it lives in the
    // visible #view-popup, not the hidden #menubar, so it is KKSS's only route
    // to it and there is no native-menu fallback if the markup goes stale.
    for (const action of ["nodeIds", "grid", "edges", "screenshot", "meshSize", "spheres", "normals", "exportSkin", "lighting", "bookmarks"]) {
      expect(html).toContain(`data-action="${action}"`);
    }
    // mesh 5.18.0's Volume view lives in the visible Advanced menu; it has no
    // native-menu fallback, so a stale page removes the feature entirely.
    expect(html).toContain('data-action="volume"');
  });

  it("carries the redesigned Clip controls", () => {
    // mesh 3.0.0 reparents #cut-panel's controls into the nav dock (the inline
    // CLIP group and its ⋯ popover); the Off/On toggle and the Free
    // oblique-normal inputs are ids main.ts wires by hand.
    const html = read("mesh");
    for (const anchor of ['id="cut-toggle"', 'id="cut-free-inputs"', 'id="cut-normal-x"']) {
      expect(html).toContain(anchor);
    }
  });

  it("carries mesh 4.23's import, grouped exports, report inspector and density-field controls", () => {
    const html = read("mesh");
    for (const anchor of ['data-menu="import"', 'data-export-group="0"', 'data-action="exportReport"', 'id="cvt-density-field"']) {
      expect(html).toContain(anchor);
    }
  });

  it("stages scientific plots without widening script CSP", () => {
    const html = read("mesh");
    for (const id of ["plot-pane", "plot-resizer", "plot-restore", "plot-app", "plot-chart"]) expect(html).toContain(`id="${id}"`);
    expect(html.indexOf('id="plot-pane"')).toBeGreaterThan(html.indexOf('id="flowgraph-pane"'));
    expect(html).toContain('id="preview-main"');
    expect(html).toContain('data-plot-library="./plotly/plotly.min.js"');
    expect(html.indexOf('href="./plots.css"')).toBeGreaterThan(html.indexOf('href="./style.css"'));
    expect(html).not.toContain("'unsafe-eval'");
    const standalone = fs.readFileSync(path.join(outDir, "mesh/plots.html"), "utf8");
    expect(standalone.indexOf('src="./shim.js"')).toBeLessThan(standalone.indexOf('src="./plots.js"'));
    expect(standalone).toContain("script-src 'nonce-kkss-plots'");
    expect(standalone).not.toContain("'unsafe-eval'");
    for (const file of ["plots.js", "plots.css", "plotly/plotly.min.js", "plotly/LICENSE"]) expect(fs.existsSync(path.join(outDir, "mesh", file))).toBe(true);
    expect(fs.existsSync(path.join(outDir, "../plotWorker.js"))).toBe(true);
  });

  it("links design-system.css before style.css, then the KKSS overrides", () => {
    // style.css resolves 37 --ds-* tokens defined only in design-system.css, and
    // mesh-overrides.css hides the File pill and theme picker — order decides all three.
    const html = read("mesh");
    const ds = html.indexOf("design-system.css");
    const style = html.indexOf("./style.css");
    const overrides = html.indexOf("mesh-overrides.css");
    expect(ds).toBeGreaterThan(-1);
    expect(style).toBeGreaterThan(ds);
    expect(overrides).toBeGreaterThan(style);
  });

  it("links the CAD overrides after the submodule stylesheet", () => {
    // cad-overrides.css clears the tab-strip overlay width in #menubar; it must
    // come after viewer.css to win, like the mesh overrides above.
    const html = read("cad");
    expect(html.indexOf("cad-overrides.css")).toBeGreaterThan(html.indexOf("./viewer.css"));
  });

  it("keeps vtk.js blob workers allowed in the mesh CSP", () => {
    expect(read("mesh")).toContain("worker-src blob:");
  });

  it("emits the mesh page in its vtk.js form, with the renderer left to the host", () => {
    // The page is a build artifact, so nothing renderer-specific may be baked
    // into it: `kratos.preview.renderer` is chosen per load by the kkss://app
    // handler (app/main/mesh/rendererPage.ts), and vtk.js must see the exact
    // CSP the generator wrote. rendererPage.test.ts covers the rewrite itself.
    const html = read("mesh");
    expect(html).not.toContain("data-renderer");
    // mesh 5.45.0: the webview Rust core compiles WebAssembly under every
    // renderer, so upstream's buildCsp carries the token unconditionally (and
    // the host adds only data-mdpa-core-base per load). Never 'unsafe-eval'.
    expect(html).not.toContain("data-mdpa-core-base");
    expect(html).toContain("script-src kkss: 'wasm-unsafe-eval'");
    expect(html).not.toContain("'unsafe-eval'");
    // The injection point the rewrite depends on — emitted bare, and the
    // attributes go in front of its `>`.
    expect(html).toMatch(/<body>/);
    // mesh 5.38/5.39: element/condition labels (find-bar Label button + label-bar).
    for (const anchor of ['id="find-label"', 'id="label-bar"', 'id="label-source"']) expect(html).toContain(anchor);
  });

  it("allows kkss-file fetches in the cad CSP (loadUrl pipeline)", () => {
    expect(read("cad")).toMatch(/connect-src[^;]*kkss-file:/);
  });
});

/**
 * The chat page is hand-written rather than generated, but it grew DOM the
 * renderer looks up by id, and its CSP is the strictest in the app — worth the
 * same guard now that both can drift.
 */
describe.skipIf(!fs.existsSync(path.join(outDir, "chat", "index.html")))("chat sidebar page", () => {
  const html = () => fs.readFileSync(path.join(outDir, "chat", "index.html"), "utf8");

  it("keeps the strict CSP (no new source is needed for the history popover)", () => {
    expect(html()).toContain(
      `content="default-src 'none'; style-src kkss:; script-src kkss:; img-src kkss: data:"`
    );
  });

  it("carries the nodes chat.ts looks up by id", () => {
    for (const anchor of [
      'id="messages"',
      'id="chat-title"',
      'id="servers"',
      'id="history"',
      'id="history-btn"',
      'id="new-btn"',
      'id="hide-btn"',
      'id="input"',
      'id="send-btn"',
      'id="composer-options"',
      'id="model-select"',
      'id="model-input"',
      'id="think-select"',
      'id="attachments"',
      'id="attach-list"',
      'id="attach-notice"',
      'id="attach-btn"',
      'id="file-input"',
    ]) {
      expect(html()).toContain(anchor);
    }
  });
});

/**
 * The tab-strip overlay shares the viewer menu-bar row, so its build inputs
 * (page, bundle, preload) and the node tabs.ts looks up by id are pinned like
 * the chat page above.
 */
describe.skipIf(!fs.existsSync(path.join(outDir, "tabs", "index.html")))("tab strip overlay page", () => {
  const html = () => fs.readFileSync(path.join(outDir, "tabs", "index.html"), "utf8");

  it("keeps the shell-grade CSP", () => {
    expect(html()).toContain(
      `content="default-src 'none'; style-src kkss:; script-src kkss:; img-src kkss: data:"`
    );
  });

  it("carries the node tabs.ts looks up by id", () => {
    expect(html()).toContain('id="tab-strip"');
  });
});
