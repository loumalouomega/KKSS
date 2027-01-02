/**
 * Worker-thread host for the cad submodule's heavy WASM services (OpenCascade
 * tessellation + Gmsh meshing). These are multi-second blocking calls; in
 * VS Code they only block the extension host, but in Electron's main process
 * they would freeze the whole UI — so they run here, behind a tiny RPC
 * (see cadComputeClient.ts). The submodule functions are called unmodified;
 * `extensionPath` points at out/cad-runtime, which carries the dist/-shaped
 * WASM layout occtService/gmshService expect.
 */
import { parentPort } from "node:worker_threads";
import * as occt from "../../cad/src/occtService";
import * as repair from "../../cad/src/meshRepairService";
import * as gmsh from "../../cad/src/gmshService";
import * as massProps from "../../cad/src/massProperties";
import * as entityFacts from "../../cad/src/entityFacts";
import * as meshio from "../../cad/src/meshioService";
// cad 3.22.0 moved auto-decimate off meshio++'s quadric `decimate` onto mmgs
// (coarsenStlBoundary, Hausdorff-bisected) — an MMG run, hence worker-only.
import * as mmgCoarsen from "../../cad/src/mmgCoarsen";
// CPU-only, but it pulls in three + the webview facet segmenter — keep that
// out of the main bundle.
import * as meshioParts from "../../cad/src/meshioRegionParts";
import * as meshEditBake from "../../cad/src/meshEditBake";
// cad 1.3.0 moved every kernel call behind a forked child (kernelWorker.ts);
// this worker is KKSS's equivalent, so it mirrors that file's handler table.
import * as hitTestService from "../../cad/src/hitTestService";
import * as meshHeal from "../../cad/src/meshHeal";
import * as primitiveReport from "../../cad/src/primitiveReport";
import * as meshRegionFit from "../../cad/src/meshRegionFit";
import * as primitiveWrite from "../../cad/src/primitiveWrite";
import * as svgSilhouetteHost from "../../cad/src/svgSilhouetteHost";
import * as modelDiffHost from "../../cad/src/modelDiffHost";
import * as partsRevisionHost from "../../cad/src/partsRevisionHost";
import * as blendSizeHost from "../../cad/src/blendSizeHost";
import * as stepPartsService from "../../cad/src/stepPartsService";
import * as brepHealth from "../../cad/src/brepHealth";
import * as passageAnalysis from "../../cad/src/passageAnalysisHost";
import * as meshDeviation from "../../cad/src/meshDeviationHost";
import * as printabilityHost from "../../cad/src/printabilityHost";
// cad 3.28.0's Draft / undercut facts: the kernel half of `check_draft` and of
// the Draft panel's overlay, beside the printability host it mirrors.
import * as draftAnalysisHost from "../../cad/src/draftAnalysisHost";
// cad 3.19.0's Fit to CAD: meshio++ fitCad over a segmented, primitive-fitted
// closed skin — the analytic counterpart of meshHeal's promotion.
import * as meshFitCad from "../../cad/src/meshFitCad";
// cad 3.32.0's Surface Tools panel: snap a surface mesh onto exact CAD faces
// and grow prism layers (meshio++ 17.23, kernel-free).
import * as meshProjectCad from "../../cad/src/meshProjectCad";
import * as prismLayers from "../../cad/src/prismLayers";
// cad 3.14.0 compressed glTF: Draco/meshopt geometry expansion runs in the
// kernel worker (WASM decoders never run in the host process).
import * as gltfDecode from "../../cad/src/gltfDecode";
// cad 3.26.0's OpenSCAD WASM port: .scad evaluation without an installed
// binary (convertScadViaWasm). Worker-side for the same reason as the binary
// path's cwd trick — `use`/`include` resolve relative to the source file.
import * as scadWasm from "../../cad/src/scadWasmService";
// cad 4.2–4.4 interactive host ports: B-rep refit, interface detection and
// small-feature reporting.
import * as brepRefit from "../../cad/src/brepRefit";
import * as interfaceDetection from "../../cad/src/interfaceDetection";
import * as smallFeatureHost from "../../cad/src/smallFeatureHost";
import * as hexReadinessHost from "../../cad/src/hexReadinessHost";
import * as disassemblyHost from "../../cad/src/disassemblyHost";
import * as edgeReferenceHost from "../../cad/src/edgeReferenceHost";
import * as faceOutlineHost from "../../cad/src/faceOutlineHost";
import * as ruleMeasure from "../../cad/src/ruleMeasure";
// The parsed-B-rep cache holds live OCCT handles, so it lives here rather than
// in the host (see the module's own doc comment).
import * as brepCache from "./cadBRepCache";
// cad 3.47.0 STEP face colours: the module also exports the oc-level
// `readStepFaceColours(oc, tmp)`, so it is bound by hand below rather than
// spread (the RPC name is the DocumentPipeline key, the kernel entry point is
// `readStepFaceColoursForBytes`).
import { readStepFaceColoursForBytes } from "../../cad/src/xcafColours";
// cad 4.0.0's B-rep panels (curvature, sheet metal, symmetry, flow volume,
// sketch solve) run kernel-side like the panels above; the two STEP fact
// reads are bound by hand for the same reason as the colours — their
// modules also export the oc-level functions of the same name.
import * as curvature from "../../cad/src/curvature";
import * as flowVolume from "../../cad/src/flowVolume";
import * as sheetMetal from "../../cad/src/sheetMetal";
import * as sketchSolver from "../../cad/src/sketchSolver";
import { readStepLayerFactsForBytes } from "../../cad/src/xcafLayerRead";
import { readStepPmiFactsForBytes } from "../../cad/src/xcafPmiRead";

