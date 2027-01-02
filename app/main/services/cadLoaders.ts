/**
 * The CAD host's two document-load pipelines, split out of cadHost.ts
 * (roadmap item 36): handleBRep (OCCT tessellation → geometry/tree/colour/
 * PMI posts → layer-facts return) and handleMeshio (meshio++ boundary
 * conversion → region Parts auto-create → loadMeshBytes post). Every
 * effect is injected; cadHost keeps the session fields, sidecars and
 * epoch. cadExportText.ts re-exports this module so existing imports keep
 * working.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { dropInterfaceFacets, parseMdpaConstraintLinks } from "../../../cad/src/mdpaConstraints";
import { mergeFrameProfileLibraries } from "../../../cad/src/frameMembers";
import type { CadFormat, FileRoute } from "../../../cad/src/fileRouter";
import type { HostToWebview, Part } from "../../../cad/src/protocol";
import type { EditOp } from "../../../cad/src/editOps";
import { detectStepLengthUnit } from "../../../cad/src/stepUnits";
import { detectIgesLengthUnit } from "../../../cad/src/igesUnits";
import type { MeshioMetadataSummary, MeshioRegionAssignment } from "../../../cad/src/meshioService";
import type { TreeNode } from "../../../cad/src/protocol";
import type { cadCompute } from "../cadComputeClient";
import { rebaseOpOutcomes } from "../cadOpOutcomes";
import {
  applyInterfaceDrop, geometryMessage, loadMeshBytesMessage, meshioPartsOutcome, partsEqualByJson,
  rebaseMidSurfaceFacts, rebaseSketchEntities, stepFaceColoursAction, stepPmiMessage,
} from "./cadExportText";
import {
  buildPartsFromCsgColors, csgColorPartsNote,
  type CsgColorGroup,
} from "../../../cad/src/csgColorParts";
import {
  buildPartsFromXcafFacts, xcafLayerPartsNote,
  type XcafLayerFactsReport,
} from "../../../cad/src/xcafLayerParts";
import { PALETTE } from "../../../cad/src/webview/partsModel";
import { midSurfacePartsFromFact, midSurfacePartsNote, type MidSurfaceOpFact } from "../../../cad/src/midSurface";
import { pipeTeeParts, pipeTeePartsNote, type TeePartSpec } from "../../../cad/src/pipeTeeParts";
import { randomUUID } from "node:crypto";
import { replayTail } from "../../../cad/src/editsSidecar";
import { loadRouteKind } from "./cadConfigState";
import {
  shouldConsiderCsgColorParts, shouldConsiderStepLayerParts,
} from "./cadExportText";

/** What the B-rep load hands back: base-shape colour groups, STEP layer facts and the latest mid-surface fact. */
/** Set once the session's single STEP layer/material read has been attempted. */
let layerReadDone = false;
/** Test hook: forget that the layer read has run. */
export function resetLayerReadForTests(): void { layerReadDone = false; }

export interface HandleBRepFacts {
  csgColors: CsgColorGroup[] | undefined;
  stepLayerFacts: XcafLayerFactsReport | null;
  midSurfaceFact: MidSurfaceOpFact | undefined;
  /** Parts for a pipe tee that is the last replayed tail op. */
  teeParts?: TeePartSpec[];
}

type BRepLoadResult = Awaited<ReturnType<typeof cadCompute.loadBRepCachedInWorker>>;

