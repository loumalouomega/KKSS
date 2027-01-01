/**
 * Minimal `vscode` module shim, substituted for the real API at bundle time
 * (esbuild alias, main bundle only). It implements exactly the API surface the
 * mesh submodule's host-side code touches at runtime when driven by KKSS:
 *
 *   mesh-host/src/meshExport.ts       — window.show{Open,Save}Dialog, showQuickPick,
 *                                  validated showInputBox, show*Message,
 *                                  extensions.getExtension and script-free
 *                                  window.createWebviewPanel for export reports,
 *                                  Uri.file, commands.executeCommand("vscode.openWith")
 *   mesh-host/src/opHistory.ts        — same dialog/message surface
 *   mesh-host/src/*EditorProvider     — workspace.createFileSystemWatcher(RelativePattern),
 *                                  window.withProgress, Uri.joinPath, globalState
 *                                  (via the fake ExtensionContext in meshHost.ts),
 *                                  globalStorageUri for durable recording drafts,
 *                                  workspace.getConfiguration("kratos.flowgraph")
 *   mesh-host/src/flowgraphController — workspace.getConfiguration, Uri.parse (non-file
 *                                  URIs), env.asExternalUri (identity — no
 *                                  Remote-SSH/tunnel in KKSS)
 *   mesh-host/src/ptController.ts     — workspace.openTextDocument + window.showTextDocument
 *                                  (routed to the app's own text-editor screen),
 *                                  workspace.workspaceFolders,
 *                                  commands.executeCommand("kratos.vtk.openLatestResults")
 *   mesh-host/src/runManager.ts       — EventEmitter, Disposable, window.createOutputChannel,
 *                                  context.workspaceState (see mesh/meshHost.ts),
 *                                  commands.executeCommand("setContext")
 *   mesh-host/src/recentMeshes.ts     — EventEmitter, context.globalState, and
 *                                  commands.executeCommand("setContext") again;
 *                                  it fires on EVERY file open (both providers
 *                                  record there), so that case must stay a
 *                                  cheap no-op rather than a throw
 *   mesh-host/src/previewHtml.ts      — Uri.joinPath, webview.asWebviewUri (identity,
 *                                  via meshHost.ts's fake panel),
 *                                  workspace.getConfiguration("kratos.flowgraph")
 *   mesh-host/src/*EditorProvider,     — workspace.save(uri): mesh 3.18.0 routes
 *   mesh-host/src/meshDocument.ts        File ▸ Save through VS Code rather than
 *                                  calling saveMesh directly, so only VS Code
 *                                  (here: the saveMesh hook) can clear the
 *                                  dirty marker it set. Resolved by finding
 *                                  which MeshHost's current document owns the
 *                                  uri and calling its own saveDocument(),
 *                                  which calls the provider's
 *                                  saveCustomDocument on the exact document
 *                                  object openCustomDocument minted for it —
 *                                  see meshHost.ts's header. A uri no open
 *                                  mesh tab owns is a silent no-op, matching
 *                                  what real VS Code does for a uri with no
 *                                  open editor.
 *
 *                                  meshDocument.ts's autoSaveWouldFire() reads
 *                                  getConfiguration("files").get("autoSave")
 *                                  and getConfiguration("kratos").get(
 *                                  "preview.autoSave") — both always resolve
 *                                  to their schema default here (below), so a
 *                                  mesh preview is never auto-saved in KKSS.
 *                                  That is the behaviour upstream wants; it is
 *                                  correct by construction, not by accident.
 *
 * Three modules are deliberately NOT served, because each is reachable only
 * from the submodule's own activate(), which KKSS never calls (meshHost.ts
 * constructs the providers directly):
 *   mesh-host/src/runTreeView.ts   — createTreeView, TreeItem, ThemeIcon, MarkdownString
 *   mesh-host/src/sidebarViews.ts  — createTreeView, TreeItem, commands.registerCommand
 *                               (mesh 3.15.0's Kratos activity-bar panel)
 *   mesh-host/src/emptyPreview.ts  — general window.createWebviewPanel
 * Tree APIs and commands.registerCommand remain out of the bundle and shim;
 * createWebviewPanel supports script-free kratos.exportReport and two narrow,
 * trusted pages: the generated kratos.plotBuilder and cad's own
 * cadPreviewDrawingSheet form (cad/src/drawingSheetForm.ts, the one cad module
 * that reaches this shim). It is not a general panel host.
 * KKSS covers the same ground natively: runs via File ▸ Stop Kratos Run, recent
 * meshes via File ▸ Open Recent, and the empty-preview shell via its own tab
 * model (a mode screen always has at least one tab, so KKSS structurally cannot
 * be in the "no editor open" state that panel exists for).
 *
 * Anything else throws loudly so a submodule update that starts using a new
 * API fails visibly instead of silently misbehaving.
 */
