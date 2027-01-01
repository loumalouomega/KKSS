import { finishOpen } from "../services/performance";
import { sanitizeSelection, type SelectionSummary } from "../services/selectionSummary";
import { buildCommandCatalogue, resolveEmbedderCommandInvocation } from "../../../mesh-host/src/parser/embedderContract";
import { isNavPreset, NAV_PRESETS } from "../../../mesh-host/src/parser/embedderContract";
import { MESH_VIEW_COMMAND_DENYLIST } from "../services/viewCommands";
import { ViewRequestCorrelator } from "../services/viewRequestCorrelator";
/**
 * Mesh mode host — reuses the submodule's MdpaEditorProvider and
 * VtkEditorProvider classes UNMODIFIED. Their `vscode` import is satisfied by
 * app/main/vscodeShim.ts (esbuild alias); this file supplies the remaining
 * fakes they touch: an ExtensionContext (state mementos → stateStore,
 * globalStorageUri → persistent app data) and a
 * WebviewPanel wrapping our WebContentsView + IPC channel.
 *
 * MMG wiring mirrors mesh-host/src/extension.ts activate(): worker runner +
 * wasmBinary handed to the loader (mmgWorker.js/mmg-core.wasm sit next to
 * out/main.js — the __dirname contract in mmgWorkerClient.ts). mesh 5.5.0
 * adds the oracle + meshio-write runners (same contract) and the linked-
 * preview peer picker (modal quick pick); both mirrored here since KKSS never
 * calls activate().
 *
 * The Flowgraph problemtype's shared FlowgraphController (also mirroring
 * extension.ts activate()) forks flowgraphServer.js — it too sits next to
 * out/main.js, alongside the flowgraph/ asset tree it serves (see
 * flowgraphController.ts's __dirname-relative lookups). It is ref-counted and
 * genuinely shared across every open mesh tab (each tab = one MeshHost, one
 * MdpaEditorProvider), constructed once by index.ts and injected here rather
 * than one-per-instance — and is torn down on will-quit so the child process
 * doesn't outlive the app.
 *
 * mesh 3.8.0's RunManager follows the exact same ownership rule (its own header
 * says so): a solve outlives the tab that started it, so it is constructed once
 * by index.ts, injected into every MeshHost, and disposed on will-quit. It is
 * the one thing here that needs `context.workspaceState`, which is why the fake
 * ExtensionContext below has two mementos rather than one.
 *
 * mesh 3.15.0's RecentMeshStore is the fourth object under that rule. Both
 * providers now take it and call `record()` as they resolve an editor, so every
 * tab must see the SAME list — and since it is backed only by `globalState`
 * (= the app-wide stateStore), per-tab instances would share the underlying
 * list yet each keep their own EventEmitter and fire redundant `setContext`
 * calls. index.ts constructs one, injects it here, and disposes it on
 * will-quit; KKSS surfaces it as File ▸ Open Recent, since the activity-bar
 * view upstream reads it from is not reachable here.
 *
 * Page skeleton note: since mesh 3.15.0 both providers build their HTML through
 * mesh-host/src/previewHtml.ts → `webviewChrome.buildPreviewHtml`, which is now the
 * upstream source of truth tools/webviewMarkup.ts must track (it used to be
 * `mdpaEditorProvider.getHtml`). The output still lands on the fake webview's
 * inert `html` setter below — our page is generated at build time.
 *
 * mesh 3.18.0 made both providers full `vscode.CustomEditorProvider`s (were
 * `CustomReadonlyEditorProvider`): applying an operation now marks the tab
 * dirty, and only `vscode.workspace.save(uri)` can clear it. Two consequences
 * live here rather than upstream:
 *  - `resolveProviderFor` is now async and mints the document itself via
 *    `provider.openCustomDocument(...)` — `resolveCustomEditor` unconditionally
 *    reads `document.takeRestoredOps()` (on the VTK side, on every frame post),
 *    so the old bare `{uri, dispose(){}}` stand-in throws immediately.
 *  - `MeshHost` keeps `currentDocument`/`currentProvider` alongside
 *    `currentPanel` so the vscodeShim's `saveMesh` hook (vscodeShim.ts) — the
 *    parent-side stand-in for "VS Code saves the active editor for this uri" —
 *    has something to call `saveCustomDocument` on. `dirtyFlag`
 *    (`onDidChangeCustomDocument`, fired only on an actual edit) backs the tab
 *    strip's dirty dot and the close/quit prompts in index.ts.
 *
 * mesh 3.21.0 also gave `VtkEditorProvider` its own `PtController` (Problemtype
 * support for non-.mdpa formats), so its constructor now takes the same
 * `(context, flowgraph, runs, recents)` shape as `MdpaEditorProvider` — and
 * `dispatchCase` below fans out to both providers accordingly.
 */
