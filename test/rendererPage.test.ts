/**
 * app/main/mesh/rendererPage.ts — the renderer decision KKSS makes per mesh
 * page load, and the two rewrites that carry it into the webview.
 *
 * mesh 4.8.0 picks the backend (vtk.js | VTK-wasm) in `previewHtml.ts` while it
 * BUILDS a preview's HTML. KKSS cannot use that seam — its page is a build
 * artifact and the fake webview discards the providers' HTML — so this is the
 * same decision, taken here with mesh's own pure module, and applied by
 * rewriting the served page.
 *
 * Two properties are defended here. First, with vtk.js selected the served
 * page must be byte-for-byte the generated one (mesh 5.45.0 made
 * `'wasm-unsafe-eval'` unconditional, so the generated CSP already carries
 * it and the rewrite must not touch the CSP at all). Second, the CSP must
 * never contain `'unsafe-eval'` — a rewrite that quietly widened it would
 * be a CSP regression the generated page cannot show. (Since mesh 6.1.0
 * VTK-wasm is the upstream default renderer, so an unset setting selects
 * it when its runtime is installed.)
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { applyLocale, applyMdpaCore, applyRenderer, applyRibbon, ribbonFull, rendererAssetsPresent, rendererDecision } from "../app/main/mesh/rendererPage";

/** A stand-in for the generated page: the anchors the rewrite relies on. The
 *  body is emitted BARE by `tools/webviewMarkup.ts`, which is the case that has
 *  to work; a tagged one is covered too, since that is what upstream emits. */
const PAGE = [
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src kkss: https: data: blob:; style-src kkss: \'unsafe-inline\'; script-src kkss: \'wasm-unsafe-eval\'; worker-src blob:; connect-src kkss: blob: data:" />',
  "<body>",
  '<div id="app"></div>',
].join("\n");

const TAGGED_PAGE = PAGE.replace("<body>", '<body data-theme="dark">');

describe("applyMdpaCore", () => {
  it("is the identity without the staged webview core", () => {
    expect(applyMdpaCore(PAGE, false)).toBe(PAGE);
  });

  it("carries data-mdpa-core-base the way buildPreviewHtml does, beside the renderer attributes", () => {
    expect(applyMdpaCore(PAGE, true)).toContain('<body data-mdpa-core-base="./mdpa-core">');
    expect(applyMdpaCore(TAGGED_PAGE, true)).toContain('<body data-theme="dark" data-mdpa-core-base="./mdpa-core">');
    const both = applyMdpaCore(applyRenderer(PAGE, { renderer: "vtkwasm", base: "./vtk-wasm" }), true);
    expect(both).toContain('data-renderer="vtkwasm" data-vtk-wasm-base="./vtk-wasm" data-mdpa-core-base="./mdpa-core"');
    // The CSP is not this function's business.
    expect(both.match(/wasm-unsafe-eval/g)).toHaveLength(1);
  });

  it("fails loudly when the body anchor is gone", () => {
    expect(() => applyMdpaCore("<html></html>", true)).toThrow(/<body>/);
  });
});

describe("applyLocale", () => {
  const LOCALE_PAGE =
    '<!DOCTYPE html>\n<html lang="en">\n<head><title>File</title></head>\n<body>\n<button title="Close">Close</button>\n<script src="./x.js"></script>\n</body>\n</html>';

  it("is the identity for English", () => {
    expect(applyLocale(LOCALE_PAGE, "en")).toBe(LOCALE_PAGE);
  });

  it("sets lang and data-locale and translates the body only", () => {
    const out = applyLocale(LOCALE_PAGE, "es");
    expect(out).toContain('<html lang="es">');
    expect(out).toContain('<body data-locale="es">');
    expect(out).toContain('<button title="Cerrar">Cerrar</button>');
    expect(out).toContain("<title>File</title>");
  });

  it("composes after the renderer rewrite", () => {
    const withRenderer = applyRenderer(PAGE.replace("<body>", "<html lang=\"en\"><body>"), {
      renderer: "vtkwasm",
      base: "./vtk-wasm",
    });
    const out = applyLocale(withRenderer, "es");
    expect(out).toContain('data-locale="es"');
    expect(out).toContain('data-renderer="vtkwasm"');
  });

  it("fails loudly on a page it cannot rewrite", () => {
    expect(() => applyLocale("<body></body>", "es")).toThrow(/cannot apply the locale/);
  });
});

