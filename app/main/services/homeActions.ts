/**
 * Home-screen action flows (roadmap item 36 seam from index.ts): the New
 * Simulation wizard, the environment check, the confirmed Kratos solver
 * install, and the recents list assembly. Pure orchestration with every
 * effect injected; index.ts wires dialogs, services and sends.
 */
import * as path from "node:path";
import type { HomeToWebview, RecoveryInfo } from "../ipc";
import { toolResultText } from "./ipcDispatch";
import { classifyRestore, type ListedRecovery, type SourceStat } from "./recoveryCore";
import { abbreviateHome, rootLabel } from "./projectRootCore";

/** Effects of the New Simulation wizard, injected. */
export interface WizardStartDeps {
  extractExample: (id: string) => Promise<string | undefined>;
  pickOwnGeometry: () => Promise<string | undefined>;
  createStudy: (source: string, name: string) => Promise<{ isError?: boolean; content: Array<{ type: string; text?: string }> }>;
  sendHome: (message: HomeToWebview) => void;
  pushWorkflows: () => Promise<void>;
  /** CAD-intent family proposal for an own-geometry pick (Part roles →
   *  structural/fluid with its basis). Absent: no suggestion round-trip. */
  suggestFamily?: (source: string) => Promise<{ family: string; basis: { part: string; role: string }[] } | undefined>;
  /** Hold a picked own-geometry path across the suggestion confirm under an
   *  opaque token, instead of echoing the path through the renderer. */
  rememberOwnPick?: (source: string) => string;
  takeOwnPick?: (token: string) => string | undefined;
}

/**
 * New Simulation wizard (extracted from index.ts's wizardStart): put the
 * geometry in place (an example extracted into a picked folder; "own" via
 * file picker), create the study through the same app__study_create Home's
 * New study uses, report back. Opens nothing, records no recents; every
 * decline still answers wizardDone so the wizard UI resets.
 */
export async function runWizardStart(
  deps: WizardStartDeps,
  args: { kind: "example" | "own" | "ownConfirm"; id: string | undefined; token?: string },
): Promise<void> {
  try {
    let source: string | undefined;
    if (args.kind === "example") {
      if (typeof args.id !== "string") return void deps.sendHome({ type: "wizardDone" });
      source = await deps.extractExample(args.id);
    } else if (args.kind === "ownConfirm") {
      // Second phase of the own-geometry suggestion: the path held under the
      // token minted at pick time (single-use; a reload loses it and the
      // wizard simply answers wizardDone, leaving the user to start again).
      source = args.token ? deps.takeOwnPick?.(args.token) : undefined;
    } else {
      source = await deps.pickOwnGeometry();
      if (source && deps.suggestFamily && deps.rememberOwnPick) {
        const suggestion = await deps.suggestFamily(source).catch(() => undefined);
        if (suggestion) {
          deps.sendHome({ type: "wizardSuggestion", token: deps.rememberOwnPick(source), family: suggestion.family, basis: suggestion.basis });
          return;
        }
      }
    }
    if (!source) return void deps.sendHome({ type: "wizardDone" });
    const result = await deps.createStudy(source, path.basename(source, path.extname(source)));
    const value = toolResultText(result.content);
    if (result.isError) { deps.sendHome({ type: "workflowError", message: value }); return; }
    let studyId: string | undefined;
    try { studyId = (JSON.parse(value) as { id?: string }).id; } catch { /* the push below still shows the new study */ }
    await deps.pushWorkflows();
    deps.sendHome({ type: "wizardDone", studyId });
  } catch (error) {
    deps.sendHome({ type: "workflowError", message: String(error) });
  }
}

/** Effects of the environment check, injected. */
export interface CheckEnvironmentDeps {
  goHome: () => void;
  sendHome: (message: HomeToWebview) => void;
  environment: () => Promise<unknown>;
  requestCapabilityRefresh: (force: boolean) => void;
}

/**
 * Home ▸ Check simulation environment (extracted from index.ts): jump
 * Home, busy on, report (or the error), capability refresh requested on
 * success, busy off in finally either way.
 */
export async function runCheckSimulationEnvironment(deps: CheckEnvironmentDeps): Promise<void> {
  deps.goHome();
  deps.sendHome({ type: "workflowBusy", busy: true });
  try {
    deps.sendHome({ type: "environmentReport", value: await deps.environment() });
    deps.requestCapabilityRefresh(true);
  } catch (error) {
    deps.sendHome({ type: "workflowError", message: String(error) });
  } finally {
    deps.sendHome({ type: "workflowBusy", busy: false });
  }
}