import { app, ipcMain, WebContentsView } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import type * as vscodeTypes from "vscode";
import { MdpaEditorProvider } from "../../../mesh-host/src/mdpaEditorProvider";
import { VtkEditorProvider } from "../../../mesh-host/src/vtkEditorProvider";
import { FlowgraphController } from "../../../mesh-host/src/flowgraphController";
import type { RunManager } from "../../../mesh-host/src/runManager";
import type { RecentMeshStore } from "../../../mesh-host/src/recentMeshes";
import type { MenuMessage } from "../../../mesh-host/src/meshExport";
import type { MeshPreviewDocument } from "../../../mesh-host/src/meshDocument";
import { configureMmg } from "../../../mesh-host/src/parser/remesh";
import { configureMmgRunner, configureOracleRunner } from "../../../mesh-host/src/parser/operations";
import { runMmgInWorker } from "../../../mesh-host/src/mmgWorkerClient";
import { runOracleInWorker } from "../../../mesh-host/src/oracleOpWorkerClient";
import { configureMeshioWriteRunner } from "../../../mesh-host/src/parser/writers/meshWriter";
import { runMeshioWriteInWorker } from "../../../mesh-host/src/meshioWriteWorkerClient";
import { configureMeshioReadRunner } from "../../../mesh-host/src/parser/meshio";
import { runMeshioReadInWorker } from "../../../mesh-host/src/meshioReadWorkerClient";
import { configureDerivedRunner } from "../../../mesh-host/src/parser/derivedRunner";
import { runDerivedInWorker } from "../../../mesh-host/src/derivedWorkerClient";
import { energyPlot } from "../../../mesh-host/src/problemtype/energyBalance";
import { readAnalysisResults } from "../../../mesh-host/src/problemtype/analysisResults";
import { openPlotBuilder } from "../../../mesh-host/src/plotController";
import { packSeries } from "../../../mesh-host/src/sequenceExport";
import { Uri, window } from "../vscodeShim";
import type { ReviewField } from "../services/workflows/sampleOpen";
import type { RecoveryService } from "../services/recovery";
import { stateStore } from "../services/stateStore";
import { showQuickPick } from "../services/quickPick";
import { t } from "../../shared/i18n";
import { previewLinks } from "../../../mesh-host/src/parser/previewLinkHub";

/**
 * The fake ExtensionContext the submodule's host-side classes take. Exported
 * because index.ts needs one to construct the shared RunManager before any
 * MeshHost exists; both mementos delegate to the same stateStore, so building
 * it more than once is inert.
 */
export function createMeshExtensionContext(outDir: string): vscodeTypes.ExtensionContext {
  // mesh 4.18.0's recording workflow stores durable capture drafts below
  // ExtensionContext.globalStorageUri. Keep it app-wide and outside the
  // install directory so recordings survive app upgrades and packaged builds.
  const globalStoragePath = path.join(app.getPath("userData"), "mesh-extension-storage");
  fs.mkdirSync(globalStoragePath, { recursive: true, mode: 0o700 });
  return {
    extensionUri: Uri.file(outDir),
    extensionPath: outDir,
    globalStorageUri: Uri.file(globalStoragePath),
    globalState: {
      get: <T>(key: string, defaultValue?: T) => stateStore.get(key, defaultValue),
      update: (key: string, value: unknown) => stateStore.update(key, value),
    },
    // RunManager keeps its run-sidecar index here. KKSS opens files rather than
    // folders, so it has no per-workspace scope to separate this from
    // globalState — both resolve to the same stateStore, namespaced so a
    // workspace key can never collide with a global one.
    workspaceState: {
      get: <T>(key: string, defaultValue?: T) => stateStore.get(`workspace.${key}`, defaultValue),
      update: (key: string, value: unknown) => stateStore.update(`workspace.${key}`, value),
    },
    subscriptions: [],
  } as unknown as vscodeTypes.ExtensionContext;
}

const DUMMY_TOKEN = {
  isCancellationRequested: false,
  onCancellationRequested: () => ({ dispose() {} }),
} as unknown as vscodeTypes.CancellationToken;

type MessageHandler = (msg: unknown) => void;

/** Fake vscode.WebviewPanel over our WebContentsView + mesh:* IPC channel. */
class FakeWebviewPanel {
  readonly active = true;
  readonly visible = true;
  /**
   * KKSS has one visible view per mode, so there is no editor column to name.
   * vtkEditorProvider.revealLatestFrame() reads this and calls reveal(); the
   * tab is already on screen whenever it is the focused one, so revealing is
   * the app-level "focus this tab", handled by the host below.
   */
  readonly viewColumn = 1;
  private revealCb: (() => void) | undefined;
  private disposeCbs: Array<() => void> = [];
  /**
   * VS Code's `onDidReceiveMessage` is an event: **multiple** listeners coexist.
   * mesh 5.11.0 legitimately uses that — the `PreviewSession` constructor adds
   * its own `ready` listener beside the provider's main handler — and a
   * last-registration-wins single slot silently swallowed `ready`, which is
   * what keeps the model post (and the whole open handshake) from ever running.
   * Every listener gets every message; one disposed listener never affects the
   * others.
   */
  private handlers: MessageHandler[] = [];
  private buffered: unknown[] = [];

  readonly webview: {
    options: unknown;
    html: string;
    cspSource: string;
    asWebviewUri: (uri: unknown) => unknown;
    postMessage: (message: unknown) => Promise<boolean>;
    onDidReceiveMessage: (cb: MessageHandler) => { dispose(): void };
  };

  constructor(
    private readonly view: WebContentsView,
    private readonly file: string,
    /**
     * Every host → webview message, before it reaches the page. MeshHost uses
     * it for `documentInfo`: since mesh 5.41.0 the provider's own
     * `onDidChangeCustomDocument` fires only on the way *into* dirty (the
     * clean transition is expressed by running VS Code's revert command), so
     * the reporter's `dirty` field is the authoritative signal for the tab dot.
     */
    private readonly onPost?: (message: unknown) => void
  ) {
    const panel = this;
    this.webview = {
      options: {},
      // The provider assigns its getHtml() output here; our page is already
      // loaded (build-time generated with the same markup), so it's inert.
      html: "",
      cspSource: "kkss:",
      asWebviewUri: (uri: unknown) => uri,
      postMessage: (message: unknown) => {
        this.onPost?.(message);
        if (process.env.KKSS_E2E) {
          const t = (message as { type?: string })?.type;
          console.log(`[mesh] host → webview: ${t}`);
        }
        finishOpen(panel.file, (message as { type: string }).type);
        panel.view.webContents.send("mesh:toWebview", message);
        return Promise.resolve(true);
      },
      onDidReceiveMessage: (cb: MessageHandler) => {
        panel.handlers.push(cb);
        // The page is pre-loaded, so messages can arrive before the first
        // listener attaches (the open handshake's ready/viewLayersLoad). VS
        // Code delivers such a message to the listeners attached at receive
        // time; after mesh 5.11.0 the session's ready listener and the
        // provider's main handler must BOTH see those retained messages, so
        // the inbox is replayed per attach rather than consumed by the first.
        for (const msg of panel.buffered) cb(msg);
        return {
          dispose() {
            panel.handlers = panel.handlers.filter((h) => h !== cb);
          },
        };
      },
    };
  }

