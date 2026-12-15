/**
 * The CAD host's two document-load pipelines, split out of cadHost.ts
 * (roadmap item 36): handleBRep (OCCT tessellation → geometry/tree/colour/
 * PMI posts → layer-facts return) and handleMeshio (meshio++ boundary
 * conversion → region Parts auto-create → loadMeshBytes post). Every
 * effect is injected; cadHost keeps the session fields, sidecars and
 * epoch. cadExportText.ts re-exports this module so existing imports keep
 * working.
 */
import { dropInterfaceFacets, parseMdpaConstraintLinks } from "../../../cad/src/mdpaConstraints";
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
  applyInterfaceDrop, geometryMessage, loadMeshBytesMessage, meshioPartsOutcome,
  rebaseSketchEntities, stepFaceColoursAction, stepPmiMessage,
} from "./cadExportText";
import type { CsgColorGroup } from "../../../cad/src/csgColorParts";
import type { XcafLayerFactsReport } from "../../../cad/src/xcafLayerParts";

/** What the B-rep load hands back: base-shape colour groups + STEP layer facts. */
export interface HandleBRepFacts {
  csgColors: CsgColorGroup[] | undefined;
  stepLayerFacts: XcafLayerFactsReport | null;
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
    format: Extract<CadFormat, "step" | "iges" | "brep" | "csg" | "scad">;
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
    deps.post(geometryMessage({
      autoFit: args.autoFit ?? true,
      opOutcomes: rebased.opOutcomes,
      opBuckets: rebased.opBuckets,
      guideIds,
      groups,
      edges,
      points,
      sketchEntities,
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
      if (args.ops.length > 0) {
        deps.post(stepPmiMessage(null));
      } else {
        void deps.readStepPmiFacts(bytes)
          .then((report) => {
            if (!deps.isCurrent()) return;
            deps.post(stepPmiMessage(report as Parameters<typeof stepPmiMessage>[0]));
          })
          .catch(() => { /* no PMI list this load */ });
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
    if (effectiveFormat === "step" && args.ops.length === 0) {
      try {
        if (await deps.partsSidecarEmpty()) {
          stepLayerFacts = await deps.readStepLayerFacts(bytes).catch(() => null);
        }
      } catch { /* no Parts from layers/materials this load */ }
      if (!deps.isCurrent()) return undefined; // superseded while reading
    }
    // `.csg`/`.scad` colour groups for the BASE shape (undefined for every
    // other source): the caller decides whether they become Parts.
    return { csgColors, stepLayerFacts };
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