/** Effects of the B-rep load, injected (cadHost owns session + settings). */
export interface HandleBRepDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  loadBRep: (bytes: Uint8Array, format: string, ops: EditOp[]) => Promise<BRepLoadResult>;
  bakedThrough: () => number;
  bakedPrefixKinds: () => Parameters<typeof rebaseOpOutcomes>[3];
  rememberOpOutcomes: (outcomes: BRepLoadResult["opOutcomes"]) => void;
  resolveAssemblyTree: () => Promise<TreeNode | null | undefined>;
  stepColourGate: () => { readEnabled: boolean; wanted: boolean; bakedThisSession: boolean };
  readStepFaceColours: (bytes: Uint8Array) => Promise<{ colours: Array<{ faceId: string; rgb: number }> } | null>;
  readStepPmiFacts: (bytes: Uint8Array) => Promise<unknown>;
  partsSidecarEmpty: () => Promise<boolean>;
  readStepLayerFacts: (bytes: Uint8Array) => Promise<XcafLayerFactsReport | null>;
  isCurrent: () => boolean;
  post: (msg: HostToWebview) => void;
}

/**
 * The B-rep load pipeline (extracted from cadHost's handleBRep): read the
 * (possibly .scad-converted) source, tessellate with the replayed tail,
 * post warnings → geometry (op outcomes/buckets/sketch entities re-based
 * onto full-history rows) → tree (with the dormant assembly-upgrade path),
 * then the STEP-only display extras (per-face colours awaited so they
 * never overlap the next save's OCCT session; PMI fire-and-forget) and
 * finally the layer/material facts for an unedited STEP with an empty
 * Parts sidecar. Returns the csg colour groups + layer facts for the
 * caller to turn into Parts; undefined when superseded or failed (the
 * error post is epoch-guarded, as before).
 */