  /** Route an inbound webview message to every provider subscription. */
  deliver(msg: unknown): void {
    if (this.handlers.length > 0) {
      for (const handler of [...this.handlers]) handler(msg);
    } else {
      this.buffered.push(msg);
    }
  }

  /** Set by MeshHost so a provider-initiated reveal focuses this tab. */
  onReveal(cb: () => void): void {
    this.revealCb = cb;
  }

  reveal(_viewColumn?: unknown, _preserveFocus?: boolean): void {
    this.revealCb?.();
  }

  onDidChangeViewState(_cb: unknown): { dispose(): void } {
    // Single always-active panel per mode; view-state never changes.
    return { dispose() {} };
  }

  onDidDispose(cb: () => void): { dispose(): void } {
    this.disposeCbs.push(cb);
    return { dispose() {} };
  }

  dispose(): void {
    const cbs = this.disposeCbs;
    this.disposeCbs = [];
    for (const cb of cbs) cb();
  }
}

export interface MeshHostHooks {
  onTitle(fileName: string | null): void;
  /** Bring this tab to the front (a provider called WebviewPanel.reveal()). */
  onReveal(): void;
  /** The dirty flag changed — mesh 3.18.0's unsaved-edit tracking. */
  onDirtyChanged(): void;
  /**
   * The viewer posted a fresh history report (mesh 5.43.0's `historyState`
   * embedder event) or the page's editable focus changed. index.ts rebuilds
   * the Edit menu's Undo/Redo from `historyState()` when this tab is focused.
   */
  onHistoryChanged(): void;
  /** The viewer's WebGL context was lost (preload probe; the mesh viewer
   *  has no upstream report): the page is alive but blank. */
  onContextLost(): void;
}

/** Crash-recovery wiring (services/recovery.ts); absent in tests/headless tools. */
export interface MeshRecoveryOptions {
  service: RecoveryService;
  /** What the session is doing right now, for the notice on the next launch. */
  task?: () => string | undefined;
}

/** Idle time after the last edit before the recipe is checkpointed. */
const CHECKPOINT_DELAY_MS = 1500;

export class MeshHost {
  private readonly mdpaProvider: MdpaEditorProvider;
  private readonly vtkProvider: VtkEditorProvider;
  private currentPanel: FakeWebviewPanel | undefined;
  /** The document `resolveCustomEditor` is showing, and the provider that
   *  minted it — kept so `saveDocument()` (the vscodeShim's `saveMesh` hook
   *  calls into it) has something to call `saveCustomDocument` on. */
  private currentDocument: MeshPreviewDocument | undefined;
  private currentProvider: MdpaEditorProvider | VtkEditorProvider | undefined;
  private currentPath: string | undefined;
  private pendingOpen: string | undefined;
  private dirtyFlag = false;
  /**
   * The focused viewer's last `historyState` report (mesh 5.43.0's embedder
   * event: canUndo/canRedo plus the operation labels) and whether an editable
   * element in the page currently holds focus (the page shim's `kkss-focus`
   * posts — the one focus change no webContents event sees, and the one that
   * keeps the Edit menu's static disabled state from swallowing a text
   * field's undo). Both start "nothing" until the first report arrives.
   */
  private historyReport: { canUndo: boolean; canRedo: boolean; undoLabel?: string; redoLabel?: string } = { canUndo: false, canRedo: false };
  private pageFocusEditable = false;
  /** The dock panel the webview last reported focused (`panelFocused`, mesh
   *  item 73's embedder contract) — what Shift+F1's context help opens on. */
  private focusedPanelId: string | undefined;
  /** The focused panel's id, for Help ▸ Help for This Screen. */
  focusedPanel(): string | undefined {
    return this.focusedPanelId;
  }
  /** The viewer's last `selectionChanged` report (mesh item 73's embedder
   *  contract), normalized for the chat context suffix. */
  private selection: SelectionSummary | undefined;
  selectionSummary(): SelectionSummary | undefined {
    return this.selection;
  }
  /** This tab's view contents — what `app__view_snapshot` captures. */
  viewWebContents(): WebContentsView["webContents"] {
    return this.view.webContents;
  }
  /** The navigation preset last sent to this tab's viewer, so `documentInfo`
   *  (which arrives often) does not spam identical `setNavPreset` posts. */
  private navPresetSent: string | undefined;
  /** Apply the shared Navigation Preset setting to this tab's viewer
   *  (roadmap item 19): the same `cadNavigationPreset` store key the CAD
   *  viewer reads carries default/fusion/touchpad, and the mesh backend
   *  accepts exactly those presets over its embedder `setNavPreset`. */
  applyNavPreset(): void {
    const raw = stateStore.get<string>("cadNavigationPreset", "default");
    const preset = isNavPreset(raw) ? raw : NAV_PRESETS[0];
    if (preset === this.navPresetSent || !this.currentPanel) return;
    this.navPresetSent = preset;
    void this.currentPanel.webview.postMessage({ type: "setNavPreset", preset });
  }
  /** The mesh embedder command catalogue (mesh item 73's contract), built
   *  from the submodule's own pure spec — unfiltered; the presentation
   *  filter lives in services/viewCommands.ts. Availability is computed
   *  from what this host knows (a document is open, the history report). */
  viewCommandCatalogue(): Array<{ id: string; title: string; category: string; available: boolean; reason?: string; params?: unknown; summary?: string }> {
    return buildCommandCatalogue({
      hasModel: !!this.currentFile,
      canUndo: this.historyReport.canUndo,
      canRedo: this.historyReport.canRedo,
      hasHistory: this.historyReport.canUndo || this.historyReport.canRedo,
      isBusy: false,
    }, {}).map(e => ({
      id: e.id, title: e.title, category: e.category, available: e.available,
      ...(e.unavailableReason ? { reason: e.unavailableReason } : {}),
      params: e.params,
      ...(e.summary ? { summary: e.summary } : {}),
    }));
  }
  /** Invoke one presentation command in this tab's viewer via the webview's
   *  `embedderInvoke` message — the same path the command line takes. Only
   *  `view`/`ui` actions are sent; operation and post actions are refused
   *  here even if a caller bypassed the catalogue filter. The webview does
   *  not report a result for these, so this returns `sent`, honestly. */
  invokeViewCommand(id: string, args?: Record<string, unknown>): { sent: true; id: string } {
    if (!this.currentPanel) throw new Error("No mesh document is open in the focused tab.");
    if (MESH_VIEW_COMMAND_DENYLIST.has(id)) throw new Error(`"${id}" is not a presentation-only command (it writes a file or a setting) and stays unavailable to the assistant.`);
    const entry = this.viewCommandCatalogue().find(e => e.id === id && e.category === "view");
    if (!entry) throw new Error(`"${id}" is not a presentation (view) command of the mesh viewer. Use app__view_commands to list them.`);
    if (!entry.available) throw new Error(`"${id}" is unavailable: ${entry.reason ?? "not available now"}`);
    const resolved = resolveEmbedderCommandInvocation(id, args, {});
    if (!resolved.ok) throw new Error(resolved.error);
    if (!("action" in resolved)) throw new Error(`"${id}" resolves to a menu command, not a presentation action; refused.`);
    const action = resolved.action;
    if (action.kind !== "view" && action.kind !== "ui") {
      throw new Error(`"${id}" would ${action.kind === "op" ? "run a mesh operation" : "post a host message"} — only presentation commands may be invoked.`);
    }
    void this.currentPanel.webview.postMessage({ type: "embedderInvoke", action });
    return { sent: true, id };
  }
  private readonly fieldRequests = new ViewRequestCorrelator("field");
  /** Ask this tab's viewer to show a field, component and colour range (mesh
   *  `setFieldDisplay`); it answers with what it actually showed. */
  showField(request: { field?: string; component?: string | number; range?: [number, number] | null }): Promise<Record<string, unknown>> {
    if (!this.currentPanel || !this.currentFile) throw new Error("No mesh document is open in the focused tab.");
    const requestId = this.fieldRequests.nextId();
    const reply = this.fieldRequests.await<Record<string, unknown>>(requestId, 5000, "The mesh viewer did not answer; its document may still be loading.");
    void this.currentPanel.webview.postMessage({ type: "setFieldDisplay", requestId, ...request });
    return reply;
  }
  /** Per-tab checkpoint identity; stable for this host's lifetime. */
  private readonly checkpointId = `mesh-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 8)}`;
  private checkpointTimer: NodeJS.Timeout | undefined;
  /** Hot-exit style backup to hand the next provider open (recovery restore). */
  private pendingBackup: string | undefined;
  private onRestoredApplied: (() => void) | undefined;