describe("applyRibbon", () => {
  it("adds data-ribbon to <body> only when on", () => {
    expect(applyRibbon("<html><body class=\"x\"></body></html>", true)).toContain('<body class="x" data-ribbon="1">');
    const page = "<html><body></body></html>";
    expect(applyRibbon(page, false)).toBe(page);
    expect(applyRibbon(page, false, true)).toBe(page);
  });
  it("asks for every command only when the setting says full", () => {
    const page = "<html><body></body></html>";
    expect(applyRibbon(page, true)).not.toContain("data-ribbon-commands");
    expect(applyRibbon(page, true, true)).toContain('<body data-ribbon="1" data-ribbon-commands="full">');
    expect(["essential", "full", "bogus", 1].map((v) => ribbonFull(v))).toEqual([false, true, false, false]);
  });
  it("fails loudly without a <body>", () => {
    expect(() => applyRibbon("<html></html>", true)).toThrow(/no <body>/);
  });
});

describe("applyRenderer", () => {
  it("leaves the page byte-identical for vtk.js", () => {
    for (const page of [PAGE, TAGGED_PAGE]) {
      for (const decision of [
        { renderer: "vtkjs" as const },
        { renderer: "vtkjs" as const, base: "./vtk-wasm" },
      ]) {
        expect(applyRenderer(page, decision)).toBe(page);
      }
    }
  });

  it("carries VTK-wasm the way buildPreviewHtml does", () => {
    const html = applyRenderer(PAGE, { renderer: "vtkwasm", base: "./vtk-wasm" });
    // The attributes webview/main.ts reads (dataset.renderer /
    // dataset.vtkWasmBase).
    expect(html).toContain('<body data-renderer="vtkwasm" data-vtk-wasm-base="./vtk-wasm">');
    expect(applyRenderer(TAGGED_PAGE, { renderer: "vtkwasm", base: "./vtk-wasm" })).toContain(
      '<body data-theme="dark" data-renderer="vtkwasm" data-vtk-wasm-base="./vtk-wasm">'
    );
    // The CSP is left exactly as generated: one wasm token, never a second one.
    expect(html).toContain("script-src kkss: 'wasm-unsafe-eval'");
    expect(html.match(/wasm-unsafe-eval/g)).toHaveLength(1);
    expect(html).not.toContain("'unsafe-eval'");
    expect(html).toContain("connect-src kkss: blob: data:");
  });

  it("announces a host-side fallback without switching renderer", () => {
    // What mesh emits when the setting asks for VTK-wasm and the runtime is not
    // installed: no data-renderer (so the webview boots vtk.js) plus the reason,
    // which main.ts turns into the same one-line status note.
    const html = applyRenderer(PAGE, { renderer: "vtkjs", fallbackReason: "assets-missing" });
    expect(html).toContain('data-renderer-fallback="assets-missing"');
    expect(html).not.toContain('data-renderer="vtkwasm"');
    expect(html.match(/wasm-unsafe-eval/g)).toHaveLength(1);
  });

  it("fails loudly rather than silently serving the default", () => {
    // A page that stopped being generated the way the rewrite expects would
    // otherwise fall back to vtk.js forever, with nothing to show for it.
    expect(() => applyRenderer("<html></html>", { renderer: "vtkwasm", base: "./vtk-wasm" })).toThrow(
      /<body>/,
    );
    // A near-miss anchor must fail too, rather than matching some other tag.
    expect(() =>
      applyRenderer('<meta content="default-src \'none\'" /><bodyy data-theme="dark">', {
        renderer: "vtkwasm",
        base: "./vtk-wasm",
      }),
    ).toThrow(/<body>/);
  });
});

describe("rendererDecision", () => {
  const marker = (dir: string) =>
    path.join(dir, "renderer", "mesh", "vtk-wasm", "vtkWebAssembly.wasm");

  it("reads the runtime's presence out of the bundle directory", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-renderer-"));
    try {
      expect(rendererAssetsPresent(dir)).toBe(false);
      const wasm = marker(dir);

      fs.mkdirSync(path.dirname(wasm), { recursive: true });
      fs.writeFileSync(wasm, "");
      expect(rendererAssetsPresent(dir)).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("never routes to VTK-wasm in an installation without the runtime", () => {
    // The setting asks for it, but the runtime is not installed: mesh's
    // `selectRendererAtHost` turns that into vtk.js plus the reason the webview
    // shows, rather than a page that cannot boot.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-renderer-"));
    try {
      expect(rendererDecision(dir, "vtkwasm")).toEqual({
        renderer: "vtkjs",
        fallbackReason: "assets-missing",
        base: undefined,
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("selects VTK-wasm only when it is both asked for and installed", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-renderer-"));
    try {
      const wasm = path.join(dir, "renderer", "mesh", "vtk-wasm", "vtkWebAssembly.wasm");
      fs.mkdirSync(path.dirname(wasm), { recursive: true });
      fs.writeFileSync(wasm, "");
      expect(rendererDecision(dir, "vtkwasm")).toEqual({
        renderer: "vtkwasm",
        fallbackReason: undefined,
        base: "./vtk-wasm",
      });
      // No setting at all: mesh 6.1.0's default renderer is VTK-wasm.
      expect(rendererDecision(dir, undefined)).toMatchObject({ renderer: "vtkwasm" });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
