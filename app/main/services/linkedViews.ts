import { modelVector, displayVector, type UpAxis } from "../../../mesh-host/src/parser/render/upAxis";
/**
 * CAD beside the mesh exported from it, orbiting together (View ▸ CAD Beside
 * This Mesh). The link is the export's handoff manifest: it names the source
 * file, its hash and the export's unit scale, so a mesh that only looks related
 * is refused. Both viewers already report `cameraChanged` and accept
 * `setCamera`; this relays one into the other, and no viewer code changes.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { t } from "../../shared/i18n";

export type Vec3 = [number, number, number];
export interface CadCamera { position: Vec3; target: Vec3; up: Vec3; orthographic: boolean }
export interface MeshCamera { position: Vec3; focalPoint: Vec3; viewUp: Vec3; parallelScale: number }

/** The mesh is the CAD geometry multiplied by `scale`. */
export interface Link { source: string; sha256: string; scale: number }

export function parseLink(manifest: string, meshFile: string): Link | undefined {
  try {
    const m = JSON.parse(manifest) as { source?: { path?: unknown; sha256?: unknown }; unit?: { scaleFactor?: unknown } };
    const file = m.source?.path, sha256 = m.source?.sha256, scale = m.unit?.scaleFactor;
    if (typeof file !== "string" || typeof sha256 !== "string" || typeof scale !== "number" || !(scale > 0)) return undefined;
    return { source: path.resolve(path.dirname(meshFile), file), sha256, scale };
  } catch {
    return undefined;
  }
}

const times = (v: Vec3, k: number): Vec3 => [v[0] * k, v[1] * k, v[2] * k];
/** Half the height seen per unit of distance: the CAD view looks through 45°, the mesh view through 30°. */
const CAD_HALF_VIEW = Math.tan(Math.PI / 8), MESH_HALF_VIEW = Math.tan(Math.PI / 12);
/** How much farther the narrower mesh lens stands to frame what the CAD view frames. */
const BACK = CAD_HALF_VIEW / MESH_HALF_VIEW;

/** `eye` moved along its line of sight to `k` times its distance from `target`. */
const dolly = (eye: Vec3, target: Vec3, k: number): Vec3 =>
  [target[0] + (eye[0] - target[0]) * k, target[1] + (eye[1] - target[1]) * k, target[2] + (eye[2] - target[2]) * k];

export function cadToMesh(c: CadCamera, scale: number, axis: UpAxis = "y"): MeshCamera {
  const focalPoint = times(modelVector(c.target, axis), scale), eye = times(modelVector(c.position, axis), scale);
  const distance = Math.hypot(eye[0] - focalPoint[0], eye[1] - focalPoint[1], eye[2] - focalPoint[2]);
  return { position: dolly(eye, focalPoint, BACK), focalPoint, viewUp: modelVector(c.up, axis), parallelScale: distance * CAD_HALF_VIEW };
}

export function meshToCad(m: MeshCamera, scale: number, orthographic: boolean, axis: UpAxis = "y"): CadCamera {
  const target = times(displayVector(m.focalPoint, axis), 1 / scale);
  return { position: dolly(times(displayVector(m.position, axis), 1 / scale), target, 1 / BACK), target, up: displayVector(m.viewUp, axis), orthographic };
}

/** The camera a viewer echoes back after being told to take it: not a new move. */
export function sameView(a: CadCamera | MeshCamera, b: CadCamera | MeshCamera): boolean {
  const close = (u: Vec3, v: Vec3, scale = 1) =>
    Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]) <= 1e-4 * scale;
  const size = Math.hypot(...a.position) || 1;
  if (!close(a.position, b.position, size)) return false;
  if ("up" in a && "up" in b) return close(a.up, b.up) && close(a.target, b.target, size);
  return "viewUp" in a && "viewUp" in b && close(a.viewUp, b.viewUp) && close(a.focalPoint, b.focalPoint, size);
}