  constructor(
    private readonly view: WebContentsView,
    outDir: string,
    private readonly hooks: MeshHostHooks,
    /** Shared, ref-counted across every open mesh tab — see the file header. */
    flowgraph: FlowgraphController,
    /** Shared across every open mesh tab — a run outlives its tab. */
    runs: RunManager,
    /** Shared across every open mesh tab — one globalState-backed list. */
    recents: RecentMeshStore,
    private readonly recovery?: MeshRecoveryOptions
  ) {
    // MMG wiring, mirroring mesh-host/src/extension.ts activate().
    // mesh 5.5.0 also runs the meshio++ oracle ops and the meshio++ writes in
    // their own cancellable workers (oracleOpWorker.js / meshioWriteWorker.js
    // beside out/main.js, same __dirname contract); without these two lines
    // those paths run in-process with no Cancel. mesh 5.10.0 added the matching
    // READ worker, so every extended-format read — opening a `.msh`/`.xdmf`/
    // `.foam`, any timeline frame, any metadata probe — is what left the UI
    // thread, along with the parse-stage cancellation mesh 5.10.0 added on top
    // (AbortSignal, not the vscode shim, so nothing new is needed there).
    // Derived meshes (slice, isosurface, grid, decimate) and partition export
    // (curve or KaHIP) are synchronous wasm too; mesh 5.18.0's
    // derivedWorker.js makes their notification Cancel terminate the thread.
    // Without this line those paths run in-process, frozen and uncancellable.
    configureDerivedRunner(runDerivedInWorker);
    configureMmgRunner(runMmgInWorker);
    configureOracleRunner(runOracleInWorker);
    configureMeshioWriteRunner(runMeshioWriteInWorker);
    configureMeshioReadRunner(runMeshioReadInWorker);
    // Linked previews (mesh 5.5.0): the hub relays view state between open
    // previews; the only vscode piece is the peer choice. Mirror
    // extension.ts's pickPeer wiring with the modal picker (idempotent — the
    // hub is a module singleton shared by every tab's providers).
    if (!previewLinks.pickPeer) {
      previewLinks.pickPeer = async (_requester, candidates) => {
        const pick = await showQuickPick(
          candidates.map((member, index) => ({
            label: member.fileName ?? "preview",
            description: member.fsPath,
            index,
          })),
          { placeHolder: t("Link this preview with…") }
        );
        return pick === undefined ? undefined : candidates[pick.index];
      };
    }
    try {
      configureMmg({ wasmBinary: fs.readFileSync(path.join(outDir, "mmg-core.wasm")) });
    } catch {
      /* dev layout without the copied wasm */
    }

    const context = createMeshExtensionContext(outDir);

    this.mdpaProvider = new MdpaEditorProvider(context, flowgraph, runs, recents);
    this.vtkProvider = new VtkEditorProvider(context, flowgraph, runs, recents);

    // Each provider instance belongs to exactly this one tab (constructed
    // above, not shared), so this fires only for edits made in THIS tab.
    // markDirty() upstream only fires on an actual applied/undone operation —
    // never at initial load — so a freshly opened file is never spuriously
    // dirty.
    // Every applied operation changes the recipe, so each one re-arms the
    // checkpoint (the first also flips the dirty flag).
    this.mdpaProvider.onDidChangeCustomDocument(() => { this.setDirty(true); this.scheduleCheckpoint(); });
    this.vtkProvider.onDidChangeCustomDocument(() => { this.setDirty(true); this.scheduleCheckpoint(); });

    ipcMain.on("mesh:toHost", (event, msg: { type?: string }) => {
      if (event.sender !== view.webContents) return;
      if (process.env.KKSS_E2E) console.log(`[mesh] webview → host: ${msg?.type}`);
      this.dispatch(msg);
    });
  }