import { app, dialog, shell } from "electron";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as nodePath from "node:path";
import meshPackage from "../../mesh-host/package.json";
import { showOpenDialog as electronOpen, showSaveDialog as electronSave, FileFilter } from "./services/dialogs";
import { showInputBox as electronInputBox, showQuickPick as electronQuickPick, QuickPickItem } from "./services/quickPick";
import { toast, progressToast } from "./services/notifications";
import { createFileSystemWatcher } from "./services/watcher";
import { stateStore } from "./services/stateStore";
import { entryForVscode, normalize, registry, toStored } from "./services/settings/registry";
import { createStaticReportPanel } from "./services/staticReport";
import { createPlotPanel, createSheetFormPanel } from "./services/plotPanel";
import { currentLocale } from "../shared/i18n";
import { logOutput } from "./services/outputBus";

// ---- Hooks the app injects (avoids import cycles) ---------------------------

/** Terminal options accepted by `window.createTerminal` (string names are normalized first). */
export interface ShimTerminalOptions {
  name?: string;
  cwd?: string;
  env?: Record<string, string>;
}

/** The subset of `vscode.Terminal` the mesh RunManager uses. */
export interface ShimTerminal {
  name: string;
  show(preserveFocus?: boolean): void;
  hide(): void;
  sendText(text: string, addNewLine?: boolean): void;
  dispose(): void;
}

export interface VscodeShimHooks {
  /** Implements the "vscode.openWith" command (routes into cad/mesh views). */
  openWith(fsPath: string, viewType: string, beside?: boolean): void | Promise<void>;
  /** Implements the openTextDocument/showTextDocument "reveal a file" flow. */
  openTextDocument(fsPath: string): void;
  /**
   * Implements "kratos.vtk.openLatestResults" — since mesh 3.8.0 this command
   * is the *only* path behind PtController.openResults(), so it cannot throw.
   * mesh 5.11.0 added `outputFolder` for its optimization design fields, whose
   * outputs live in the folder the case's optimization_parameters.json names
   * rather than `vtk_output`.
   */
  openLatestResults(caseDir: string, options?: { excludeNewest?: boolean; outputFolder?: string }): void;
  /**
   * The explicit project root, or undefined when the user has not chosen one.
   * Backs `workspace.workspaceFolders` — unlike the hooks above this is a
   * passive read that submodule code can make at any time, so its unconfigured
   * default returns undefined rather than throwing.
   */
  projectRoot(): string | undefined;
  /**
   * Implements CustomEditorProvider save (mesh 3.18.0's `workspace.save`).
   * Resolves the MeshHost whose current document owns `fsPath` and calls its
   * `saveDocument()`. Throws exactly when `saveCustomDocument` throws (an
   * auto-save refusal, or nothing written) — the caller (`workspace.save`
   * below) is what turns that into a notification rather than an unhandled
   * rejection; a path no open mesh tab owns resolves without doing anything.
   */
  saveMesh(fsPath: string): Promise<void>;
  /**
   * Implements `workbench.action.files.revert` for the active mesh tab (mesh
   * 5.41.0). The command addresses the active editor; the MeshHost runs the
   * provider's `revertCustomDocument`, which the session turns into a no-op
   * when it is only clearing VS Code's content-change dot (the history is
   * already at the save point) and into a real revert otherwise.
   */
  revertMesh(): Promise<void>;
  /**
   * Implements `window.createTerminal` for mesh 6.4's tracked terminal launch
   * mode (`kratos.run.launchMode: "terminal"`), backed by KKSS's embedded
   * node-pty terminal panel. Absent in tests that never create a terminal.
   */
  createTerminal?(options: ShimTerminalOptions): ShimTerminal;
  /**
   * Implements "kratos.materials.previewTables" (mesh 5.15.0): the Materials
   * form's **Preview tables** button and the palette/context-menu command open
   * one scientific plot per table of a materials JSON, grouped by input/output
   * variable pair. `arg` is the form's `{read, label}` request (the webview
   * posts `ptPreviewTables`, ptController forwards it here); without it the
   * command picks a file, which needs only dialog support the shim already has.
   * Opening the panels is mesh's own host half over the plot-builder route.
   */
  previewMaterialTables(arg: unknown): void | Promise<void>;
}