/** Effects of the confirmed Kratos solver install, injected. */
export interface InstallKratosSolverDeps {
  alreadyRunning: () => boolean;
  toastAlreadyRunning: () => void;
  confirmInstall: () => Promise<boolean>;
  newAbortController: () => AbortController;
  setRunning: (abort: AbortController | undefined) => void;
  progressToast: () => { onCancel: (run: () => void) => void; done: () => void };
  findUv: (signal: AbortSignal) => Promise<string | undefined>;
  uvMissingText: () => string;
  install: (uv: string, signal: AbortSignal) => Promise<{ python: string; directory: string; note: string }>;
  currentPythonPath: () => string | undefined;
  confirmAdopt: (current: string, python: string) => Promise<boolean>;
  adoptPython: (python: string) => Promise<void>;
  toastReady: (adopt: boolean, directory: string, note: string) => void;
  toastFailure: (aborted: boolean, message: string) => void;
  refreshEnvironment: () => Promise<void>;
}

/**
 * Home ▸ Install Kratos solver… (extracted from index.ts's
 * installKratosSolver): user-initiated and confirmed; touches no PATH or
 * profile; sets kratos.pythonPath only after the install verified, and
 * only with the user's say-so when another interpreter was already
 * configured. A second invocation while running just says so.
 */
export async function runInstallKratosSolver(deps: InstallKratosSolverDeps): Promise<void> {
  if (deps.alreadyRunning()) { deps.toastAlreadyRunning(); return; }
  if (!(await deps.confirmInstall())) return;
  const abort = deps.newAbortController();
  deps.setRunning(abort);
  const progress = deps.progressToast();
  progress.onCancel(() => abort.abort());
  try {
    const uv = await deps.findUv(abort.signal);
    if (!uv) throw new Error(deps.uvMissingText());
    const result = await deps.install(uv, abort.signal);
    const current = deps.currentPythonPath();
    let adopt = true;
    if (current && current !== result.python) {
      adopt = await deps.confirmAdopt(current, result.python);
    }
    if (adopt) await deps.adoptPython(result.python);
    deps.toastReady(adopt, result.directory, result.note);
    await deps.refreshEnvironment();
  } catch (error) {
    deps.toastFailure(abort.signal.aborted, abort.signal.aborted ? "" : (error as Error).message);
  } finally {
    progress.done();
    deps.setRunning(undefined);
  }
}

/** One recents entry as Home renders it (label/description pre-formatted main-side). */
export interface HomeRecentEntry {
  path: string;
  mode: "cad" | "mesh";
  label: string;
  description: string;
}

/**
 * The Home recents list assembly (extracted from index.ts's pushRecents):
 * capped, with label/description formatted here because the renderer
 * bundle cannot import node:path — a cloud entry shows its provider and
 * folder instead of a staging path; a local entry describes itself within
 * the project root (or home).
 */
export function homeRecentEntries(
  entries: readonly { path: string; mode: "cad" | "mesh"; cloud?: { name: string; provider: string; folder?: string } }[],
  deps: {
    limit: number;
    labelOf: (entry: { path: string; cloud?: { name: string } }) => string;
    descriptionOf: (entry: { path: string; cloud?: { provider: string; folder?: string } }) => string;
  },
): HomeRecentEntry[] {
  return entries.slice(0, deps.limit).map((entry) => ({
    path: entry.path,
    mode: entry.mode,
    label: entry.cloud ? entry.cloud.name : deps.labelOf(entry),
    description: deps.descriptionOf(entry),
  }));
}

/** The opaque Home-facing key for one listed recovery entry (re-validated on every action). */
export function recoveryKeyOf(item: ListedRecovery): string {
  return `${path.basename(item.directory)}/${item.entry.id}`;
}

/** One listed entry as Home renders it, verdict classified against the live source stat. */
export function recoveryInfoOf(item: ListedRecovery, stat: SourceStat | null): RecoveryInfo {
  const { entry } = item;
  return {
    key: recoveryKeyOf(item),
    kind: entry.kind,
    name: entry.originalPath ? path.basename(entry.originalPath) : "",
    path: entry.originalPath,
    savedAt: entry.savedAt,
    ...(entry.task ? { task: entry.task } : {}),
    verdict: classifyRestore(entry, stat),
  };
}

/** Effects of pushing/discarding recovery listings, injected. */
export interface PushRecoveryDeps {
  hasRecovery: () => boolean;
  hasMain: () => boolean;
  list: () => Promise<ListedRecovery[]>;
  clearListed: () => void;
  rememberListed: (key: string, item: ListedRecovery) => void;
  statOf: (path: string) => Promise<SourceStat | null>;
  sendHome: (message: HomeToWebview) => void;
}

/**
 * Offer interrupted-session entries on Home (extracted from index.ts's
 * pushRecovery): nothing is applied — an entry stays until the user
 * restores or discards it, so declining today does not cost the work
 * tomorrow. Keys are opaque and re-validated on every action.
 */
