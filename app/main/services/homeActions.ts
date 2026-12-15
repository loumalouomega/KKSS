/**
 * Home-screen action flows (roadmap item 36 seam from index.ts): the New
 * Simulation wizard, the environment check, the confirmed Kratos solver
 * install, and the recents list assembly. Pure orchestration with every
 * effect injected; index.ts wires dialogs, services and sends.
 */
import * as path from "node:path";
import type { HomeToWebview } from "../ipc";
import { toolResultText } from "./ipcDispatch";

/** Effects of the New Simulation wizard, injected. */
export interface WizardStartDeps {
  extractExample: (id: string) => Promise<string | undefined>;
  pickOwnGeometry: () => Promise<string | undefined>;
  createStudy: (source: string, name: string) => Promise<{ isError?: boolean; content: Array<{ type: string; text?: string }> }>;
  sendHome: (message: HomeToWebview) => void;
  pushWorkflows: () => Promise<void>;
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
  args: { kind: "example" | "own"; id: string | undefined },
): Promise<void> {
  try {
    let source: string | undefined;
    if (args.kind === "example") {
      if (typeof args.id !== "string") return void deps.sendHome({ type: "wizardDone" });
      source = await deps.extractExample(args.id);
    } else {
      source = await deps.pickOwnGeometry();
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