let hooks: VscodeShimHooks = {
  openWith: () => {
    throw new Error("vscodeShim: hooks not configured");
  },
  openTextDocument: () => {
    throw new Error("vscodeShim: hooks not configured");
  },
  openLatestResults: () => {
    throw new Error("vscodeShim: hooks not configured");
  },
  projectRoot: () => undefined,
  saveMesh: () => {
    throw new Error("vscodeShim: hooks not configured");
  },
  revertMesh: () => {
    throw new Error("vscodeShim: hooks not configured");
  },
  previewMaterialTables: () => {
    throw new Error("vscodeShim: hooks not configured");
  },
};

export function __configureVscodeShim(h: VscodeShimHooks): void {
  hooks = h;
}

// ---- Uri ---------------------------------------------------------------------

export class Uri {
  private constructor(
    private readonly raw: string,
    private readonly isFileUri: boolean
  ) {}

  get fsPath(): string {
    if (!this.isFileUri) throw new Error("vscodeShim: fsPath is only valid for file:// URIs");
    return this.raw;
  }

  /** Posix-style path, mirroring vscode.Uri.path usage in the providers. */
  get path(): string {
    return this.fsPath.split(nodePath.sep).join("/");
  }

  /** e.g. "http" for a parsed non-file URI, "file" for a file URI. */
  get scheme(): string {
    if (this.isFileUri) return "file";
    return /^([a-z][a-z0-9+.-]*):/i.exec(this.raw)?.[1] ?? "";
  }

  /** e.g. "127.0.0.1:5173" for a parsed non-file URI. */
  get authority(): string {
    if (this.isFileUri) return "";
    return /^[a-z][a-z0-9+.-]*:\/\/([^/]*)/i.exec(this.raw)?.[1] ?? "";
  }

  static file(p: string): Uri {
    return new Uri(p, true);
  }

  /**
   * Non-file URIs (e.g. the localhost URL flowgraphController forks) stay
   * opaque. A `file://` string is the one form this shim itself produces
   * (`toString()`), and mesh's `restoreOpsFromBackup` parses a `backupId` back
   * with `Uri.parse(...).fsPath` — so it round-trips to a file Uri, which is
   * what lets a recovery checkpoint be restored through the provider's own path.
   */
  static parse(value: string): Uri {
    if (value.startsWith("file://")) {
      const rest = value.slice("file://".length);
      // `file:///C:/x` and `file://C:/x` (toString on Windows) both mean C:\x.
      const drive = /^\/?([A-Za-z]:\/.*)$/.exec(rest);
      return new Uri(drive ? nodePath.normalize(drive[1]) : nodePath.normalize(rest), true);
    }
    return new Uri(value, false);
  }