export async function runPushRecovery(deps: PushRecoveryDeps): Promise<void> {
  if (!deps.hasRecovery() || !deps.hasMain()) return;
  const listed = await deps.list();
  deps.clearListed();
  const entries: RecoveryInfo[] = [];
  for (const item of listed) {
    deps.rememberListed(recoveryKeyOf(item), item);
    const stat = item.entry.originalPath ? await deps.statOf(item.entry.originalPath) : null;
    entries.push(recoveryInfoOf(item, stat));
  }
  deps.sendHome({ type: "recovery", entries });
}

/** Effects of restoring one recovery entry, injected. */
export interface RestoreRecoveryDeps {
  listed: (key: string) => ListedRecovery | undefined;
  hasRecovery: () => boolean;
  hasMain: () => boolean;
  statOf: (path: string) => Promise<SourceStat | null>;
  toastChanged: (name: string) => void;
  recipeFileOf: (item: ListedRecovery) => string | undefined;
  recipeExists: (path: string) => boolean;
  toastMissingRecipe: () => void;
  openRecoveredMesh: (path: string, recipe: string, done: () => void) => void;
  focusMeshScreen: () => void;
  editorAvailable: () => boolean;
  editorDirty: () => boolean;
  toastEditorBusy: () => void;
  openRecoveredEditor: (path: string | null, content: string) => void;
  settleOnClose: (item: ListedRecovery) => void;
  checkpointEditor: () => Promise<boolean>;
  discardAndRepush: (item: ListedRecovery) => void;
}

/**
 * Restore into new work, then discard the entry only once an equivalent
 * live checkpoint exists (extracted from index.ts's restoreRecovery):
 * a source that changed since the checkpoint refuses with its name;
 * a mesh without its saved operations refuses; a dirty editor refuses.
 */
export async function runRestoreRecovery(deps: RestoreRecoveryDeps, key: string): Promise<void> {
  const item = deps.listed(key);
  if (!item || !deps.hasRecovery() || !deps.hasMain()) return;
  const { entry } = item;
  const stat = entry.originalPath ? await deps.statOf(entry.originalPath) : null;
  if (classifyRestore(entry, stat) !== "restorable") {
    deps.toastChanged(entry.originalPath ? path.basename(entry.originalPath) : "");
    return;
  }
  const done = (): void => { deps.discardAndRepush(item); };
  if (entry.kind === "mesh") {
    const recipe = deps.recipeFileOf(item);
    if (!recipe || !deps.recipeExists(recipe)) { deps.toastMissingRecipe(); return; }
    deps.openRecoveredMesh(entry.originalPath as string, recipe, done);
    deps.focusMeshScreen();
    return;
  }
  if (!deps.editorAvailable()) return;
  if (deps.editorDirty()) { deps.toastEditorBusy(); return; }
  deps.openRecoveredEditor(entry.originalPath, entry.content);
  deps.settleOnClose(item);
  void deps.checkpointEditor().then((ok) => { if (ok) done(); });
}

/** The project-root payload both the shell chip and Home show (explicit root only, ever). */
export interface ProjectRootPayload {
  type: "projectRoot";
  path: string | null;
  label: string | null;
  display: string | null;
}

/**
 * The explicit-root payload (extracted from index.ts's pushProjectRoot):
 * only an explicit root is ever shown — an inferred one would change as
 * the user switched tabs and would bake a developer's absolute path
 * into the committed docs screenshots.
 */
export function projectRootPayloadOf(root: string | undefined, homeDir: string): ProjectRootPayload {
  return {
    type: "projectRoot",
    path: root ?? null,
    label: root ? rootLabel(root) : null,
    display: root ? abbreviateHome(root, homeDir) : null,
  };
}

/** Effects of choosing a project root, injected. */
export interface ChooseProjectRootDeps {
  pickFolder: () => Promise<string | undefined>;
  setRoot: (path: string) => void;
  terminalVisible: () => boolean;
  toastNextShell: () => void;
}

/**
 * File ▸ Open Folder… / the toolbar chip / Home's Change (extracted from
 * index.ts's chooseProjectRoot): pick, set, re-push. The pty reads its
 * cwd once at spawn and cannot be redirected, so when the terminal is
 * showing the root change toasts what actually happens instead of
 * looking ignored.
 */
export async function runChooseProjectRoot(deps: ChooseProjectRootDeps): Promise<void> {
  const picked = await deps.pickFolder();
  if (!picked) return;
  // setRoot re-pushes the chip/Home payload through the root store's own
  // change subscription (index.ts), so no explicit push here.
  deps.setRoot(picked);
  if (deps.terminalVisible()) {
    deps.toastNextShell();
  }
}