interface RpcRequest {
  id: number;
  method: string;
  args: unknown[];
}

// No exported name may collide across these modules — a collision silently
// shadows, so `assertNoCollisions` below turns it into a startup failure
// instead of a mystery at call time.
const modules: Array<[string, object]> = [
  ["occtService", occt],
  ["gmshService", gmsh],
  ["meshRepairService", repair],
  ["massProperties", massProps],
  ["entityFacts", entityFacts],
  ["meshioService", meshio],
  ["mmgCoarsen", mmgCoarsen],
  ["meshioRegionParts", meshioParts],
  ["meshEditBake", meshEditBake],
  ["hitTestService", hitTestService],
  ["meshHeal", meshHeal],
  ["primitiveReport", primitiveReport],
  ["meshRegionFit", meshRegionFit],
  ["primitiveWrite", primitiveWrite],
  ["svgSilhouetteHost", svgSilhouetteHost],
  ["modelDiffHost", modelDiffHost],
  ["partsRevisionHost", partsRevisionHost],
  ["blendSizeHost", blendSizeHost],
  ["stepPartsService", stepPartsService],
  ["brepHealth", brepHealth],
  ["passageAnalysisHost", passageAnalysis],
  ["meshDeviationHost", meshDeviation],
  ["printabilityHost", printabilityHost],
  ["draftAnalysisHost", draftAnalysisHost],
  ["meshFitCad", meshFitCad],
  ["meshProjectCad", meshProjectCad],
  ["prismLayers", prismLayers],
  ["gltfDecode", gltfDecode],
  ["scadWasm", scadWasm],
  ["curvature", curvature],
  ["flowVolume", flowVolume],
  ["sheetMetal", sheetMetal],
  ["sketchSolver", sketchSolver],
  ["brepRefit", brepRefit],
  ["interfaceDetection", interfaceDetection],
  ["smallFeatureHost", smallFeatureHost],
  ["hexReadinessHost", hexReadinessHost],
  ["disassemblyHost", disassemblyHost],
  ["edgeReferenceHost", edgeReferenceHost],
  ["faceOutlineHost", faceOutlineHost],
  ["ruleMeasure", ruleMeasure],
  ["cadBRepCache", brepCache],
];

/** Every function the client can call by name. Exported for the test that compares the two lists. */
export const api: Record<string, (...args: never[]) => unknown> = {};
const owner = new Map<string, string>();
for (const [name, mod] of modules) {
  for (const [key, value] of Object.entries(mod)) {
    if (typeof value !== "function") continue;
    const previous = owner.get(key);
    if (previous) {
      throw new Error(
        `cadCompute.worker: "${key}" is exported by both ${previous} and ${name} — ` +
          `one would silently shadow the other. Rename the RPC or dispatch per module.`
      );
    }
    owner.set(key, name);
    api[key] = value as (...args: never[]) => unknown;
  }
}

if (api.readStepFaceColours) throw new Error('cadCompute.worker: "readStepFaceColours" is bound by hand but a module also exports it');
api.readStepFaceColours = readStepFaceColoursForBytes as unknown as (...args: never[]) => unknown;
if (api.readStepLayerFacts) throw new Error('cadCompute.worker: "readStepLayerFacts" is bound by hand but a module also exports it');
api.readStepLayerFacts = readStepLayerFactsForBytes as unknown as (...args: never[]) => unknown;
if (api.readStepPmiFacts) throw new Error('cadCompute.worker: "readStepPmiFacts" is bound by hand but a module also exports it');
api.readStepPmiFacts = readStepPmiFactsForBytes as unknown as (...args: never[]) => unknown;

const port = parentPort;
if (!port) throw new Error("cadCompute.worker must run as a worker thread");

port.on("message", async (req: RpcRequest) => {
  try {
    const fn = api[req.method];
    if (typeof fn !== "function") {
      throw new Error(`Unknown cadCompute method: ${req.method}`);
    }
    let value: unknown;
    try {
      value = await fn(...(req.args as never[]));
    } catch (first) {
      // OCCT crashed and was replaced (cad's wrapOcctFault). Every call depends
      // on its arguments alone, so once more on the fresh kernel is safe: the
      // same rule as cad's kernelWorker.ts.
      if (!(first instanceof Error && /^OCCT crashed .*the kernel has been reset/s.test(first.message))) throw first;
      value = await fn(...(req.args as never[]));
    }
    port.postMessage({ id: req.id, ok: true, value });
  } catch (err) {
    // cad 3.26.0's kernelIpc parity: the error's class name travels with the
    // message, so the host can tell a ScadWasmFallbackError (decline to the
    // binary path) from a genuine conversion failure — without it every
    // worker error arrives as a plain Error and WASM-first .scad conversion
    // would never fall back.
    port.postMessage({
      id: req.id,
      ok: false,
      error: {
        message: err instanceof Error ? `${err.message}` : String(err),
        ...(err instanceof Error && err.name && err.name !== "Error" ? { name: err.name } : {}),
      },
    });
  }
});