export async function runHandleBRep(
  deps: HandleBRepDeps,
  args: {
    format: Extract<CadFormat, "step" | "iges" | "brep" | "csg" | "scad" | "fcstd" | "xao">;
    ops: EditOp[];
    autoFit?: boolean;
  },
): Promise<HandleBRepFacts | undefined> {
  try {
    deps.post({ type: "status", text: `Loading ${args.format.toUpperCase()} kernel…` });
    // A `.scad` converts to `.csg` bytes first (user-installed openscad
    // binary) — everything below only ever sees step/iges/brep/csg. A missing
    // binary throws ScadUnavailableError, whose message the catch below posts
    // verbatim: it IS the install hint.
    const scadWarnings: string[] = [];
    const src = await deps.readOcctSource(scadWarnings);
    const bytes = src.bytes;
    const effectiveFormat = src.format;
    deps.post({ type: "status", text: `Tessellating ${args.format.toUpperCase()}…` });
    const {
      groups, edges, points, tree, opOutcomes, opBuckets, guideIds,
      sketchEntities: rawSketchEntities, queryWarnings, warnings, assemblyPending, csgColors,
      midSurfaceFacts: rawMidSurfaceFacts,
    } = await deps.loadBRep(bytes, effectiveFormat, args.ops);
    if (!deps.isCurrent()) return undefined; // document changed while tessellating
    // A frozen operand query replays on its cached ids — the user has to know
    // the query was not honored rather than staring at unchanged geometry.
    // `.csg` parse/build skips (a dropped hull(), a faceted-cylinder
    // approximation) ride the same channel and must never be silent.
    for (const w of queryWarnings ?? []) deps.post({ type: "status", text: w });
    for (const w of warnings ?? []) deps.post({ type: "status", text: w });
    for (const w of scadWarnings) deps.post({ type: "status", text: w });
    // The kernel replayed only the unbaked tail, so its op indices are
    // tail-relative — re-base them onto full-history rows (provider.handleBRep).
    const rebased = rebaseOpOutcomes(opOutcomes, opBuckets, deps.bakedThrough(), deps.bakedPrefixKinds());
    deps.rememberOpOutcomes(rebased.opOutcomes);
    // cad 3.44.0: the Browser gives each unconsumed sketch/2D op its own row,
    // keyed by the final free face/edge ids that op produced. Like the op
    // outcomes above, the kernel's indices are tail-relative; re-base them
    // onto full-history rows so a sketch keeps its row after a save bakes
    // the prefix. An empty list is omitted rather than posted as `[]` — the
    // webview treats absent and empty alike, and the provider does the same.
    const sketchEntities = rebaseSketchEntities(rawSketchEntities, deps.bakedThrough());
    // cad 4.5.0: mid-surface thickness groups are keyed by the kernel's tail
    // op index too, so they re-base the same way. The auto-create fact uses
    // the tail-relative op and runs only when the mid-surface op is the last
    // replayed tail op (provider.handleBRep).
    const midSurfaceFacts = rebaseMidSurfaceFacts(rawMidSurfaceFacts, deps.bakedThrough());
    const latestMidFact = rawMidSurfaceFacts?.find((f) => f.op === args.ops.length - 1);
    deps.post(geometryMessage({
      autoFit: args.autoFit ?? true,
      opOutcomes: rebased.opOutcomes,
      opBuckets: rebased.opBuckets,
      guideIds,
      groups,
      edges,
      points,
      sketchEntities,
      midSurfaceFacts,
    }));
    // The file's own declared length unit, so the view-controls Units
    // dropdown opens on it. Both detectors are plain text scans — they stay
    // in the main process rather than costing a worker round trip.
    const text =
      effectiveFormat === "step" || effectiveFormat === "iges"
        ? Buffer.from(bytes).toString("latin1")
        : undefined;
    const sourceUnit =
      effectiveFormat === "step"
        ? detectStepLengthUnit(text!)
        : effectiveFormat === "iges"
          ? detectIgesLengthUnit(text!)
          : undefined;
    deps.post({ type: "tree", root: tree, sourceUnit });
    // cad 3.14.0 "Post geometry before the XCAF assembly tree": the kernel
    // deferred the STEP assembly read so the geometry above went out first.
    // Upgrade the flat tree in a second message once it finishes. Non-fatal
    // by design — any failure or supersede leaves the flat tree. Dormant
    // while the synchronous read above stays in place.
    if (assemblyPending) {
      void deps.resolveAssemblyTree()
        .then((nested) => {
          if (nested && deps.isCurrent()) {
            deps.post({ type: "tree", root: nested, sourceUnit, upgrade: true });
          }
        })
        .catch(() => {
          /* flat tree stays */
        });
    }
    // cad 3.47.0 STEP per-face colours, display-only (provider.handleBRep).
    // Only for an UNEDITED STEP document: a topology-changing op renumbers
    // `face-N`, so any replayed op posts an empty list to clear. Non-fatal,
    // epoch-guarded; `cadPreview.showStepColors: false` opts out.
    if (effectiveFormat === "step") {
      const gate = deps.stepColourGate();
      // Never on the reload that follows a File ▸ Save bake (see
      // stepFaceColoursAction in cadExportText.ts for the gate).
      if (stepFaceColoursAction({ ...gate, opsLength: args.ops.length }) === "clear") {
        deps.post({ type: "faceColours", colours: [] });
      } else {
        // Awaited, not fire-and-forget: the read shares the one OCCT
        // singleton with the next save/export/reload, and an overlapping
        // STEP session crashed the app in CI (cad-save second save).
        try {
          const report = await deps.readStepFaceColours(bytes);
          if (deps.isCurrent()) deps.post({ type: "faceColours", colours: report?.colours ?? [] });
        } catch {
          /* default colours stay */
        }
      }
    }
    // cad 4.0.0 (PMI increment): the file's PMI facts as a read-only list,
    // display-only like the colours above. Only for an unedited STEP
    // document (an empty report clears the list once ops replay), after
    // geometry, non-fatal, never persisted.
    if (effectiveFormat === "step") {
      // Same hazard as the colour read: every STEPCAF read shares the one OCCT
      // singleton, and an overlapping or post-bake session crashes the kernel
      // (SIGSEGV on the reload after a second File > Save, CI cad-save). So the
      // read is awaited (never fire-and-forget) and skipped after a bake.
      if (args.ops.length > 0 || deps.stepColourGate().bakedThisSession) {
        deps.post(stepPmiMessage(null));
      } else {
        try {
          const report = await deps.readStepPmiFacts(bytes);
          if (deps.isCurrent()) deps.post(stepPmiMessage(report as Parameters<typeof stepPmiMessage>[0]));
        } catch { /* no PMI list this load */ }
      }
    }
    // cad 4.0.0 (layers/materials increment): STEP layers/materials
    // correlated onto the base shape's solid/face ids, handed to the caller
    // which creates Parts from them. Only for an unedited STEP document
    // whose parts sidecar is still empty (the caller re-checks both before
    // persisting) — a reopen with Parts in place skips this second parse.
    // Awaited (unlike the fire-and-forget PMI above) because the caller
    // creates Parts from the returned facts; non-fatal on any failure.
    let stepLayerFacts: XcafLayerFactsReport | null = null;
    // One layer read per app session: a second STEPCAF layer parse in the same OCCT
    // instance killed the process in CI (cad-submodule-features, the second STEP opened),
    // the same crash class as the colour read. Later documents simply get no auto-Parts
    // from layers/materials; PMI and everything else are unaffected.
    if (effectiveFormat === "step" && args.ops.length === 0 && !deps.stepColourGate().bakedThisSession && !layerReadDone) {
      try {
        if (await deps.partsSidecarEmpty()) {
          layerReadDone = true;
          stepLayerFacts = await deps.readStepLayerFacts(bytes).catch(() => null);
        }
      } catch { /* no Parts from layers/materials this load */ }
      if (!deps.isCurrent()) return undefined; // superseded while reading
    }
    // `.csg`/`.scad` colour groups for the BASE shape (undefined for every
    // other source): the caller decides whether they become Parts.
    const lastOp = args.ops.at(-1);
    const teeParts = lastOp?.op === "addPipeTee" ? pipeTeeParts(lastOp, groups.flatMap((g) => g.faces)) : undefined;
    return { csgColors, stepLayerFacts, midSurfaceFact: latestMidFact, teeParts };
  } catch (err) {
    if (!deps.isCurrent()) return undefined; // superseded — the catch posts nothing
    deps.post({ type: "error", message: `${args.format.toUpperCase()} error: ${(err as Error).message}` });
    return undefined;
  }
}