  static joinPath(base: Uri, ...segments: string[]): Uri {
    return new Uri(nodePath.join(base.fsPath, ...segments), true);
  }

  toString(): string {
    return this.isFileUri ? `file://${this.path}` : this.raw;
  }
}

export class TextDocument {
  constructor(public readonly uri: Uri) {}
}

/** The metadata lookup used by meshExport.ts when naming report summaries. */
export const extensions = {
  getExtension: (id: string): { packageJSON: { version: string } } | undefined =>
    id === "kratos-multiphysics.vscode-mdpa"
      ? { packageJSON: { version: meshPackage.version } }
      : undefined,
};

// ---- EventEmitter / Disposable ------------------------------------------------

export interface Disposable {
  dispose(): void;
}

export const Disposable = {
  from(...items: Disposable[]): Disposable {
    return {
      dispose() {
        for (const item of items) item.dispose();
      },
    };
  },
};

/**
 * vscode.EventEmitter. mesh 3.8.0's RunManager exposes its registry changes
 * this way (`onDidChange`), and PtController subscribes to drive its status
 * line, so the listener list has to be real — not a no-op.
 */
export class EventEmitter<T> {
  private readonly listeners = new Set<(value: T) => void>();

  readonly event = (listener: (value: T) => void): Disposable => {
    this.listeners.add(listener);
    return {
      dispose: () => {
        this.listeners.delete(listener);
      },
    };
  };

  fire(value: T): void {
    // Copied first: a listener may dispose itself (or a sibling) while firing.
    for (const listener of [...this.listeners]) listener(value);
  }

  dispose(): void {
    this.listeners.clear();
  }
}

export class RelativePattern {
  constructor(
    public readonly base: string,
    public readonly pattern: string
  ) {}
}

export enum ProgressLocation {
  SourceControl = 1,
  Window = 10,
  Notification = 15,
}

/**
 * KKSS uses document tabs rather than editor columns. Explicit Beside opens
 * reveal an existing owning tab or create another, preserving unrelated work.
 */
export enum ViewColumn {
  Active = -1,
  Beside = -2,
  One = 1,
}

// ---- window ------------------------------------------------------------------

function convertFilters(filters: Record<string, string[]> | undefined): FileFilter[] | undefined {
  if (!filters) return undefined;
  return Object.entries(filters).map(([name, extensions]) => ({ name, extensions }));
}

/**
 * show*Message: with action items → a real (blocking) native message box so
 * the caller gets an answer (e.g. meshExport's one-time overwrite warning);
 * without items → a shell toast.
 */
async function showMessage(
  kind: "info" | "warning" | "error",
  message: string,
  rest: unknown[]
): Promise<string | undefined> {
  const items = rest.filter((r): r is string => typeof r === "string");
  if (items.length === 0) {
    toast(kind, message);
    return undefined;
  }
  const type = kind === "info" ? "info" : kind === "warning" ? "warning" : "error";
  const result = await dialog.showMessageBox({
    type,
    message,
    buttons: [...items, "Cancel"],
    cancelId: items.length,
    defaultId: 0,
  });
  return result.response < items.length ? items[result.response] : undefined;
}

interface ProgressOptions {
  location?: unknown;
  title?: string;
  cancellable?: boolean;
}
interface CancellationTokenLike {
  isCancellationRequested: boolean;
  onCancellationRequested(cb: () => void): { dispose(): void };
}

/** Only cad's drawing sheet form asks for it. cad's own strings are English here. */
export const l10n = {
  t: (message: string, ...args: unknown[]): string => message.replace(/\{(\d+)\}/g, (whole, i) => (Number(i) in args ? String(args[Number(i)]) : whole)),
};

