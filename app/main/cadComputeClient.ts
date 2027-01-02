/**
 * RPC client for cadCompute.worker.ts. One persistent worker hosts the OCCT +
 * Gmsh WASM singletons (mirroring the lazy-init discipline of the extension
 * host); calls are serialized by id. All args/results are structured-clone
 * friendly (bytes, typed arrays, plain objects).
 *
 * The `import type` below is erased at build time — occtService/gmshService
 * are bundled ONLY into the worker, never into main.
 */
import { Worker } from "node:worker_threads";
import * as path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { progress } from "./services/outputBus";
import type * as occt from "../../cad/src/occtService";
import type * as repair from "../../cad/src/meshRepairService";
import type * as gmsh from "../../cad/src/gmshService";
import type * as massProps from "../../cad/src/massProperties";
import type * as entityFacts from "../../cad/src/entityFacts";
import type * as meshio from "../../cad/src/meshioService";
import type * as mmgCoarsen from "../../cad/src/mmgCoarsen";
import type * as meshioParts from "../../cad/src/meshioRegionParts";
import type * as meshEditBake from "../../cad/src/meshEditBake";
import type * as hitTestService from "../../cad/src/hitTestService";
import type * as meshHeal from "../../cad/src/meshHeal";
import type * as primitiveReport from "../../cad/src/primitiveReport";
import type * as meshRegionFit from "../../cad/src/meshRegionFit";
import type * as primitiveWrite from "../../cad/src/primitiveWrite";
import type * as svgSilhouetteHost from "../../cad/src/svgSilhouetteHost";
import type * as modelDiffHost from "../../cad/src/modelDiffHost";
import type * as partsRevisionHost from "../../cad/src/partsRevisionHost";
import type * as blendSizeHost from "../../cad/src/blendSizeHost";
import type * as stepPartsService from "../../cad/src/stepPartsService";
import type * as brepHealth from "../../cad/src/brepHealth";
import type * as xcafColours from "../../cad/src/xcafColours";
import type * as passageAnalysis from "../../cad/src/passageAnalysisHost";
import type * as meshDeviation from "../../cad/src/meshDeviationHost";
import type * as printabilityHost from "../../cad/src/printabilityHost";
import type * as draftAnalysisHost from "../../cad/src/draftAnalysisHost";
import type * as meshFitCad from "../../cad/src/meshFitCad";
import type * as meshProjectCad from "../../cad/src/meshProjectCad";
import type * as prismLayers from "../../cad/src/prismLayers";
import type * as gltfDecode from "../../cad/src/gltfDecode";
import type * as scadWasm from "../../cad/src/scadWasmService";
import type * as brepRefit from "../../cad/src/brepRefit";
import type * as interfaceDetection from "../../cad/src/interfaceDetection";
import type * as smallFeatureHost from "../../cad/src/smallFeatureHost";
import type * as hexReadinessHost from "../../cad/src/hexReadinessHost";
import type * as disassemblyHost from "../../cad/src/disassemblyHost";
import type * as edgeReferenceHost from "../../cad/src/edgeReferenceHost";
import type * as faceOutlineHost from "../../cad/src/faceOutlineHost";
import type * as ruleMeasure from "../../cad/src/ruleMeasure";
// cad 4.0.0: the B-rep panel kernels (provider ports in cadHost.ts). The two
// STEP fact reads bind their *ForBytes entry points under the
// DocumentPipeline keys, mirroring kernelWorker.ts.
import type * as curvature from "../../cad/src/curvature";
import type * as flowVolume from "../../cad/src/flowVolume";
import type * as sheetMetal from "../../cad/src/sheetMetal";
import type * as sketchSolver from "../../cad/src/sketchSolver";
import type * as xcafLayerRead from "../../cad/src/xcafLayerRead";
import type * as xcafPmiRead from "../../cad/src/xcafPmiRead";
import type * as brepCache from "./cadBRepCache";
import { createKernelTracker } from "./cadKernelStatus";

interface PendingCall {
  id: number;
  method: string;
  args: unknown[];
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  jobKey?: string;
  jobRecord?: OwnedJobRecord;
}

export interface OwnedJobRecord {
  version: 1; jobId: string; ownerId: string; requestId: string;
  state: "queued" | "running" | "cancelling" | "succeeded" | "failed" | "cancelled";
  startedAt?: number; finishedAt?: number; message?: string;
}
interface OwnedJobContext { key: string; record: OwnedJobRecord }