/** Effects of the meshio++ boundary load, injected. */
export interface HandleMeshioDeps {
  readSourceFile: () => Promise<Uint8Array>;
  convertBoundary: (bytes: Uint8Array, format: CadFormat) => Promise<{ stlBytes: Uint8Array; regions?: MeshioRegionAssignment }>;
  readMetadata: (bytes: Uint8Array, format: CadFormat) => Promise<MeshioMetadataSummary>;
  readProvenance: (bytes: Uint8Array, format: CadFormat) => Promise<{ lines: string[] } | null | undefined>;
  readExistingParts: () => Promise<Part[]>;
  buildParts: (stlBytes: Uint8Array, regions: MeshioRegionAssignment) => Promise<Part[]>;
  writeParts: (parts: Part[]) => Promise<void>;
  isCurrent: () => boolean;
  post: (msg: HostToWebview) => void;
}

/**
 * The meshio++-only load pipeline (extracted from cadHost's handleMeshio):
 * convert the raw file to an STL boundary and post it as `loadMeshBytes`,
 * so the webview treats it like a native `.stl` open. Owns the parts round
 * trip: when the sidecar is still empty, regions auto-create one Part
 * each (persisted best-effort); the region assignment rides every open the
 * correlation succeeded on. A Kratos deck's hanging-node interface facets
 * are taken out of the displayed boundary. Returns the parts in effect
 * ([] when superseded or failed).
 */