export const window = {
  /** Three narrow trusted routes, not a general VS Code panel host. */
  createWebviewPanel: (viewType: string, title: string, _column: unknown, options?: { enableScripts?: boolean }) => {
    if (viewType === "kratos.plotBuilder" && options?.enableScripts === true) return createPlotPanel(title);
    if (viewType === "cadPreviewDrawingSheet" && options?.enableScripts === true) return createSheetFormPanel(title);
    if (viewType !== "kratos.exportReport" || options?.enableScripts !== false) {
      throw new Error(`vscodeShim: unsupported webview panel "${viewType}" (only script-free export reports, the scientific plot builder and the drawing sheet form are supported)`);
    }
    return createStaticReportPanel(title);
  },

  showOpenDialog: async (options: {
    canSelectMany?: boolean;
    canSelectFiles?: boolean;
    canSelectFolders?: boolean;
    filters?: Record<string, string[]>;
    title?: string;
    openLabel?: string;
    defaultUri?: Uri;
  }): Promise<Uri[] | undefined> => {
    const picked = await electronOpen({
      title: options.title,
      openLabel: options.openLabel,
      filters: convertFilters(options.filters),
      defaultPath: options.defaultUri?.fsPath,
      // mesh 3.4.0's Merge mesh takes N files; 3.8.0's PNG frame-sequence
      // export picks a folder.
      canSelectMany: options.canSelectMany,
      canSelectFolders: options.canSelectFolders,
    });
    return picked ? picked.map((p) => Uri.file(p)) : undefined;
  },

  showSaveDialog: async (options: {
    defaultUri?: Uri;
    filters?: Record<string, string[]>;
    title?: string;
  }): Promise<Uri | undefined> => {
    const picked = await electronSave({
      title: options.title,
      defaultPath: options.defaultUri?.fsPath,
      filters: convertFilters(options.filters),
    });
    return picked ? Uri.file(picked) : undefined;
  },

  /**
   * The modal picker window (services/quickPick.ts) the app already uses for
   * cad's export targets and the mesh Export menu. vscode resolves to the
   * picked item itself, so callers read back their own extra properties
   * (meshExport's exportSkin uses `description` to carry the extension).
   *
   * `canPickMany` (mesh 5.12.0's result conversion) opens the picker with
   * toggling rows and resolves to the checked items — possibly an empty array,
   * which callers treat as "nothing selected"; cancel stays undefined.
   */
  showQuickPick: async <T extends QuickPickItem>(
    items: T[],
    options?: { title?: string; placeHolder?: string; canPickMany?: boolean }
  ): Promise<T | T[] | undefined> =>
    electronQuickPick(items, {
      title: options?.title,
      placeHolder: options?.placeHolder,
      canPickMany: options?.canPickMany,
    }),

  /** Native, validated number prompts used by mesh grid/export operations. */
  showInputBox: async (options: {
    title?: string;
    prompt?: string;
    value?: string;
    placeHolder?: string;
    validateInput?: (value: string) => string | undefined | Promise<string | undefined>;
  }): Promise<string | undefined> =>
    electronInputBox({
      title: options.title,
      prompt: options.prompt,
      value: options.value,
      placeHolder: options.placeHolder,
      validateInput: options.validateInput,
    }),

  showInformationMessage: (message: string, ...rest: unknown[]) => showMessage("info", message, rest),
  showWarningMessage: (message: string, ...rest: unknown[]) => showMessage("warning", message, rest),
  showErrorMessage: (message: string, ...rest: unknown[]) => showMessage("error", message, rest),

  /** Reveals a generated file — routed to the app's own text-editor screen. */
  showTextDocument: async (doc: TextDocument, _options?: unknown): Promise<void> => {
    hooks.openTextDocument(doc.uri.fsPath);
  },

  withProgress: async <R>(
    options: ProgressOptions,
    task: (progress: { report(value: { message?: string }): void }, token: CancellationTokenLike) => Promise<R>
  ): Promise<R> => {
    const prog = progressToast(options.title ?? "Working…", !!options.cancellable);
    const cancelCbs: Array<() => void> = [];
    const token: CancellationTokenLike = {
      isCancellationRequested: false,
      onCancellationRequested(cb: () => void) {
        cancelCbs.push(cb);
        return { dispose() {} };
      },
    };
    prog.onCancel(() => {
      token.isCancellationRequested = true;
      for (const cb of cancelCbs) cb();
    });
    try {
      return await task({ report: (v) => prog.report(v.message ?? "") }, token);
    } finally {
      prog.done();
    }
  },

  /**
   * Where a spawned solver's stdout goes (mesh 3.8.0's RunManager, which is on
   * the default `kratos.run.launchMode: "output"` path). KKSS has no Output
   * panel, so the channel keeps a capped buffer and mirrors to the host
   * console; `show()` writes the buffer to a file and opens it in the app's own
   * text editor, which is the closest equivalent the app has.
   */
  createOutputChannel: (name: string) => new OutputChannel(name),

  /**
   * `kratos.run.launchMode: "terminal"` (mesh 6.4): create a tracked terminal in
   * KKSS's embedded bottom-panel terminal. Options accept a string name or a
   * `{name, cwd, env}` object exactly as VS Code does; env entries merge over
   * the app's clean child environment inside the pty service.
   */
  createTerminal: (options?: unknown): ShimTerminal => {
    if (!hooks.createTerminal) throw new Error("vscodeShim: window.createTerminal is not configured");
    const raw = typeof options === "string"
      ? { name: options }
      : options && typeof options === "object" && !Array.isArray(options)
        ? options as Record<string, unknown>
        : {};
    const envRaw = raw.env && typeof raw.env === "object" && !Array.isArray(raw.env) ? raw.env as Record<string, unknown> : undefined;
    const env = envRaw
      ? Object.fromEntries(Object.entries(envRaw).filter(([, value]) => typeof value === "string")) as Record<string, string>
      : undefined;
    return hooks.createTerminal({
      ...(typeof raw.name === "string" ? { name: raw.name } : {}),
      ...(typeof raw.cwd === "string" ? { cwd: raw.cwd } : {}),
      ...(env ? { env } : {}),
    });
  },
};