let worker: Worker | undefined;
let nextId = 1;
const queue: PendingCall[] = [];
let activeCall: PendingCall | undefined;
const jobs = new Map<string, OwnedJobRecord>();
const jobStorage = new AsyncLocalStorage<OwnedJobContext>();

// One worker serves every CAD tab, so kernel readiness is app-wide state — the
// analogue of the per-provider `kernelState()` cad 3.0.0 exposes. Inferred from
// calls (see cadKernelStatus.ts); cadHost fans changes out as `kernelStatus`.
const kernels = createKernelTracker();
export const kernelState = kernels.state;
export const onKernelState = kernels.subscribe;

function ensureWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(path.join(__dirname, "cadCompute.worker.js"));
  worker = instance;
  // cad 3.26.0's kernelIpc parity: worker errors carry `{message, name?}` so
  // a ScadWasmFallbackError survives the hop (see cadCompute.worker.ts).
  instance.on("message", (res: { id: number; ok: boolean; value?: unknown; error?: string | { message: string; name?: string } }) => {
    if (worker !== instance || activeCall?.id !== res.id) return;
    const call = activeCall;
    activeCall = undefined;
    if (res.ok) call.resolve(res.value);
    else {
      const err = new Error(typeof res.error === "string" ? res.error : (res.error?.message ?? "cadCompute worker error"));
      if (typeof res.error === "object" && res.error?.name) err.name = res.error.name;
      call.reject(err);
    }
    pump();
  });
  instance.on("error", (err) => {
    const error = err instanceof Error ? err : new Error(String(err));
    failWorker(instance, error);
  });
  instance.on("exit", () => {
    failWorker(instance, new Error("cadCompute worker exited"));
  });
  return instance;
}

function failWorker(instance: Worker, error: Error): void {
  if (worker !== instance) return;
  worker = undefined;
  kernels.reset(); // the WASM kernels died with the worker
  const call = activeCall;
  activeCall = undefined;
  call?.reject(error);
  pump();
}

function pump(): void {
  if (activeCall || !queue.length) return;
  const call = queue.shift()!;
  if (call.jobRecord && ["cancelling", "cancelled"].includes(call.jobRecord.state)) {
    call.reject(new Error(`CAD job ${call.jobRecord.requestId} was cancelled by owner ${call.jobRecord.ownerId}.`));
    pump();
    return;
  }
  activeCall = call;
  if (call.jobRecord) {
    call.jobRecord.state = "running";
    call.jobRecord.startedAt ??= Date.now();
  }
  kernels.start(call.method);
  try {
    ensureWorker().postMessage({ id: call.id, method: call.method, args: call.args });
  } catch (err) {
    activeCall = undefined;
    kernels.failure(call.method);
    call.reject(err instanceof Error ? err : new Error(String(err)));
    pump();
  }
}

function call<T>(method: string, args: unknown[]): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const job = jobStorage.getStore();
    if (job && ["cancelling", "cancelled"].includes(job.record.state)) {
      reject(new Error(`CAD job ${job.record.requestId} was cancelled by owner ${job.record.ownerId}.`));
      return;
    }
    const id = nextId++;
    queue.push({ id, method, args, jobKey: job?.key, jobRecord: job?.record,
      resolve: (value) => {
        kernels.success(method);
        resolve(value as T);
      },
      reject: (err) => {
        kernels.failure(method);
        reject(err);
      },
    });
    pump();
  });
}

