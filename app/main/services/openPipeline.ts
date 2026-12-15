/**
 * The open-file pipeline decisions (roadmap item 36 seam from index.ts):
 * mode resolution + unsupported reporting + large-file confirmation →
 * focused-tab replacement through the document replacement queue, and the
 * dirty-tab discard confirmation. Pure orchestration with every effect
 * injected; index.ts wires the real router, dialogs, hosts and queue.
 * The queue itself lives in `documentReplacement.ts`.
 */
import * as path from "node:path";
import { unsupportedSuffix } from "../router";

export type OpenMode = "cad" | "mesh";

/** The host surface the pipeline reads (CadHost/MeshHost structurally). */
export interface OpenFileHostLike {
  currentFile?: string;
}

export interface RunOpenFileDeps<H extends OpenFileHostLike> {
  hasMain: () => boolean;
  modeFor: (resolved: string) => OpenMode | undefined;
  reportUnsupported: (resolved: string) => void;
  confirmLarge: (resolved: string, mode: OpenMode) => Promise<boolean>;
  activeTab: (mode: OpenMode) => { tabId: string; host: H } | undefined;
  markPending: (host: H) => void;
  unmarkPending: (host: H) => void;
  isWindowAlive: () => boolean;
  hostStillCurrent: (mode: OpenMode, tabId: string, host: H) => boolean;
  hostFile: (host: H) => string | undefined;
  activeTabMatches: (mode: OpenMode, tabId: string) => boolean;
  replaceDocument: (
    canRun: () => boolean,
    confirm: () => Promise<boolean>,
    run: () => void,
  ) => Promise<boolean>;
  confirmDiscard: (host: H) => Promise<boolean>;
  beginOpen: (resolved: string) => void;
  openPath: (host: H, resolved: string) => void;
  trackIfStaged: (resolved: string) => void;
  untrackPath: (previous: string) => void;
  isOpenAnywhere: (file: string) => boolean;
  recordRecent: (resolved: string, mode: OpenMode) => void;
  logOpened: (mode: OpenMode, name: string) => void;
  focusTab: (mode: OpenMode, tabId: string) => void;
  setScreen: (mode: OpenMode) => void;
  syncSharedLayers: (resolved: string) => void;
  toastError: (message: string) => void;
}

/**
 * Open a file in the mode the router picks (active mode wins on overlap),
 * replacing the focused tab's document — "+ New Tab" is the explicit way
 * to open a second document instead. External launches reserve their own
 * tab (canRun ignores focus); user opens must still own the focused tab
 * when the queued replacement finally runs. Cancellation never records a
 * recent. Returns whether the file was opened.
 */
export async function runOpenFile<H extends OpenFileHostLike>(
  deps: RunOpenFileDeps<H>,
  args: { fsPath: string; forcedMode?: OpenMode; external?: boolean },
): Promise<boolean> {
  if (!deps.hasMain()) return false;
  const resolved = path.resolve(args.fsPath);
  const mode = args.forcedMode ?? deps.modeFor(resolved);
  if (!mode) {
    deps.reportUnsupported(resolved);
    return false;
  }
  if (!(await deps.confirmLarge(resolved, mode))) return false;
  const active = deps.activeTab(mode);
  if (!active) return false;
  const { tabId, host } = active;
  const previous = deps.hostFile(host);
  deps.markPending(host);
  const external = args.external ?? false;
  return deps.replaceDocument(
    () => deps.hasMain() && deps.isWindowAlive() && deps.hostStillCurrent(mode, tabId, host)
      && deps.hostFile(host) === previous && (external || deps.activeTabMatches(mode, tabId)),
    () => deps.confirmDiscard(host),
    () => {
      deps.beginOpen(resolved);
      deps.openPath(host, resolved);
      deps.trackIfStaged(resolved);
      if (previous && !deps.isOpenAnywhere(previous)) deps.untrackPath(previous);
      // The sole user-open recents choke point; cancellation never records a file.
      deps.recordRecent(resolved, mode);
      deps.logOpened(mode, path.basename(resolved));
      deps.focusTab(mode, tabId);
      deps.setScreen(mode);
      deps.syncSharedLayers(resolved);
    },
  ).catch((error: unknown) => {
    deps.toastError(error instanceof Error ? error.message : String(error));
    return false;
  }).finally(() => deps.unmarkPending(host));
}