/** Backing type for `window.createOutputChannel`. */
class OutputChannel {
  private static readonly MAX_LINES = 5000;
  private readonly lines: string[] = [];

  constructor(readonly name: string) {}

  append(value: string): void {
    this.push(value, false);
  }

  appendLine(value: string): void {
    this.push(value, true);
  }

  private push(value: string, newline: boolean): void {
    console.log(`[${this.name}] ${value}`);
    // Solver output etc. is shown live in the Output panel's Log tab.
    if (value.trim()) logOutput("info", this.name, value.replace(/\r?\n$/, ""));
    if (!newline && this.lines.length > 0) this.lines[this.lines.length - 1] += value;
    else this.lines.push(value);
    if (this.lines.length > OutputChannel.MAX_LINES) {
      this.lines.splice(0, this.lines.length - OutputChannel.MAX_LINES);
    }
  }

  clear(): void {
    this.lines.length = 0;
  }

  show(_preserveFocus?: boolean): void {
    const file = nodePath.join(
      app.getPath("logs"),
      `${this.name.replace(/[^A-Za-z0-9._-]+/g, "_")}.log`
    );
    try {
      fs.mkdirSync(nodePath.dirname(file), { recursive: true });
      fs.writeFileSync(file, this.lines.join("\n"), "utf8");
      hooks.openTextDocument(file);
    } catch (err) {
      toast("error", `Could not open ${this.name} output: ${String(err)}`);
    }
  }

  hide(): void {}

  dispose(): void {
    this.lines.length = 0;
  }
}

// ---- workspace -----------------------------------------------------------------