export async function runHandleMeshio(
  deps: HandleMeshioDeps,
  args: { format: CadFormat },
): Promise<Part[]> {
  try {
    deps.post({ type: "status", text: `Loading ${args.format.toUpperCase()}…` });
    const bytes = await deps.readSourceFile();
    const [boundary, metadata, provenance, existingParts] = await Promise.all([
      deps.convertBoundary(bytes, args.format),
      deps.readMetadata(bytes, args.format),
      // Provenance block, if the file carries one — never throws, so a
      // file without one simply yields nothing here.
      deps.readProvenance(bytes, args.format),
      deps.readExistingParts(),
    ]);
    if (!deps.isCurrent()) return [];
    // cad 3.31.0: a Kratos deck with multi-point constraints (hanging nodes)
    // opens with the constraint blocks stripped; read them back from the
    // original bytes to draw the links, and take the coarse/fine interface
    // out of the displayed boundary (provider.handleMeshio).
    let stlBytes = boundary.stlBytes;
    let regions = boundary.regions;
    let constraintLinks: ReturnType<typeof parseMdpaConstraintLinks>;
    let interfaceNote: string | undefined;
    if (args.format === "mdpa") {
      constraintLinks = parseMdpaConstraintLinks(new TextDecoder().decode(bytes));
      if (constraintLinks && constraintLinks.interfaceQuads.length > 0) {
        const dropped = dropInterfaceFacets(new TextDecoder().decode(stlBytes), constraintLinks.interfaceQuads);
        const applied = applyInterfaceDrop(regions, dropped);
        interfaceNote = applied.note;
        if (applied.applied) {
          stlBytes = new TextEncoder().encode(dropped.stl);
          regions = applied.regions;
        }
      }
    }
    let parts = existingParts;
    if (regions && existingParts.length === 0) {
      const built = await deps.buildParts(stlBytes, regions);
      if (!deps.isCurrent()) return [];
      const outcome = meshioPartsOutcome(existingParts, built);
      parts = outcome.parts;
      if (outcome.persist) {
        try {
          await deps.writeParts(parts);
        } catch {
          // Best-effort persist — the webview still gets these Parts for this
          // session, and a later edit's own autosave retries.
        }
      }
    }
    deps.post(loadMeshBytesMessage({ sourceFormat: args.format, stlBytes, metadata, regions, constraintLinks, interfaceNote }));
    if (provenance) {
      deps.post({ type: "status", text: `Provenance: ${provenance.lines.join(" | ")}` });
    }
    deps.post({ type: "parts", parts });
    return parts;
  } catch (err) {
    if (!deps.isCurrent()) return [];
    deps.post({ type: "error", message: `${args.format.toUpperCase()} error: ${(err as Error).message}` });
    return [];
  }
}

/** Effects of the load dispatch, injected (cadHost owns session state). */
export interface LoadModelDeps {
  postLoadUrl: (docPath: string, format: CadFormat) => void;
  handleMeshio: (format: CadFormat) => Promise<Part[]>;
  setCurrentParts: (parts: Part[]) => void;
  handleBRep: (ops: EditOp[], autoFit: boolean) => Promise<HandleBRepFacts | undefined>;
  planeResolvedTailOps: () => EditOp[];
  autoCreateCsg: (groups: readonly CsgColorGroup[] | undefined) => Promise<void>;
  autoCreateStepLayer: (facts: XcafLayerFactsReport | null | undefined) => Promise<void>;
  autoCreateMidSurface: (fact: MidSurfaceOpFact | undefined, tee?: TeePartSpec[]) => Promise<void>;
}

/**
 * The load dispatch (extracted from cadHost's loadModel): three.js formats
 * post a loadUrl for the webview's own loader; meshio formats run the
 * boundary pipeline (which owns the parts round trip — keep currentParts
 * in sync so an immediate Save doesn't flush a stale [] over it); B-rep
 * formats tessellate with the plane-resolved tail, then chain the
 * colour/layer Parts auto-creation onto the outcome. Fire-and-forget, as
 * the original was.
 */
