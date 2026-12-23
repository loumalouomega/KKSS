/**
 * The Rust/WASM compute cores must land where each consumer looks for them.
 * A missing tree is not a build failure upstream (every caller falls back to
 * TypeScript), so without this a bad staging step would silently cost the
 * speed-up and nothing else.
 *
 *   kkss-core: out/kkss_core.wasm (live guards and report plots)
 *   cad-core  (cad 3.47.0):  out/cad-core/             compute worker  (__dirname)
 *                            out/cad-runtime/dist/cad-core/  kernel worker + MCP server
 *                            out/renderer/dist/cad-core/     webview (../dist/ from viewer.js)
 *   mdpa-core (mesh 5.42/5.45): out/mdpa-core/          main, mcpServer, workers
 *                            out/renderer/mesh/mdpa-core/    webview (data-mdpa-core-base)
 *                            out/media/mdpa-core/            headless view_render page
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { createRequire } from "node:module";

const out = path.resolve(__dirname, "../out");
const built = fs.existsSync(path.join(out, "main.js"));

describe.skipIf(!built)("staged Rust/WASM cores", () => {
  const files = [
    "kkss_core.wasm",
    "workflowAnalysis.worker.js",
    "cad-core/cad_core.js",
    "cad-core/cad_core_bg.wasm",
    "cad-runtime/dist/cad-core/cad_core.js",
    "cad-runtime/dist/cad-core/cad_core_bg.wasm",
    "renderer/dist/cad-core/cad_core_bg.wasm",
    "mdpa-core/mdpa_core.js",
    "mdpa-core/mdpa_core_bg.wasm",
    "renderer/mesh/mdpa-core/mdpa_core_bg.wasm",
    "media/mdpa-core/mdpa_core_bg.wasm",
  ];
  it.each(files)("%s exists and is non-empty", (rel) => {
    expect(fs.statSync(path.join(out, rel)).size).toBeGreaterThan(1000);
  });

  it("serves one cad-core binary everywhere (the webview's is the Node build's)", () => {
    const bytes = (rel: string) => fs.readFileSync(path.join(out, rel));
    const node = bytes("cad-core/cad_core_bg.wasm");
    expect(bytes("cad-runtime/dist/cad-core/cad_core_bg.wasm").equals(node)).toBe(true);
    expect(bytes("renderer/dist/cad-core/cad_core_bg.wasm").equals(node)).toBe(true);
  });

  it("instantiates the staged convergence core and exposes both reductions", () => {
    const bytes = fs.readFileSync(path.join(out, "kkss_core.wasm"));
    expect(bytes.equals(fs.readFileSync(path.resolve(__dirname, "../app/main/services/workflows/kkss_core.wasm")))).toBe(true);
    const core = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
    expect(typeof core.guard).toBe("function");
    expect(typeof core.envelope).toBe("function");
  });

  it("instantiates the staged Node glue of both upstream cores", () => {
    const cad = createRequire(path.join(out, "cad-core/cad_core.js"))(path.join(out, "cad-core/cad_core.js"));
    expect(typeof cad.weldSoup).toBe("function");
    const mdpa = createRequire(path.join(out, "mdpa-core/mdpa_core.js"))(path.join(out, "mdpa-core/mdpa_core.js"));
    expect(typeof mdpa.WasmMdpaSummaryScanner).toBe("function");
    expect(typeof mdpa.WasmModalMass).toBe("function");
    expect(typeof mdpa.nearestGauss).toBe("function");
  });

  it("serves the mesh page with the core base and a CSP that never allows unsafe-eval", () => {
    const html = fs.readFileSync(path.join(out, "renderer/mesh/index.html"), "utf8");
    expect(html).toContain("script-src kkss: 'wasm-unsafe-eval'");
    expect(html).not.toContain("'unsafe-eval'");
  });
});