export const workspace = {
  createFileSystemWatcher: (pattern: RelativePattern) => {
    const watcher = createFileSystemWatcher(pattern.base, pattern.pattern);
    return {
      onDidChange: (cb: (uri: Uri) => void) => watcher.onDidChange((p) => cb(Uri.file(p))),
      onDidCreate: (cb: (uri: Uri) => void) => watcher.onDidCreate((p) => cb(Uri.file(p))),
      onDidDelete: (cb: (uri: Uri) => void) => watcher.onDidDelete((p) => cb(Uri.file(p))),
      dispose: () => watcher.dispose(),
    };
  },

  /**
   * The explicit project root, as a one-folder workspace.
   *
   * ptController reads this only to resolve `kratos.problemtypes.extraPaths`
   * (`<root>/.kratos/problemtypes` by default), so setting a root is what makes
   * project-local problemtypes discoverable — impossible while this was always
   * undefined. It is the *explicit* root deliberately: an inferred one would
   * change every time the user focused another tab, so the catalog would flap.
   * Undefined when no root is set, which mesh's own `?? []` already handles.
   *
   * A getter, not a value: the root changes at runtime, and the shim's exports
   * are read once at import time by the submodule modules.
   */
  get workspaceFolders(): { uri: Uri }[] | undefined {
    const root = hooks.projectRoot();
    return root ? [{ uri: Uri.file(root) }] : undefined;
  },

  /**
   * mesh 3.2.0's mdpa provider re-parses when the file is saved in a text
   * editor. KKSS's editor writes through the filesystem, so the chokidar
   * watcher above already fires onDidChange for exactly that case — this stays
   * a no-op rather than double-triggering a re-parse for every save.
   */
  onDidSaveTextDocument: (_cb: (doc: TextDocument) => void): Disposable => ({ dispose() {} }),

  /**
   * Backed by the settings registry (services/settings/registry.ts): a key with
   * an entry whose `vscode` mapping matches `section.key` reads the stored
   * value from stateStore — the Settings page is KKSS's settings.json — and
   * anything else, or an invalid stored value, resolves to the caller-supplied
   * default, i.e. the schema default the submodule itself declares. Sections
   * may be dotted (`kratos.flowgraph`), so matching is on the joined id.
   */
  getConfiguration: (section?: string) => ({
    get: <T>(key: string, defaultValue?: T): T | undefined => {
      const entry = entryForVscode(section, key);
      if (!entry?.storeKey) return defaultValue;
      const value = normalize(entry, stateStore.get(entry.storeKey));
      return (value === undefined ? defaultValue : value) as T | undefined;
    },
    has: (key: string): boolean => entryForVscode(section, key) !== undefined,
    /** mesh's "Set Kratos install path" command writes through here. The
     *  ConfigurationTarget is ignored: KKSS has one settings scope. */
    update: async (key: string, value: unknown): Promise<void> => {
      const entry = entryForVscode(section, key);
      if (!entry?.storeKey) throw new Error(`vscodeShim: unsupported setting "${section}.${key}"`);
      const stored = toStored(entry, value);
      if (!stored.ok) throw new Error(`vscodeShim: invalid value for "${section}.${key}"`);
      await stateStore.update(entry.storeKey, stored.value);
    },
  }),

  /** Fired for every registry-mapped key the Settings page (or menu) changes. */
  onDidChangeConfiguration: (
    cb: (e: { affectsConfiguration(section: string): boolean }) => void
  ): Disposable =>
    stateStore.onDidChange((storeKey) => {
      const ids = registry()
        .filter((e) => e.vscode && e.storeKey === storeKey)
        .map((e) => `${e.vscode!.section}.${e.vscode!.key}`);
      if (ids.length === 0) return;
      cb({
        affectsConfiguration: (s: string) => ids.some((id) => id === s || id.startsWith(`${s}.`)),
      });
    }),

  openTextDocument: async (
    pathOrUri: string | Uri | { language?: string; content: string }
  ): Promise<TextDocument> => {
    if (typeof pathOrUri === "object" && !(pathOrUri instanceof Uri)) {
      // meshExport's fidelity report uses VS Code's in-memory document form.
      // KKSS's editor opens paths, so stage the generated content in the OS
      // temp area and route it through the same editor as every other report.
      const extension = pathOrUri.language === "json" ? ".json" : pathOrUri.language === "python" ? ".py" : ".txt";
      const directory = nodePath.join(app.getPath("temp"), "kkss-generated-documents");
      await fs.promises.mkdir(directory, { recursive: true });
      const file = nodePath.join(directory, `document-${randomUUID()}${extension}`);
      await fs.promises.writeFile(file, pathOrUri.content, "utf8");
      return new TextDocument(Uri.file(file));
    }
    return new TextDocument(typeof pathOrUri === "string" ? Uri.file(pathOrUri) : pathOrUri);
  },

  /**
   * mesh 3.18.0's CustomEditorProvider save path: `dispatchSave()` and the
   * File-menu's `menuSave` branch both call `void vscode.workspace.save(uri)`
   * instead of writing the mesh directly, because only VS Code (here: this
   * hook) can clear the dirty marker it set. `saveMesh` throws on a real
   * refusal (the auto-save gate, or nothing written); that becomes a toast
   * here rather than an unhandled rejection, since every call site `void`s
   * this promise the same way it would a fire-and-forget VS Code command.
   */
  save: async (uri: Uri): Promise<Uri | undefined> => {
    try {
      await hooks.saveMesh(uri.fsPath);
      return uri;
    } catch (err) {
      toast("error", err instanceof Error ? err.message : String(err));
      return undefined;
    }
  },
};