export function runLoadModel(
  deps: LoadModelDeps,
  args: { route: FileRoute; docPath: string; autoFit?: boolean },
): void {
  const kind = loadRouteKind(args.route);
  if (kind === "three") {
    deps.postLoadUrl(args.docPath, args.route.format);
  } else if (kind === "meshio") {
    void deps.handleMeshio(args.route.format).then((parts) => {
      deps.setCurrentParts(parts);
    });
  } else {
    void deps.handleBRep(deps.planeResolvedTailOps(), args.autoFit ?? true).then(async (outcome) => {
      await deps.autoCreateCsg(outcome?.csgColors);
      await deps.autoCreateStepLayer(outcome?.stepLayerFacts);
      await deps.autoCreateMidSurface(outcome?.midSurfaceFact, outcome?.teeParts);
    });
  }
}

/** Effects shared by the two Parts auto-creations, injected. */
export interface AutoCreatePartsDeps {
  tailLength: () => number;
  currentPartsCount: () => number;
  readPartsOnDisk: () => Promise<Part[]>;
  applyParts: (parts: Part[]) => Promise<void>;
  postStatus: (text: string) => void;
}

/**
 * `color()` → Parts (extracted from cadHost's autoCreateCsgColorParts):
 * only with an edit-free replay tail (colours describe a base the user has
 * since reshaped otherwise) and no Parts yet — an authored grouping always
 * wins. Failures post a status line; they never fail the load.
 */
export async function runAutoCreateCsgColorParts(
  deps: AutoCreatePartsDeps,
  args: { groups: readonly CsgColorGroup[] | undefined },
): Promise<void> {
  if (!args.groups || args.groups.length === 0) return;
  try {
    if (!shouldConsiderCsgColorParts(args.groups, deps.tailLength(), deps.currentPartsCount())) return;
    if ((await deps.readPartsOnDisk()).length > 0) return;
    const parts = buildPartsFromCsgColors(args.groups);
    if (parts.length === 0) return;
    await deps.applyParts(parts);
    deps.postStatus(csgColorPartsNote(parts.length, args.groups));
  } catch (err) {
    deps.postStatus(`Could not create Parts from color(): ${(err as Error).message}`);
  }
}

/**
 * STEP layers/materials → Parts (extracted from cadHost's
 * autoCreateStepLayerParts), the `color()` twin: same guards, because the
 * facts name base solids/faces a replayed op could renumber. Builder
 * warnings (density disagreements) ride the status line.
 */
export async function runAutoCreateStepLayerParts(
  deps: AutoCreatePartsDeps,
  args: { report: XcafLayerFactsReport | null | undefined },
): Promise<void> {
  const { report } = args;
  if (!report || (report.solids.length === 0 && report.faces.length === 0)) return;
  try {
    if (!shouldConsiderStepLayerParts(report, deps.tailLength(), deps.currentPartsCount())) return;
    if ((await deps.readPartsOnDisk()).length > 0) return;
    const { parts, warnings } = buildPartsFromXcafFacts(report, PALETTE);
    if (parts.length === 0) return;
    await deps.applyParts(parts);
    for (const w of warnings) deps.postStatus(w);
    deps.postStatus(xcafLayerPartsNote(parts.length, report.unmatchedShapes));
  } catch (err) {
    deps.postStatus(`Could not create Parts from STEP layers/materials: ${(err as Error).message}`);
  }
}

/**
 * Parts an operation names itself: a pipe tee's faces (provider.autoCreatePipeTeeParts), or
 * mid-surface extraction → Parts (cad 4.5.0, provider.autoCreateMidSurfaceParts):
 * one Part per distinct wall thickness, carrying `thicknessMm`, only into a
 * still-empty Parts sidecar. The caller passes only the fact whose op was the
 * LAST replayed tail op — its recorded face ids are valid at that step, while
 * a later op may renumber them. Failures post a status line, never fail the load.
 */