  /** Tab closed — disposes this tab's panel/provider state. The shared
   *  FlowgraphController and the WebContentsView are the caller's to tear
   *  down (index.ts / windows.ts's closeTab). Callers that need to guard on
   *  unsaved edits first must check isDirty() themselves (index.ts's
   *  closeTab). */
  dispose(): void {
    this.cancelCheckpoint();
    void this.recovery?.service.clear(this.checkpointId);
    this.pendingSeek?.finish("The result tab was closed or replaced.");
    this.timeline = undefined;
    this.currentPanel?.dispose();
    this.currentPanel = undefined;
    this.currentDocument?.dispose();
    this.currentDocument = undefined;
    this.currentProvider = undefined;
    this.historyReport = { canUndo: false, canRedo: false };
    this.pageFocusEditable = false;
  }

  // vtkGroup precedes the first asynchronous frame. Wait for that frame
  // before requesting a jump, otherwise discovery can overwrite the seek.
  private timeline?: { steps: string[]; current?: number };
  private reviewSequence = 0;
  private pendingSeek?: { contour?: ReviewField; requestId?: number; frame: number; time: number; requested: boolean; finish(error?: string): void };

  seekReviewFrame(frame: number, time: number, contour?: ReviewField): Promise<void> {
    this.pendingSeek?.finish("A newer frame request superseded this one.");
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish("Timed out waiting for the result frame."), 60_000);
      const finish = (error?: string) => {
        clearTimeout(timer);
        this.pendingSeek = undefined;
        if (error) reject(new Error(error)); else resolve();
      };
      this.pendingSeek = { frame, time, contour, requested: false, finish };
      this.advanceSeek();
    });
  }

  private advanceSeek(): void {
    const seek = this.pendingSeek, timeline = this.timeline;
    if (!seek || !this.currentPanel || !timeline || timeline.current === undefined) return;
    if (this.isDirty() || timeline.steps[seek.frame] !== String(seek.time)
      || timeline.steps.indexOf(String(seek.time)) !== timeline.steps.lastIndexOf(String(seek.time))) {
      return seek.finish("The open timeline differs from the saved result. Reload the result.");
    }
    if (seek.requestId !== undefined) {
      if (timeline.current !== seek.frame) seek.finish("The frame changed before the contour was ready.");
      return;
    }
    if (timeline.current === seek.frame) {
      if (!seek.contour) return seek.finish();
      seek.requestId = ++this.reviewSequence;
      void this.currentPanel.webview.postMessage({ type: "reviewContour", version: 1, requestId: seek.requestId,
        frame: seek.frame, time: seek.time, ...seek.contour });
      return;
    }
    if (seek.requested) return;
    seek.requested = true;
    void this.currentPanel.webview.postMessage({ type: "plotPick", origin: { frameIndex: seek.frame } });
  }

  private observeTimeline(message: unknown): void {
    const msg = message as { type?: string; group?: { steps: string[] }; resampled?: boolean;
      frameIndex?: number; stepLabel?: string; stepLabelKind?: string };
    if (msg.type === "vtkGroup") {
      this.timeline = { steps: msg.resampled ? [] : msg.group?.steps ?? [] };
    } else if (msg.type === "vtkFrame") {
      if (!this.timeline || msg.stepLabelKind !== "time" || msg.frameIndex === undefined
        || this.timeline.steps[msg.frameIndex] !== msg.stepLabel) {
        this.timeline = { steps: [], current: -1 };
        this.pendingSeek?.finish("The viewer has no matching recorded timeline.");
        return;
      }
      this.timeline.current = msg.frameIndex;
      // The panel forwards this frame to the renderer after onPost returns.
      queueMicrotask(() => this.advanceSeek());
    } else if (msg.type === "vtkFrameError" || msg.type === "error") {
      this.pendingSeek?.finish("The mesh viewer could not load the requested frame.");
    }
  }

  get currentFile(): string | undefined {
    return this.currentPath;
  }

  /**
   * The last viewer history report plus the page's editable focus, for the
   * Edit menu's dynamic Undo/Redo. Only meaningful for the focused tab —
   * index.ts resolves which one that is.
   */
  historyState(): { route: "mesh"; canUndo: boolean; canRedo: boolean; undoLabel?: string; redoLabel?: string; editable: boolean } {
    return {
      route: "mesh",
      canUndo: this.historyReport.canUndo,
      canRedo: this.historyReport.canRedo,
      ...this.historyReport.undoLabel ? { undoLabel: this.historyReport.undoLabel } : {},
      ...this.historyReport.redoLabel ? { redoLabel: this.historyReport.redoLabel } : {},
      editable: this.pageFocusEditable,
    };
  }

  /** mesh 3.18.0: true while this tab holds an applied-but-unsaved edit. */
  isDirty(): boolean {
    return this.dirtyFlag;
  }

  private setDirty(value: boolean): void {
    if (this.dirtyFlag === value) return;
    this.dirtyFlag = value;
    // Saved, reverted or replaced: the work is no longer only in memory.
    if (!value) { this.cancelCheckpoint(); void this.recovery?.service.clear(this.checkpointId); }
    this.hooks.onDirtyChanged();
  }

  private scheduleCheckpoint(): void {
    if (!this.recovery) return;
    this.cancelCheckpoint();
    this.checkpointTimer = setTimeout(() => { void this.checkpointNow(); }, CHECKPOINT_DELAY_MS);
    this.checkpointTimer.unref?.();
  }

  private cancelCheckpoint(): void {
    if (this.checkpointTimer) clearTimeout(this.checkpointTimer);
    this.checkpointTimer = undefined;
  }

  /**
   * Writes the operation recipe through the provider's own
   * `backupCustomDocument` (the same call `saveForShutdown` uses), so a crash
   * keeps what a clean quit would have. The provider refuses while its mesh has
   * not loaded; that leaves the previous checkpoint standing, so a refusal is
   * not an error here. Resolves true once a checkpoint is on disk.
   */
  async checkpointNow(): Promise<boolean> {
    this.cancelCheckpoint();
    const { recovery, currentProvider: provider, currentDocument: document, currentPath: file } = this;
    if (!recovery || !provider || !document || !file || !this.dirtyFlag) return false;
    try {
      return await recovery.service.checkpointMesh(
        this.checkpointId, file,
        async (destination) => { await provider.backupCustomDocument(document as never, { destination: Uri.file(destination) as never }, DUMMY_TOKEN); },
        recovery.task?.(),
      );
    } catch (error) {
      if (process.env.KKSS_E2E) console.log("[mesh] checkpoint skipped:", String(error));
      return false;
    }
  }

  /**
   * Opens `fsPath` and replays a recovery checkpoint's operation recipe over it
   * through the provider's own `restoreOpsFromBackup` (the shim parses the
   * `file://` backup id back to a path). The tab starts dirty — the recovered
   * operations are unsaved work — and `applied` runs once a fresh checkpoint of
   * them exists, so the old entry is only discarded after an equivalent one is
   * on disk again.
   */
  openRecovered(fsPath: string, recipeFile: string, applied: () => void): void {
    this.openPath(fsPath); // resets any earlier pending backup
    this.pendingBackup = Uri.file(recipeFile).toString();
    this.onRestoredApplied = applied;
  }

  private dispatch(msg: { type?: string }): void {
    // The page shim's editable-focus report (app/renderer/view/shim.ts): the
    // one focus change inside a page no webContents event sees. Not a provider
    // message — consumed here, never delivered.
    if (msg?.type === "reviewContourResult") {
      const reply = msg as { requestId?: unknown; ok?: unknown; error?: unknown; version?: unknown };
      const pending = this.pendingSeek;
      if (pending?.requestId !== undefined && reply.requestId === pending.requestId && reply.version === 1) {
        pending.finish(reply.ok === true ? undefined : typeof reply.error === "string" ? reply.error : "Contour selection failed.");
      }
      return;
    }
    if (msg?.type === "fieldDisplayResult") {
      const { type: _type, requestId, ...result } = msg as Record<string, unknown> & { type?: string };
      this.fieldRequests.settle(typeof requestId === "string" ? requestId : undefined, result);
      return;
    }
    if (msg?.type === "kkss-focus") {
      const editable = (msg as { editable?: unknown }).editable === true;
      if (this.pageFocusEditable !== editable) {
        this.pageFocusEditable = editable;
        this.hooks.onHistoryChanged();
      }
      return;
    }
    // The preload's context-loss probe (viewPreload.ts): not a provider
    // message — consumed here, never delivered.
    if (msg?.type === "kkss-contextlost") {
      this.hooks.onContextLost();
      return;
    }
    if (msg?.type === "ready" && this.pendingOpen) {
      // Fresh page load for a newly opened document: resolve the provider
      // now (it subscribes onDidReceiveMessage), then deliver "ready" so its
      // parse/discover flow starts — same order as resolveCustomEditor.
      // resolveProviderFor is async (openCustomDocument), but the panel's
      // onDidReceiveMessage buffers inbound messages until a handler
      // subscribes (FakeWebviewPanel above), so "ready" queuing behind the
      // await here is safe — no handshake restructuring needed.
      this.view.webContents.send("mesh:toWebview", {
        type: "setUpAxis", axis: stateStore.get("cadUpAxis") === "z" ? "z" : "y",
      });
      const fsPath = this.pendingOpen;
      this.pendingOpen = undefined;
      void this.resolveProviderFor(fsPath);
    }
    if (this.currentPanel) {
      this.currentPanel.deliver(msg);
    } else if (msg?.type === "ready") {
      this.view.webContents.send("mesh:toWebview", {
        type: "error",
        message: "No file open — use Open… in the toolbar or File ▸ Open.",
      });
    }
  }

  /** Opens `fsPath` in the mesh view (replaces any current document). Callers
   *  that need to guard on unsaved edits first must check isDirty()
   *  themselves (index.ts's openFile). */
  openPath(fsPath: string): void {
    this.pendingBackup = undefined;
    this.onRestoredApplied = undefined;
    this.pendingSeek?.finish("The result tab was closed or replaced.");
    this.timeline = undefined;
    this.currentPanel?.dispose(); // fires the provider's onDidDispose cleanup
    this.currentPanel = undefined;
    this.currentDocument?.dispose();
    this.currentDocument = undefined;
    this.currentProvider = undefined;
    this.setDirty(false);
    this.historyReport = { canUndo: false, canRedo: false }; // the viewer re-posts on ready
    this.focusedPanelId = undefined;
    this.selection = undefined;
    this.navPresetSent = undefined;
    this.currentPath = fsPath;
    this.pendingOpen = fsPath;
    this.hooks.onTitle(path.basename(fsPath));
    // A just-created tab may still be loading its initial page. Reloading an
    // empty URL aborts that navigation; its first ready message can consume
    // pendingOpen directly instead.
    if (this.view.webContents.getURL()) this.view.webContents.reload();
  }

  /** Routes a File-menu / palette action to the active provider (extension.ts dispatchMenu). */
  dispatchMenu(msg: MenuMessage): boolean {
    return this.mdpaProvider.dispatchMenu(msg) || this.vtkProvider.dispatchMenu(msg);
  }

  /** File ▸ Reload from disk (mesh 3.2.0's kratos.mesh.reload / Ctrl+Alt+R). */
  dispatchReload(): boolean {
    return this.mdpaProvider.dispatchReload() || this.vtkProvider.dispatchReload();
  }

  /**
   * Routes a Problemtype case action to whichever provider has it active
   * (extension.ts's `dispatchCase`, backing
   * kratos.case.generate/run/stop/openResults). Not `postToActive` — these are
   * host-side actions, not webview messages. mesh 3.21.0 gave VtkEditorProvider
   * its own PtController (Problemtype support for non-.mdpa formats), so this
   * fans out the same way dispatchMenu/dispatchReload do — a VTK tab used to
   * have no case actions at all.
   */
  dispatchCase(action: Parameters<MdpaEditorProvider["dispatchCase"]>[0]): boolean {
    return this.mdpaProvider.dispatchCase(action) || this.vtkProvider.dispatchCase(action);
  }

  /** Ctrl+Z / Ctrl+Shift+Z / Edit ▸ Undo|Redo Mesh Operation on the active
   *  preview (mesh 3.18.0's dispatchHistory). */
  dispatchHistory(action: "undo" | "redo"): boolean {
    return this.mdpaProvider.dispatchHistory(action) || this.vtkProvider.dispatchHistory(action);
  }

  /**
   * Clears the tab-strip overlay's width in the webview's menubar
   * (--kkss-tabs-width). shim.ts consumes it before the bundle, which ignores
   * the unknown type — the same channel every host→webview message takes.
   */
  setTabsWidth(cssPx: number): void {
    void this.currentPanel?.webview.postMessage({ type: "tabsWidth", width: cssPx });
  }

  /**
   * Saves this tab's active document through the provider's own
   * `saveCustomDocument` — the vscodeShim's `saveMesh` hook's whole reason for
   * existing: mesh 3.18.0 routes File ▸ Save through `vscode.workspace.save`,
   * and only the object that minted the document can call this. Mirrors
   * `saveDocument()` (meshDocument.ts)'s own contract: throws on refusal
   * (auto-save gate, or nothing written), in which case the tab stays dirty.
   */
  async saveDocument(): Promise<void> {
    if (!this.currentDocument || !this.currentProvider) return;
    await this.currentProvider.saveCustomDocument(this.currentDocument as never, DUMMY_TOKEN);
    this.setDirty(false);
  }

  /**
   * Runs the provider's `revertCustomDocument`, which is what VS Code's
   * `workbench.action.files.revert` command would call on the active custom
   * editor. mesh 5.41.0 uses that command only to clear its tab dot when the
   * history returns to the save point; the session recognizes that one call
   * (via its marker token) and keeps the redo tail without re-reading the
   * file. A user-invoked revert still drops the edits and reloads, as before.
   */
  async revertDocument(): Promise<void> {
    if (!this.currentDocument || !this.currentProvider) return;
    await this.currentProvider.revertCustomDocument(this.currentDocument as never, DUMMY_TOKEN);
  }

  /** Save without a modal prompt; retain the upstream operation recipe on failure. */
  async saveForShutdown(directory: string): Promise<void> {
    try { await this.saveDocument(); }
    catch (error) {
      if (this.currentProvider && this.currentDocument) {
        await fs.promises.mkdir(directory, { recursive: true, mode: 0o700 });
        const file = path.join(directory, `mesh-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
        await this.currentProvider.backupCustomDocument(this.currentDocument as never, { destination: Uri.file(file) as never }, DUMMY_TOKEN);
        await fs.promises.writeFile(file + ".source.json", JSON.stringify({ originalPath: this.currentFile, backup: file }), { mode: 0o600 });
        console.error("Mesh save failed; operation recipe recovered", error, file);
        return;
      }
      throw error;
    }
  }

  /** Paths this tab's VTK provider currently has open (extension.ts openPanelPaths). */
  openPanelPaths(): string[] {
    return this.vtkProvider.openPanelPaths();
  }

  /**
   * mesh 3.8.0's "kratos.vtk.openLatestResults": if this tab already shows a
   * file from `caseDir`, jump it to the latest complete step rather than
   * opening a duplicate. Returns false when this tab is not the right one.
   */
  revealLatestFrame(fsPath: string): boolean {
    return this.vtkProvider.revealLatestFrame(fsPath);
  }

  /** Posts a panel-level command message to the active preview (extension.ts postToActive). */
  postToActive(message: unknown): void {
    this.mdpaProvider.postToActive(message);
    this.vtkProvider.postToActive(message);
  }

  /** File ▸ Plot Energy Balance…: the energies a dynamic run recorded in this mesh's case folder. */
  plotEnergy(context: vscodeTypes.ExtensionContext): void {
    if (!this.currentFile) return;
    const energy = readAnalysisResults(path.dirname(this.currentFile))?.energy;
    if (!energy) {
      void window.showInformationMessage(t("No energies were recorded beside this mesh. Turn on “Record the energy balance” in a dynamic structural case and run it."));
      return;
    }
    const plot = energyPlot(energy, t("Energy balance"));
    openPlotBuilder(context, undefined, plot.recipe, t("Energy balance"));
    for (const note of plot.notes) void window.showInformationMessage(note);
  }

  /**
   * File ▸ Pack Time Series Into One File… (mesh 3.21.0's
   * kratos.mesh.packSeries). Combines this tab's active multi-step series into
   * XDMF or a PVD collection that re-opens as a scrubbable timeline. Reachable
   * upstream only from the Command Palette and the Kratos Runs tree — neither runs in
   * KKSS — so this is the sole entry point; mirrors the upstream call site
   * (`packSeries(fsPath)`). Since mesh 4.13, MDPA documents also form numbered
   * series, so use this host's current file rather than the VTK-only accessor.
   * A no-op when this tab has nothing open.
   */
  async packSeries(): Promise<void> {
    const target = this.currentFile;
    if (!target) return;
    await packSeries(target);
  }

  /**
   * mesh 3.18.0: both providers are full CustomEditorProviders now, so
   * resolveCustomEditor requires a real MeshPreviewDocument from the
   * provider's own openCustomDocument — resolveCustomEditor unconditionally
   * calls `document.takeRestoredOps()` (on the VTK side, on every frame post),
   * which a bare `{uri, dispose(){}}` stand-in does not have.
   */
  private async resolveProviderFor(fsPath: string): Promise<void> {
    const panel = new FakeWebviewPanel(this.view, fsPath, (message) => {
      if (this.currentPanel === panel) this.observeTimeline(message);
      // mesh 5.41.0's dot follows the history back to the save point, but the
      // provider expresses the clean half through VS Code's revert command
      // (see vscodeShim's `workbench.action.files.revert`), not through
      // `onDidChangeCustomDocument`. `documentInfo` is the reporter's own
      // comparison of the applied ops against the saved prefix, so mirror it
      // onto the host's dirty flag: the tab dot and the close/quit prompts
      // then clear on undo-to-clean and on Clear.
      const msg = message as { type?: string; dirty?: boolean };
      if (msg?.type === "documentInfo" && typeof msg.dirty === "boolean") {
        this.setDirty(msg.dirty);
        // A document exists by now, so the backend the preset addresses is
        // live; the sent-guard keeps repeat documentInfo posts silent.
        this.applyNavPreset();
      }
      // mesh 5.43.0's `historyState` embedder event rides every history
      // change (and the page's ready handshake). Kept verbatim for the Edit
      // menu's "Undo <operation>" labels and disabled states.
      else if (msg?.type === "historyState") {
        const { canUndo, canRedo, undoLabel, redoLabel } = msg as {
          canUndo?: unknown; canRedo?: unknown; undoLabel?: unknown; redoLabel?: unknown;
        };
        this.historyReport = {
          canUndo: canUndo === true,
          canRedo: canRedo === true,
          ...(typeof undoLabel === "string" && undoLabel ? { undoLabel } : {}),
          ...(typeof redoLabel === "string" && redoLabel ? { redoLabel } : {}),
        };
        this.hooks.onHistoryChanged();
      }
      // mesh item 73's `panelFocused` embedder event (dock panels and the
      // Field panel): kept for Help ▸ Help for This Screen (Shift+F1).
      else if (msg?.type === "panelFocused" && typeof (msg as { panelId?: unknown }).panelId === "string") {
        this.focusedPanelId = (msg as { panelId: string }).panelId;
      }
      // mesh item 73's `selectionChanged` embedder event: kept (sanitized)
      // for the chat context suffix, so "this node" resolves to ids.
      else if (msg?.type === "selectionChanged") {
        this.selection = sanitizeSelection(msg);
      }
    });
    panel.onReveal(() => this.hooks.onReveal());
    this.currentPanel = panel;
    const isMdpa = path.extname(fsPath).toLowerCase() === ".mdpa";
    const provider = isMdpa ? this.mdpaProvider : this.vtkProvider;
    // backupId stays undefined — KKSS has no hot-exit analogue, and even if it
    // did, restoreOpsFromBackup's vscode.Uri.parse(backupId) would hit the
    // shim's Uri.parse, whose .fsPath throws for a non-file Uri (vscodeShim.ts).
    // A recovery restore is the one deliberate exception: it names the
    // checkpoint's recipe, which restoreOpsFromBackup reads back.
    const backupId = this.pendingBackup;
    this.pendingBackup = undefined;
    const openContext = {
      backupId,
      untitledDocumentData: undefined,
    } as unknown as vscodeTypes.CustomDocumentOpenContext;
    const document = await provider.openCustomDocument(
      Uri.file(fsPath) as never,
      openContext,
      DUMMY_TOKEN
    );
    // openPath() may have superseded this open while we awaited (Ctrl+O
    // twice in quick succession, crash replay, onMeshExported) — the panel
    // identity says whether we are still the live request.
    if (this.currentPanel !== panel) {
      document.dispose();
      return;
    }
    this.currentDocument = document as unknown as MeshPreviewDocument;
    this.currentProvider = provider;
    provider.resolveCustomEditor(
      document as never,
      panel as unknown as vscodeTypes.WebviewPanel,
      DUMMY_TOKEN
    );
    if (backupId) {
      this.setDirty(true);
      const applied = this.onRestoredApplied;
      this.onRestoredApplied = undefined;
      // The recipe replays once the mesh has loaded, so a checkpoint taken now
      // would be refused; retry until it lands (bounded) before reporting.
      void this.confirmRestoredCheckpoint(applied);
    }
  }

  private async confirmRestoredCheckpoint(applied: (() => void) | undefined): Promise<void> {
    for (let attempt = 0; attempt < 20; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 500));
      if (this.currentPanel === undefined) return;
      if (await this.checkpointNow()) { applied?.(); return; }
    }
  }
}