/** The parts of an Electron `WebContents` the relay uses. */
export interface Viewer {
  ipc: { on(channel: string, listener: (event: unknown, message: unknown) => void): unknown; removeListener(channel: string, listener: (event: unknown, message: unknown) => void): unknown };
  send(channel: string, message: unknown): void;
}

/** Relays camera moves both ways until the returned function is called. */
export function relayCameras(cad: Viewer, mesh: Viewer, scale: number, still: () => boolean = () => true, broken: () => void = () => {}, axis: UpAxis = "y"): () => void {
  let toCad: CadCamera | undefined, toMesh: MeshCamera | undefined, orthographic = false;
  const moved = (message: unknown): unknown =>
    (message as { type?: unknown }).type === "cameraChanged" ? (message as { camera?: unknown }).camera : undefined;
  const fromCad = (_e: unknown, message: unknown) => {
    const camera = moved(message) as CadCamera | undefined;
    if (!camera) return;
    if (!still()) return broken();
    orthographic = camera.orthographic;
    if (toCad && sameView(camera, toCad)) return;
    toMesh = cadToMesh(camera, scale, axis);
    mesh.send("mesh:toWebview", { type: "setCamera", camera: toMesh });
  };
  const fromMesh = (_e: unknown, message: unknown) => {
    const camera = moved(message) as MeshCamera | undefined;
    if (!camera || (toMesh && sameView(camera, toMesh))) return;
    if (!still()) return broken();
    toCad = meshToCad(camera, scale, orthographic, axis);
    cad.send("cad:toWebview", { type: "setCamera", camera: toCad });
  };
  cad.ipc.on("cad:toHost", fromCad);
  mesh.ipc.on("mesh:toHost", fromMesh);
  return () => {
    cad.ipc.removeListener("cad:toHost", fromCad);
    mesh.ipc.removeListener("mesh:toHost", fromMesh);
  };
}

export interface LinkedWindow {
  activeTabId(mode: "cad" | "mesh"): string | undefined;
  tabs(mode: "cad" | "mesh"): ReadonlyArray<{ id: string; view: { webContents: Viewer } }>;
  linkedPair(): { cad: string; mesh: string } | undefined;
  setLinkedPair(pair: { cad: string; mesh: string } | undefined, onClear?: () => void): void;
}

/** Turns the side-by-side view on for the focused mesh tab, or off. */
export async function toggleLinkedViews(
  window: LinkedWindow,
  cadFile: (tabId: string) => string | undefined,
  meshFile: (tabId: string) => string | undefined,
  warn: (text: string) => void,
  cadAxis: (tabId: string) => UpAxis = () => "y",
): Promise<void> {
  if (window.linkedPair()) return window.setLinkedPair(undefined);
  const meshId = window.activeTabId("mesh");
  const file = meshId ? meshFile(meshId) : undefined;
  if (!meshId || !file) return warn(t("Open an exported mesh in Post-Processing first."));
  const link = parseLink(await readFile(`${file}.handoff.json`, "utf8").catch(() => ""), file);
  if (!link) return warn(t("This mesh has no export manifest, so KKSS cannot tell which model it came from. Export it from the CAD view with its manifest."));
  const cad = window.tabs("cad").find((tab) => {
    const open = cadFile(tab.id);
    return open !== undefined && path.resolve(open) === link.source;
  });
  if (!cad) return warn(t("Open {0} in Pre-Processing first: the mesh was exported from it.", { 0: path.basename(link.source) }));
  const current = createHash("sha256").update(await readFile(link.source)).digest("hex");
  if (current !== link.sha256) return warn(t("{0} changed since this mesh was exported. Export it again.", { 0: path.basename(link.source) }));
  const mesh = window.tabs("mesh").find((tab) => tab.id === meshId);
  if (!mesh) return;
  // A tab that has since opened another file is no longer this pair.
  const source = cadFile(cad.id);
  const stop = relayCameras(cad.view.webContents, mesh.view.webContents, link.scale,
    () => cadFile(cad.id) === source && meshFile(meshId) === file, () => window.setLinkedPair(undefined), cadAxis(cad.id));
  window.setLinkedPair({ cad: cad.id, mesh: meshId }, stop);
}