export async function runAutoCreateMidSurfaceParts(
  deps: AutoCreatePartsDeps,
  args: { fact: MidSurfaceOpFact | undefined; tee?: readonly TeePartSpec[] },
): Promise<void> {
  const tee = args.tee ?? [];
  if (!args.fact && tee.length === 0) return;
  try {
    if (deps.currentPartsCount() > 0) return;
    if ((await deps.readPartsOnDisk()).length > 0) return;
    const specs: Array<{ name: string; surfaces: string[]; thicknessMm?: number }> = args.fact ? midSurfacePartsFromFact(args.fact) : [...tee];
    if (specs.length === 0) return;
    const parts: Part[] = specs.map((s, i) => ({
      id: randomUUID(),
      name: s.name,
      color: PALETTE[i % PALETTE.length],
      volumes: [],
      surfaces: s.surfaces,
      lines: [],
      points: [],
      ...(s.thicknessMm !== undefined ? { thicknessMm: s.thicknessMm } : {}),
    }));
    await deps.applyParts(parts);
    deps.postStatus(args.fact ? midSurfacePartsNote(parts.length) : pipeTeePartsNote(parts.length));
  } catch (err) {
    deps.postStatus(`Could not create ${args.fact ? "mid-surface" : "pipe tee"} Parts: ${(err as Error).message}`);
  }
}

/**
 * Posts the merged frame-profile table for the current document (cad 4.5.0):
 * bundled starters unioned with configured JSON libraries (relative paths
 * resolve beside the model, later files win same-name collisions). Unreadable
 * or empty files warn and are skipped; read when a viewer opens.
 */
export async function sendFrameProfilesTo(
  configured: unknown,
  docPath: string,
  post: (msg: HostToWebview) => void,
): Promise<void> {
  const paths = Array.isArray(configured)
    ? configured.filter((p): p is string => typeof p === "string" && p.trim() !== "")
    : [];
  if (paths.length === 0) {
    post({ type: "frameProfiles", profiles: mergeFrameProfileLibraries([]).profiles });
    return;
  }
  const baseDir = path.dirname(docPath);
  const sources = await Promise.all(
    paths.map(async (raw) => {
      const resolved = path.isAbsolute(raw) ? raw : path.resolve(baseDir, raw);
      try {
        return { path: resolved, text: await fs.readFile(resolved, "utf8") };
      } catch {
        return { path: resolved, text: null };
      }
    })
  );
  const { profiles, warnings } = mergeFrameProfileLibraries(sources);
  post({ type: "frameProfiles", profiles, ...(warnings.length > 0 ? { warnings } : {}) });
  for (const w of warnings) post({ type: "status", text: w });
}

/** Whether a rebind stats block reports any movement (rebound or dropped ids). */
export function rebindStatsChanged(stats: { rebound: number; dropped: number }): boolean {
  return stats.rebound > 0 || stats.dropped > 0;
}

type RebindResult = Awaited<ReturnType<typeof cadCompute.rebindPartsAcrossOps>>;

/** Effects of the op-change rebind, injected (cadHost owns the sidecars). */
export interface RebindPartsDeps {
  readOcctSource: (warnings: string[]) => Promise<{ bytes: Uint8Array; format: string }>;
  rebind: (
    bytes: Uint8Array, format: string, previousTail: EditOp[], newTail: EditOp[],
    parts: Part[], annotations: RebindResult["annotations"], layers: RebindResult["layers"],
  ) => Promise<RebindResult>;
  resolveSelectors: (
    bytes: Uint8Array, format: string, ops: EditOp[], parts: Part[],
  ) => Promise<{ parts: Part[]; warnings: string[] }>;
  currentState: () => {
    parts: Part[];
    annotations: RebindResult["annotations"];
    layers: RebindResult["layers"];
    layersNextId: number;
    /** Design rules measure entities too: an edit has to move their ids even with no Part. */
    hasRules?: boolean;
  };
  applyRebind: (change: {
    parts?: Part[];
    annotations?: RebindResult["annotations"];
    layers?: RebindResult["layers"];
  }) => void;
  applySelectedParts: (parts: Part[]) => void;
  writeParts: (parts: Part[]) => Promise<void>;
  writeAnnotations: (annotations: RebindResult["annotations"]) => Promise<void>;
  writeLayers: (layers: RebindResult["layers"], nextId: number) => Promise<void>;
  isCurrent: () => boolean;
  post: (msg: HostToWebview) => void;
}

