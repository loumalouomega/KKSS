/**
 * Focused-view captures and commands (roadmap item 36 seam from index.ts):
 * `app__view_snapshot` (bounded 1024px PNG of the focused mode view only —
 * never chat, terminal or Settings) and `app__view_commands` /
 * `app__view_command` against the focused viewer's embedder catalogue,
 * with CAD's host-direct zoomToSelection pseudo-command. Pure
 * orchestration with every effect injected; index.ts wires the hosts.
 */
import type { ViewCommandEntry } from "./viewCommands";

export type FocusedViewMode = "cad" | "mesh";

/** The native-image surface capture reads (Electron's NativeImage, structurally). */
export interface CapturableImage {
  getSize: () => { width: number };
  resize: (size: { width: number }) => CapturableImage;
  toPNG: () => Buffer;
}

/** The web-contents surface capture reads. */
export interface CapturableContents {
  isDestroyed: () => boolean;
  capturePage: () => Promise<CapturableImage>;
}

/** Effects of the focused-view snapshot, injected. */
export interface CaptureFocusedViewDeps {
  snapshotEnabled: () => boolean;
  focusedMode: () => FocusedViewMode | undefined;
  hostContents: (mode: FocusedViewMode) => CapturableContents | undefined;
  hostFile: (mode: FocusedViewMode) => string | undefined;
}

/**
 * Capture the focused mode view (extracted from index.ts): only a mode
 * view is ever captured, downscaled to 1024px wide so the image stays a
 * bounded tool result. The setting gate and the no-view error are named,
 * never silent.
 */
export async function runCaptureFocusedView(
  deps: CaptureFocusedViewDeps,
): Promise<{ data: string; mimeType: string; mode: FocusedViewMode; file?: string }> {
  if (!deps.snapshotEnabled()) {
    throw new Error("View snapshots are turned off in Settings ▸ LLM Assistant (View Snapshot).");
  }
  const mode = deps.focusedMode();
  const contents = mode ? deps.hostContents(mode) : undefined;
  if (!mode || !contents || contents.isDestroyed()) {
    throw new Error("No focused CAD or mesh view is available to capture.");
  }
  const image = await contents.capturePage();
  const width = image.getSize().width;
  const sized = width > 1024 ? image.resize({ width: 1024 }) : image;
  return { data: sized.toPNG().toString("base64"), mimeType: "image/png", mode, file: deps.hostFile(mode) };
}

/** The CAD host surface the catalogue/invoke paths read. */
export interface FocusedCadHost {
  requestCommandCatalogue: () => Promise<ViewCommandEntry[]>;
  selectionSummary: () => unknown;
  zoomToSelection: () => void;
  runViewCommand: (id: string, args?: Record<string, unknown>) => Promise<{ ok?: boolean; reason?: string; sent?: boolean }>;
}

/** The mesh host surface the catalogue/invoke paths read. */
export interface FocusedMeshHost {
  viewCommandCatalogue: () => ViewCommandEntry[];
  invokeViewCommand: (
    id: string, args?: Record<string, unknown>,
  ) => { ok?: boolean; reason?: string; sent?: boolean } | Promise<{ ok?: boolean; reason?: string; sent?: boolean }>;
}

/** Effects of the focused-view catalogue/invoke, injected. */
export interface FocusedViewCommandsDeps {
  focusedMode: () => FocusedViewMode | undefined;
  cadHost: () => FocusedCadHost | undefined;
  meshHost: () => FocusedMeshHost | undefined;
}

/**
 * The focused viewer's raw embedder catalogue (extracted from index.ts):
 * mesh builds it from the submodule's pure spec, cad answers a round-trip.
 * CAD gains the host-direct zoomToSelection pseudo-command whenever a
 * selection exists to frame.
 */
export async function runFocusedViewCatalogue(
  deps: FocusedViewCommandsDeps,
): Promise<{ mode: FocusedViewMode; entries: ViewCommandEntry[] }> {
  const mode = deps.focusedMode();
  if (mode === "cad") {
    const host = deps.cadHost();
    if (!host) throw new Error("No CAD document is open in the focused tab.");
    const entries = await host.requestCommandCatalogue();
    if (host.selectionSummary()) {
      entries.push({ id: "zoomToSelection", title: "Frame the current selection", category: "View", available: true });
    }
    return { mode, entries };
  }
  if (mode === "mesh") {
    const host = deps.meshHost();
    if (!host) throw new Error("No mesh document is open in the focused tab.");
    return { mode, entries: host.viewCommandCatalogue() };
  }
  throw new Error("No focused CAD or mesh view is available.");
}

/**
 * Invoke one (already presentation-filtered) view command on the focused
 * view (extracted from index.ts). Mesh re-checks its own filter before
 * sending; cad answers.
 */
export async function runInvokeFocusedViewCommand(
  deps: FocusedViewCommandsDeps,
  id: string,
  args?: Record<string, unknown>,
): Promise<{ ok?: boolean; reason?: string; sent?: boolean }> {
  const mode = deps.focusedMode();
  if (mode === "cad") {
    const host = deps.cadHost();
    if (!host) throw new Error("No CAD document is open in the focused tab.");
    if (id === "zoomToSelection") {
      host.zoomToSelection();
      return { sent: true };
    }
    return host.runViewCommand(id);
  }
  if (mode === "mesh") {
    const host = deps.meshHost();
    if (!host) throw new Error("No mesh document is open in the focused tab.");
    return await host.invokeViewCommand(id, args);
  }
  throw new Error("No focused CAD or mesh view is available.");
}