export async function runOwnedJob<T>(identity: { ownerId: string; requestId: string; jobId?: string; /** What the Progress tab calls it (default: "CAD job"). */ label?: string }, action: () => Promise<T>): Promise<T> {
  if (!identity.ownerId.trim() || !identity.requestId.trim()) throw new Error("Owned CAD jobs require stable ownerId and requestId values.");
  const key = `${identity.ownerId}\0${identity.requestId}`;
  if (jobs.has(key)) throw new Error(`CAD job ${identity.requestId} was already registered for this owner.`);
  const record: OwnedJobRecord = { version: 1, jobId: identity.jobId ?? randomUUID(), ownerId: identity.ownerId, requestId: identity.requestId, state: "queued" };
  jobs.set(key, record);
  while (jobs.size > 500) {
    const first = jobs.entries().next().value as [string, OwnedJobRecord] | undefined;
    if (!first || ["queued", "running", "cancelling"].includes(first[1].state)) break;
    jobs.delete(first[0]);
  }
  // Owned CAD jobs (meshing, remesh, export, bake…) appear on the Output panel's
  // Progress tab, cancellable through the same owner-scoped cancel.
  const tracked = progress.begin({
    source: "cad",
    label: `${identity.label ?? "CAD job"} · ${path.basename(identity.ownerId)}`,
    cancel: () => { cancelOwnedJob(identity.ownerId, identity.requestId); },
  });
  return jobStorage.run({ key, record }, async () => {
    try {
      const value = await action();
      if (["cancelling", "cancelled"].includes(record.state)) throw new Error(`CAD job ${record.requestId} was cancelled by owner ${record.ownerId}.`);
      record.state = "succeeded"; record.finishedAt = Date.now();
      progress.finish(tracked, "done");
      return value;
    } catch (error) {
      record.state = ["cancelling", "cancelled"].includes(record.state) ? "cancelled" : "failed";
      record.finishedAt = Date.now();
      record.message = error instanceof Error ? error.message : String(error);
      progress.finish(tracked, record.state === "cancelled" ? "cancelled" : "failed", record.message);
      throw error;
    }
  });
}

export function jobStatus(ownerId: string, requestId: string): OwnedJobRecord | undefined {
  const record = jobs.get(`${ownerId}\0${requestId}`);
  return record ? structuredClone(record) : undefined;
}

export function cancelOwnedJob(ownerId: string, requestId: string): OwnedJobRecord | undefined {
  const key = `${ownerId}\0${requestId}`;
  const record = jobs.get(key);
  if (!record) return undefined;
  if (record.state === "queued") {
    record.state = "cancelled"; record.finishedAt = Date.now();
  } else if (record.state === "running") {
    record.state = "cancelling";
    for (const call of queue.splice(0)) {
      if (call.jobKey === key) call.reject(new Error(`CAD job ${requestId} was cancelled by owner ${ownerId}.`));
      else queue.push(call);
    }
    if (activeCall?.jobKey === key) {
      const current = activeCall, instance = worker;
      activeCall = undefined;
      worker = undefined;
      kernels.reset();
      current.reject(new Error(`CAD job ${requestId} was cancelled by owner ${ownerId}.`));
      if (instance) void instance.terminate();
      pump();
    }
  }
  return structuredClone(record);
}

/** Terminates the shared CAD worker thread on app shutdown so it cannot keep the process alive. */
export function disposeCadWorker(): void {
  const instance = worker;
  if (!instance) return;
  worker = undefined;
  kernels.reset();
  const call = activeCall;
  activeCall = undefined;
  call?.reject(new Error("cadCompute worker terminated"));
  while (queue.length) queue.shift()!.reject(new Error("cadCompute worker terminated"));
  void instance.terminate();
}

/**
 * One RPC binding. The type parameter is the submodule function itself, so a
 * changed signature upstream is a typecheck error here rather than a runtime
 * surprise — the property this whole layer exists to keep.
 */
function rpc<F extends (...args: never[]) => unknown>(method: string) {
  return (...args: Parameters<F>) => call<Awaited<ReturnType<F>>>(method, args as unknown[]);
}

/**
 * Mirrors cad 1.3.0+'s `DocumentPipeline` (cad/src/kernelClient.ts). cad runs
 * it over a forked child process; KKSS runs the same handler set in a worker
 * thread (cadCompute.worker.ts), which is why the method names match exactly.
 */