/**
 * Best-effort entity-id rebinding after ANY op-stack change (extracted
 * from cadHost's rebindPartsOnChange): both lists replay against the
 * current (possibly baked) bytes, so both are tailed identically before
 * the diff. Rebind first (the geometric pass), then stored selectors
 * re-resolve against the new state. Persists are immediate — not
 * debounced — and each changed family (parts/annotations/layers, which
 * are independent) is written and posted separately.
 */
export async function runRebindPartsOnChange(
  deps: RebindPartsDeps,
  args: { previousOps: EditOp[]; newOps: EditOp[]; bakedThrough: number },
): Promise<void> {
  const state = deps.currentState();
  if (state.parts.length === 0 && state.annotations.length === 0 && state.layers.length === 0 && !state.hasRules) return;
  if (JSON.stringify(args.previousOps) === JSON.stringify(args.newOps)) return;
  const previousTail = replayTail(args.previousOps, args.bakedThrough);
  const newTail = replayTail(args.newOps, args.bakedThrough);
  if (JSON.stringify(previousTail) === JSON.stringify(newTail)) return;
  try {
    const scadWarnings: string[] = [];
    const src = await deps.readOcctSource(scadWarnings);
    for (const w of scadWarnings) deps.post({ type: "status", text: w });
    const bytes = src.bytes;
    const format = src.format;
    const result = await deps.rebind(bytes, format, previousTail, newTail, state.parts, state.annotations, state.layers);
    if (!deps.isCurrent()) return; // document changed while replaying
    // The provider detects "nothing to do" by reference identity on the
    // returned array; structured clone across the worker RPC always yields
    // a fresh one, so gate on the stats instead.
    const partsChanged = rebindStatsChanged(result.stats);
    const annotationsChanged = rebindStatsChanged(result.annotationStats);
    const layersChanged = rebindStatsChanged(result.layerStats);
    deps.applyRebind({
      ...(partsChanged ? { parts: result.parts } : {}),
      ...(annotationsChanged ? { annotations: result.annotations } : {}),
      ...(layersChanged ? { layers: result.layers } : {}),
    });
    const selected = await deps.resolveSelectors(bytes, format, newTail, deps.currentState().parts);
    if (!deps.isCurrent()) return;
    // Reference identity can't survive the worker RPC — compare by value.
    const selectorsChangedIds = !partsEqualByJson(selected.parts, deps.currentState().parts);
    if (selectorsChangedIds) deps.applySelectedParts(selected.parts);
    for (const warning of selected.warnings) deps.post({ type: "status", text: warning });
    const now = deps.currentState();
    if (partsChanged || selectorsChangedIds) {
      await deps.writeParts(now.parts);
      deps.post({ type: "parts", parts: now.parts });
    }
    if (annotationsChanged) {
      await deps.writeAnnotations(now.annotations);
      deps.post({ type: "annotations", annotations: now.annotations });
    }
    if (layersChanged) {
      await deps.writeLayers(now.layers, now.layersNextId);
      deps.post({ type: "layers", layers: now.layers, nextId: now.layersNextId });
    }
  } catch (err) {
    if (!deps.isCurrent()) return;
    deps.post({ type: "error", message: `Could not rebind entity ids: ${(err as Error).message}` });
  }
}