// ---- env ---------------------------------------------------------------------

export const env = {
  /**
   * The app's own interface language (`en`/`es`), not the OS locale: mesh 5.22
   * reads it for its host-side prompts and `previewHtml`. A getter, since the
   * locale is configured after this module is imported.
   */
  get language(): string {
    return currentLocale();
  },
  /** Identity — KKSS has no Remote-SSH/Codespaces tunnel to resolve through. */
  asExternalUri: async (uri: Uri): Promise<Uri> => uri,
};

// ---- commands -------------------------------------------------------------------

export const commands = {
  executeCommand: async (command: string, ...args: unknown[]): Promise<void> => {
    switch (command) {
      case "vscode.openWith": {
        const uri = args[0] as Uri;
        await hooks.openWith(uri.fsPath, String(args[1] ?? ""), args[2] === ViewColumn.Beside);
        return;
      }
      // RunManager.changed() fires this on every registry mutation to gate the
      // "Kratos Runs" view's `when` clause. KKSS has no such view, so the
      // context key has nothing to drive — but it must not throw on a hot path.
      case "setContext":
        return;
      case "revealInExplorer": {
        const uri = args[0] as Uri;
        shell.showItemInFolder(uri.fsPath);
        return;
      }
      // Since mesh 3.8.0 this is the only path behind PtController.openResults().
      case "kratos.vtk.openLatestResults": {
        const caseDir = String(args[0] ?? "");
        const options = args[1] as { excludeNewest?: boolean } | undefined;
        hooks.openLatestResults(caseDir, options);
        return;
      }
      // mesh 5.15.0's "Preview Material Tables" (ptController's Preview tables
      // button on the Materials form, and the command itself). mesh's host half
      // opens one plot panel per table, so this must not throw.
      case "kratos.materials.previewTables": {
        await hooks.previewMaterialTables(args[0]);
        return;
      }
      // mesh 5.41.0 runs this to clear VS Code's content-change dot when the
      // history returns to the save point. VS Code addresses the active
      // custom editor, so route it to the active mesh tab; the session's
      // marker token makes that particular call a no-op (redo tail kept, file
      // not re-read), while a real File ▸ Revert File still reverts.
      case "workbench.action.files.revert": {
        await hooks.revertMesh();
        return;
      }
      default:
        throw new Error(`vscodeShim: unsupported command "${command}"`);
    }
  },
};