export const cadCompute = {
  bakeMeshEdits: rpc<typeof meshEditBake.bakeMeshEdits>("bakeMeshEdits"),
  // ---- OCCT ------------------------------------------------------------
  loadBRep: rpc<typeof occt.loadBRep>("loadBRep"),
  exportBRep: rpc<typeof occt.exportBRep>("exportBRep"),
  // cad 1.2.6's cached parse+replay. The cache entry itself never crosses the
  // RPC — see app/main/cadBRepCache.ts.
  loadBRepCachedInWorker: rpc<typeof brepCache.loadBRepCachedInWorker>("loadBRepCachedInWorker"),
  releaseBRepCache: rpc<typeof brepCache.releaseBRepCache>("releaseBRepCache"),
  // cad 3.14.0 deferred XCAF assembly read: the second `tree{upgrade:true}`
  // post after geometry (provider.ts's assemblyPending branch).
  resolveAssemblyTreeForDocument: rpc<typeof brepCache.resolveAssemblyTreeForDocument>("resolveAssemblyTreeForDocument"),
  // cad 3.47.0 STEP per-face colours (XCAF second pass, display-only). The
  // worker binds the kernel entry point under the DocumentPipeline key.
  readStepFaceColours: rpc<typeof xcafColours.readStepFaceColoursForBytes>("readStepFaceColours"),
  // cad 4.0.0: STEP layers/materials facts (Parts auto-creation) and PMI
  // facts (display-only list) — same hand-bound *ForBytes shape.
  readStepLayerFacts: rpc<typeof xcafLayerRead.readStepLayerFactsForBytes>("readStepLayerFacts"),
  readStepPmiFacts: rpc<typeof xcafPmiRead.readStepPmiFactsForBytes>("readStepPmiFacts"),
  // cad 4.0.0's B-rep panels. computeSymmetry lives in massProperties
  // (already spread by the worker); the rest are their own modules, spread
  // likewise. kernelActivity.ts keys all of them to OCCT except solveSketch
  // (planegcs, kernel-free), so cadKernelStatus needs no alias.
  computeCurvature: rpc<typeof curvature.computeCurvature>("computeCurvature"),
  computeSymmetry: rpc<typeof massProps.computeSymmetry>("computeSymmetry"),
  unfoldSheetMetal: rpc<typeof sheetMetal.unfoldSheetMetal>("unfoldSheetMetal"),
  extractFlowVolumeModel: rpc<typeof flowVolume.extractFlowVolumeModel>("extractFlowVolumeModel"),
  solveSketch: rpc<typeof sketchSolver.solveSketch>("solveSketch"),
  faceOutline: rpc<typeof faceOutlineHost.faceOutline>("faceOutline"),
  locateEdgeReferences: rpc<typeof edgeReferenceHost.locateEdgeReferences>("locateEdgeReferences"),
  edgesForReference: rpc<typeof edgeReferenceHost.edgesForReference>("edgesForReference"),
  // cad 4.3/4.4 interactive panel ports: B-rep refit, interface detection,
  // small features and the FE mesh panel's size-map reader.
  rebuildBrepFromSurface: rpc<typeof brepRefit.rebuildBrepFromSurface>("rebuildBrepFromSurface"),
  findInterfaces: rpc<typeof interfaceDetection.findInterfaces>("findInterfaces"),
  findSmallFeatures: rpc<typeof smallFeatureHost.findSmallFeatures>("findSmallFeatures"),
  measureRules: rpc<typeof ruleMeasure.measureRules>("measureRules"),
  checkPartRemoval: rpc<typeof disassemblyHost.checkPartRemoval>("checkPartRemoval"),
  planAssemblySteps: rpc<typeof disassemblyHost.planAssemblySteps>("planAssemblySteps"),
  checkHexReadiness: rpc<typeof hexReadinessHost.checkHexReadiness>("checkHexReadiness"),
  measureEntitySizes: rpc<typeof smallFeatureHost.measureEntitySizes>("measureEntitySizes"),
  // cad 3.14.0 compressed glTF: Draco/meshopt expansion in the worker.
  decodeGltfGeometry: rpc<typeof gltfDecode.decodeGltfGeometry>("decodeGltfGeometry"),

  // ---- Gmsh ------------------------------------------------------------
  generateMesh: rpc<typeof gmsh.generateMesh>("generateMesh"),
  exportGeoUnrolled: rpc<typeof gmsh.exportGeoUnrolled>("exportGeoUnrolled"),
  exportMeshFormat: rpc<typeof gmsh.exportMeshFormat>("exportMeshFormat"),
  exportMdpa: rpc<typeof gmsh.exportMdpa>("exportMdpa"),
  // cad 3.31.0: one MDPA per MPI rank + a partition manifest.
  exportMdpaPartitioned: rpc<typeof gmsh.exportMdpaPartitioned>("exportMdpaPartitioned"),
  // cad 1.5.0: fTetWild-backed watertight repair.
  diagnoseMeshSurface: rpc<typeof repair.diagnoseMeshSurface>("diagnoseMeshSurface"),
  repairMeshSurface: rpc<typeof repair.repairMeshSurface>("repairMeshSurface"),
  repairMesh: rpc<typeof gmsh.repairMesh>("repairMesh"),

  // ---- Facts, measurement, interference --------------------------------
  computeMassProperties: rpc<typeof massProps.computeMassProperties>("computeMassProperties"),
  computeBom: rpc<typeof massProps.computeBom>("computeBom"),
  computeHoleTable: rpc<typeof massProps.computeHoleTable>("computeHoleTable"),
  getEntityFacts: rpc<typeof entityFacts.getEntityFacts>("getEntityFacts"),
  measureEntities: rpc<typeof entityFacts.measureEntities>("measureEntities"),
  measureExact: rpc<typeof entityFacts.measureExact>("measureExact"),
  checkInterference: rpc<typeof entityFacts.checkInterference>("checkInterference"),
  checkInterferenceAll: rpc<typeof entityFacts.checkInterferenceAll>("checkInterferenceAll"),
  rebindPartsAcrossOps: rpc<typeof entityFacts.rebindPartsAcrossOps>("rebindPartsAcrossOps"),
  // cad 2.1.0's save-time rebind (two byte buffers: pre-save vs freshly baked).
  // Already spread by the worker with the rest of entityFacts; kernelActivity.ts
  // maps it to OCCT, so cadKernelStatus.test.ts needs no alias.
  rebindPartsAcrossSave: rpc<typeof entityFacts.rebindPartsAcrossSave>("rebindPartsAcrossSave"),
  // cad 1.9.0's selector synthesis — all three live in entityFacts.ts, which the
  // worker already spreads, so only these bindings were missing (they mirror
  // cad/src/kernelClient.ts's own additions).
  resolveBucketSelector: rpc<typeof entityFacts.resolveBucketSelector>("resolveBucketSelector"),
  synthesizeSelector: rpc<typeof entityFacts.synthesizeSelector>("synthesizeSelector"),
  resolvePartSelectors: rpc<typeof entityFacts.resolvePartSelectors>("resolvePartSelectors"),
  // cad 3.45.0's face grow / similar selection.
  selectEntitiesBRep: rpc<typeof entityFacts.selectEntitiesBRep>("selectEntitiesBRep"),
  hitTest: rpc<typeof hitTestService.hitTest>("hitTest"),

  // ---- Mesh health, primitives, region fitting --------------------------
  checkMeshHealth: rpc<typeof meshHeal.checkMeshHealth>("checkMeshHealth"),
  promoteMeshToBrep: rpc<typeof meshHeal.promoteMeshToBrep>("promoteMeshToBrep"),
  recognizePrimitives: rpc<typeof primitiveReport.recognizePrimitives>("recognizePrimitives"),
  fitMeshRegion: rpc<typeof meshRegionFit.fitMeshRegion>("fitMeshRegion"),
  buildPrimitivesFile: rpc<typeof primitiveWrite.buildPrimitivesFile>("buildPrimitivesFile"),

  // ---- Drawings, diffing, rendering, catalog ---------------------------
  exportSvgSilhouette: rpc<typeof svgSilhouetteHost.exportSvgSilhouette>("exportSvgSilhouette"),
  exportDrawingSheet: rpc<typeof svgSilhouetteHost.exportDrawingSheet>("exportDrawingSheet"),
  compareModels: rpc<typeof modelDiffHost.compareModels>("compareModels"),
  comparePartsRevision: rpc<typeof partsRevisionHost.comparePartsRevision>("comparePartsRevision"),
  findBlendSize: rpc<typeof blendSizeHost.findBlendSize>("findBlendSize"),
  searchStandardParts: rpc<typeof stepPartsService.searchStandardParts>("searchStandardParts"),
  downloadStandardPart: rpc<typeof stepPartsService.downloadStandardPart>("downloadStandardPart"),
  // cad 3.10.0's B-rep diagnostics and CAD-to-mesh deviation panel.
  checkBrepHealth: rpc<typeof brepHealth.checkBrepHealth>("checkBrepHealth"),
  analyzePassages: rpc<typeof passageAnalysis.analyzePassages>("analyzePassages"),
  measureMeshDeviation: rpc<typeof meshDeviation.measureMeshDeviation>("measureMeshDeviation"),
  // cad 3.18.0's Printability panel: facts-only printability over the welded
  // triangles any source reduces to (the worker spreads printabilityHost, and
  // kernelActivity.ts keys it to OCCT).
  checkPrintability: rpc<typeof printabilityHost.checkPrintability>("checkPrintability"),
  checkWallLayers: rpc<typeof printabilityHost.checkWallLayers>("checkWallLayers"),
  // cad 3.28.0's Draft panel: the same facts-only kernel path as check_draft,
  // plus the per-corner draft overlay the webview colours the view with.
  // kernelActivity.ts keys it to OCCT, so cadKernelStatus needs no alias.
  checkDraft: rpc<typeof draftAnalysisHost.checkDraft>("checkDraft"),
  // cad 3.19.0's Fit to CAD: meshio++ fitCad over a segmented, primitive-fitted
  // closed skin (meshFitCad.ts) — the interactive half of `cad__fit_mesh_to_cad`.
  // Needs the FULL artifact's OpenCASCADE; the staged out/meshio tree serves it.
  fitMeshToCad: rpc<typeof meshFitCad.fitMeshToCad>("fitMeshToCad"),
  // cad 3.32.0 Surface Tools (meshio++ 17.23): both keep to meshio++ in the
  // worker, so kernelActivity.ts's meshio key already covers them.
  projectMeshToCad: rpc<typeof meshProjectCad.projectMeshToCad>("projectMeshToCad"),
  growPrismLayersModel: rpc<typeof prismLayers.growPrismLayersModel>("growPrismLayersModel"),

  // ---- meshio++ route (VTK/VTU/MED/CGNS/Exodus/XDMF/MDPA, OpenFOAM) -----
  convertToStlBoundary: rpc<typeof meshio.convertToStlBoundary>("convertToStlBoundary"),
  convertToStlBoundaryWithRegions:
    rpc<typeof meshio.convertToStlBoundaryWithRegions>("convertToStlBoundaryWithRegions"),
  convertFoamCaseToStlBoundary:
    rpc<typeof meshio.convertFoamCaseToStlBoundary>("convertFoamCaseToStlBoundary"),
  readMeshioMetadata: rpc<typeof meshio.readMeshioMetadata>("readMeshioMetadata"),
  readMeshioDataInfo: rpc<typeof meshio.readMeshioDataInfo>("readMeshioDataInfo"),
  readMeshioFieldValues: rpc<typeof meshio.readMeshioFieldValues>("readMeshioFieldValues"),
  readSizeFieldSamples: rpc<typeof meshio.readSizeFieldSamples>("readSizeFieldSamples"),
  readMeshioProvenance: rpc<typeof meshio.readMeshioProvenance>("readMeshioProvenance"),
  // cad 3.22.0: mmgs coarsening under a Hausdorff bound replaced meshio++'s
  // quadric decimate (mmgCoarsen.ts — the worker spreads that module too).
  coarsenStlBoundary: rpc<typeof mmgCoarsen.coarsenStlBoundary>("coarsenStlBoundary"),
  runMeshioOps: rpc<typeof meshio.runMeshioOps>("runMeshioOps"),
  exportViaMeshio: rpc<typeof meshio.exportViaMeshio>("exportViaMeshio"),
  // cad 3.11.0 MMG remeshing (meshioService.remeshMesh → mmgService).
  remeshMesh: rpc<typeof meshio.remeshMesh>("remeshMesh"),
  // cad 3.17.0 FE Mesh quality gate (meshioService.checkMeshQuality over the
  // last generated MSH text — the worker already spreads meshioService, and
  // kernelActivity.ts keys it to meshio++, so no alias change).
  checkMeshQuality: rpc<typeof meshio.checkMeshQuality>("checkMeshQuality"),
  buildPartsFromMeshioRegions:
    rpc<typeof meshioParts.buildPartsFromMeshioRegions>("buildPartsFromMeshioRegions"),
  // cad 3.26.0's OpenSCAD WASM port: WASM-first .scad evaluation with binary
  // fallback (the worker spreads scadWasmService; kernelActivity.ts keys it to
  // the openscad kernel, so no alias change).
  convertScadViaWasm: rpc<typeof scadWasm.convertScadViaWasm>("convertScadViaWasm"),
};