/** The discard dialog's already-translated strings (the caller owns i18n). */
export interface DiscardTabTexts {
  saveChanges: string;
  detail: string | undefined;
  save: string;
  dontSave: string;
  cancel: string;
  thisDocument: string;
}

export interface ConfirmDiscardTabDeps<H extends OpenFileHostLike> {
  hasMain: () => boolean;
  isDirty: (host: H) => boolean;
  isCad: (host: H) => boolean;
  texts: () => DiscardTabTexts;
  showDialog: (args: { message: string; detail?: string; buttons: [string, string, string] }) => Promise<number>;
  flushSidecars: (host: H) => Promise<void>;
  saveDocument: (host: H) => Promise<boolean | void>;
  toastError: (message: string) => void;
}

/**
 * The dirty-tab discard confirmation: a clean tab (or no window) proceeds
 * silently. Cancel keeps the tab; Don't Save on a CAD tab flushes its
 * sidecars first (disposing would clear the autosave timers and lose a
 * not-yet-debounced edit); Save resolves false when the user declines the
 * in-place confirmation or the write fails (tab stays open, still dirty).
 */
export async function runConfirmDiscardTab<H extends OpenFileHostLike>(
  deps: ConfirmDiscardTabDeps<H>,
  host: H,
): Promise<boolean> {
  if (!deps.hasMain() || !deps.isDirty(host)) return true;
  const texts = deps.texts();
  const name = host.currentFile ? path.basename(host.currentFile) : texts.thisDocument;
  const response = await deps.showDialog({
    message: texts.saveChanges.replace("{0}", () => name),
    detail: deps.isCad(host) ? texts.detail?.replace("{0}", () => name) : undefined,
    buttons: [texts.save, texts.dontSave, texts.cancel],
  });
  if (response === 2) return false;
  // "Your edits are kept beside the file either way" has to be true the moment
  // the dialog is answered, not 500 ms later: disposing a CAD tab clears its
  // autosave timers, so flush them before Don't Save lets the tab go.
  if (response === 1 && deps.isCad(host)) await deps.flushSidecars(host);
  if (response === 0) {
    try {
      // CadHost resolves false when the user declined the in-place
      // confirmation; MeshHost has no such second prompt and resolves void.
      if ((await deps.saveDocument(host)) === false) return false;
    } catch (err) {
      deps.toastError(err instanceof Error ? err.message : String(err));
      return false; // the write failed — keep the tab open, still dirty
    }
  }
  return true;
}

/** Effects of the unsupported-file warning, injected (texts stay caller-side for i18n). */
export interface ReportUnsupportedDeps {
  toastWarning: (text: string, actionLabel: string, run: () => void) => void;
  texts: () => {
    withSuffix: (name: string, suffix: string) => string;
    noExtension: (name: string) => string;
    alsoSkipped: (count: number) => string;
    supportedFormats: string;
  };
  openFormatsGuide: () => void;
}

/**
 * Warn about unopenable launch files (extracted from index.ts's
 * reportUnsupported): name the first file and its longest-suffix
 * extension (never the last dot), count the rest as skipped, and offer
 * the Supported formats guide. An existing file only — missing paths
 * never reach here.
 */
export function runReportUnsupported(deps: ReportUnsupportedDeps, files: readonly (string | undefined)[]): void {
  const named = files.filter((file): file is string => !!file);
  if (!named.length) return;
  const name = path.basename(named[0]);
  const suffix = unsupportedSuffix(named[0]);
  const texts = deps.texts();
  let text = suffix ? texts.withSuffix(name, suffix) : texts.noExtension(name);
  if (named.length > 1) text += " " + texts.alsoSkipped(named.length - 1);
  deps.toastWarning(text, texts.supportedFormats, () => deps.openFormatsGuide());
}
