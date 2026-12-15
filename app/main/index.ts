import { documentReplacementQueue } from "./services/documentReplacement";
import { printHtmlToPdf } from "./services/staticReport";
import { configureLocale } from "./services/locale";
import { t, translate } from "../shared/i18n";
import { beginOpen, configurePerformance } from "./services/performance";
/** KKSS Electron main entry. */
import { app, clipboard, dialog, ipcMain, Menu, screen, shell } from "electron";
import * as fsSync from "node:fs";
import * as path from "node:path";
import { homedir, tmpdir, totalmem } from "node:os";
import { managedConfig } from "./services/managedConfig";
import { startHeadlessControl, prepareHeadlessShutdown } from "./services/headless";
import { randomUUID } from "node:crypto";
import { registerSchemes, installProtocolHandlers } from "./protocol";
import { createMainWindow, MainWindow, DEFAULT_WINDOW_TITLE, DEFAULT_ZOOM, ZOOM_PRESETS, ViewCrash, ViewRef } from "./windows";
import { eventLog, installConsoleCapture } from "./services/eventLog";
import { installWebGuard } from "./services/webGuard";
import { startLocalCrashDumps } from "./services/crashDumps";
import { UnresponsiveGuard, type UnresponsiveAnswer } from "./unresponsiveGuard";
import { CadHost } from "./cadHost";
import { MeshHost, createMeshExtensionContext } from "./mesh/meshHost";
import { rendererAssetsPresent } from "./mesh/rendererPage";
import { FlowgraphController } from "../../mesh/src/flowgraphController";
import { RunManager } from "../../mesh/src/runManager";
import { RecentMeshStore } from "../../mesh/src/recentMeshes";
import { installMenu } from "./menu";
import type { EditMenuHistoryState } from "./services/editMenu";
import { editSurface, type ScreenState } from "./services/editSurface";
import { modeForFile, modeForViewType, unsupportedSuffix } from "./router";
import { DOCS_URL } from "./urls";
import { osNotify } from "./services/osNotify";
import { attachUpdateReadyHandler } from "./services/updates";
import { conflictNotice, crashNotice, jobNotice, planNotice, unreadWarnings, updateReadyNotice } from "./services/osNotifyCore";
import { ExampleQueue, exampleFromUrl, launchExamples } from "./exampleLaunch";
import { EXAMPLES, isExampleId } from "./services/examplesCore";
import { showPalette } from "./services/palette";
import { LaunchQueue, launchFiles, localLaunchFile, unsupportedLaunchFile, unsupportedLaunchFiles } from "./launch";
import { showOpenDialog, hasActiveDialog } from "./services/dialogs";
import { SessionJournal } from "./services/sessionJournal";
import { openExample, extractExample, freshExampleRoot } from "./services/examples";
import { nextStepContext, type NextStepContext } from "./services/workflows/checklist";
import { exportDiagnostics } from "./services/diagnostics";
import { exportProjectArchive, importProjectArchive } from "./services/projectArchiveUi";
import { helpPath, modePanelFor, panelHelpPath, type HelpContext } from "./services/helpMap";
import { showManual } from "./services/manual";
import { configurePicker } from "./services/quickPick";
import { configureAbout, showAbout } from "./services/about";
import { configureShortcutsWindow } from "./services/shortcutsWindow";
import { cadViewerRows } from "./services/viewerShortcuts";
import { runQuitTeardown, shouldHoldQuit } from "./services/quitTeardown";
import { parseKeybindings, type KeybindingProblem } from "./services/keybindingsCore";
import { configureLicense } from "./services/license";
import { configureWhatsNew, checkForNewVersion } from "./services/whatsNew";
import { configureAppearance, windowBackground } from "./services/appearance";
import { configureSettings, refreshSettingsRows, showSettings } from "./services/settings/settingsWindow";
import { effective, entryById, registry } from "./services/settings/registry";
import { isOversizedOpen, sizeMbLabel } from "./services/largeFileGuard";
import { parseHeaderCounts, estimateHeaderBytes, headerBudgetBytes } from "./services/headerEstimate";
import { TerminalService } from "./services/terminal";
import { OutputPanel } from "./services/outputPanel";
import { outputTools } from "./services/chat/outputTools";
import { logMessage, messageLog, progress as progressRegistry } from "./services/outputBus";
import { EditorService } from "./services/editor";
import { ChatService } from "./services/chat/chatService";
import { JobsService } from "./services/jobs";
import { StudyPanelService } from "./services/studyPanel";
import { ProjectPanelService } from "./services/projectPanel";
import { ProjectWatchService } from "./services/projectWatch";
import { planDocumentFiles, planDocumentRename } from "./services/projectPanelPlan";
import { SolverRuntimeInstaller } from "./services/workflows/solverRuntime";
import { buildStudyPanel } from "./services/studyPanelCore";
import { McpHub, waitForServers } from "./services/chat/mcpHub";
import { UserServerStore } from "./services/chat/userServerStore";
import { AssistantDefsStore } from "./services/chat/assistantDefsStore";
import { HookEngine } from "./services/chat/hooksStore";
import { getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import { WorkflowService } from "./services/workflows/service";
import { syncQueueProgress } from "./services/workflows/runOutputCore";
import { manualLaunchAvailability, resolveThreads } from "./services/workflows/environment";
import { registerAppTools, callAppTool } from "./services/chat/appTools";
import { KratosRuntime } from "./services/chat/kratosRuntime";
import { kratosEnvDelta, kratosRemoteHost, schedulerConfig } from "./services/settings/kratosEnv";
import { spawnSsh } from "./services/cloud/providers/ssh";
import { closeSshControlPaths, sshControlPath, sshControlStatus } from "./services/sshControl";
import { meshRunsOf, queueRunsOf } from "./services/jobsMergeCore";
import { defaultPythonPath } from "../../mesh/src/problemtype/kratosEnv";
import { buildIssueDraft, issueUrl } from "../../cad/src/issueDraft";
import { getSecret, setSecret } from "./services/chat/secrets";
import { MetaMcpServer, META_SERVER_KEYS, DEFAULT_META_SERVER_PORT } from "./services/metaServer/metaServer";
import { META_ACCESS_MIGRATED_KEY, metaAccessMigration, normalizeAllowedWrites, readMetaAccess } from "./services/metaServer/accessPolicy";
import { configureNotifications, handleToastButton, persistentToast, progressToast, toast, type ToastAction } from "./services/notifications";
import { DocumentWatcher } from "./services/documentWatcher";
import { stateStore } from "./services/stateStore";
import { recentFiles } from "./services/recentFiles";
import { CloudService } from "./services/cloud/cloudService";
import { CloudError, PROVIDER_LABELS, type CloudRef, type ProviderId } from "./services/cloud/cloudCore";
import { fillCloudTabs, type PendingCloudTab, type DownloadResult } from "./services/cloudRestore";
import type { SessionCloudRef } from "./services/sessionCore";
import { configureProjectRoot, projectRoot } from "./services/projectRoot";
import { abbreviateHome, describeWithin, rootLabel } from "./services/projectRootCore";
import {
  loadSession,
  restoreEnabled,
  saveSession,
  sessionPaths,
  storedSessionPanels,
  storedSessionWindow,
} from "./services/session";
import { captureSession, resolveWindowBounds } from "./services/sessionCore";
import { HOME_RECENT_LIMIT } from "./services/recentFilesCore";
import { recentDescription, recentLabel } from "../../mesh/src/recentMeshesCore";
import { __configureVscodeShim } from "./vscodeShim";
import { openMesh } from "../../mesh/src/meshExport";
import { previewMaterialTables } from "../../mesh/src/materialsPreview";
import { latestResultFile } from "../../mesh/src/problemtype/runCore";
import { lastStageOutputFolder } from "../../mesh/src/problemtype/outputDiscovery";
import { groupVtkFiles, findGroupForFile } from "../../mesh/src/parser/vtkFileGroup";
import { TIMELINE_EXTENSIONS, meshExtname } from "../../mesh/src/parser/meshFormats";
import { syncFilePair } from "./services/layerSync";
import type { HomeToHost, HomeToWebview, Mode, RecoveryInfo, Screen, ShellTabInfo, ShellToHost, TabsToHost, TabsToWebview } from "./ipc";
import { RecoveryService } from "./services/recovery";
import { classifyRestore } from "./services/recoveryCore";
import type { ListedRecovery } from "./services/recoveryCore";
import { configureChildEnv, externalProcessEnv } from "./services/childEnv";
import { parseHeadlessCli } from "./headless/studyRunCore";
import { runHeadlessStudyCli } from "./headless/studyRunCli";
import { runHeadlessPlanCli } from "./headless/studyPlanCli";
import { runHeadlessEnqueueCli } from "./headless/studyEnqueueCli";
import { runHeadlessReplayCli } from "./headless/studyReplayCli";

// Must happen before app is ready.
registerSchemes();
managedConfig(); // Validate operator configuration before opening any documents.

/**
 * Single-instance lock. A second launch must hand its file to the running app
 * and exit, never become a second app: two instances share one
 * userData/state.json, and because that store rewrites the file whole, the
 * loser's first settings write would silently discard everything the winner
 * had changed — including the safeStorage-encrypted API key and the MCP
 * meta-server's bearer token, which live in that same file.
 *
 * KKSS_ALLOW_MULTIPLE_INSTANCES=1 opts out. tools/e2eShared.mjs sets it because
 * the e2e harness relaunches the app many times in a row and SIGKILLs the
 * process tree between runs (a wedged GPU child must not survive); a lock left
 * behind by one of those kills would make every later launch quit on startup
 * and turn both `npm run smoke` and `npm run docs:screenshots` permanently red.
 * Lifecycle acceptance opts back into the real lock in an isolated profile.
 * Every harness profile is separate from the developer's ~/.config/kkss.
 */
/**
 * `kkss --headless study (run|plan|enqueue) …` is a command, not a session: it builds no window,
 * takes no instance lock (it must not forward to or fight a running app) and, with
 * no `--user-data-dir` of its own, uses a throwaway profile so it can never touch the
 * live `state.json`. See headless/studyRunCore.ts.
 */
// Renderer heap ceiling (item 34): mode views hold whole meshes as typed
// arrays, and V8's platform default varies; pin it explicitly (override with
// KKSS_RENDERER_HEAP_MB, 0 leaves the platform default). Recorded in Export
// Diagnostics so a heap-shaped failure can be read off the bundle.
const rendererHeapMb = Number(process.env.KKSS_RENDERER_HEAP_MB ?? 4096);
if (Number.isFinite(rendererHeapMb) && rendererHeapMb > 0) {
  app.commandLine.appendSwitch("js-flags", `--max-old-space-size=${Math.round(rendererHeapMb)}`);
}
const headlessCli = parseHeadlessCli(process.argv);
if (headlessCli && !app.commandLine.hasSwitch("user-data-dir")) {
  app.setPath("userData", fsSync.mkdtempSync(path.join(tmpdir(), "kkss-headless-")));
}
const gotInstanceLock = headlessCli
  ? true
  : process.env.KKSS_ALLOW_MULTIPLE_INSTANCES === "1" || app.requestSingleInstanceLock();
installConsoleCapture();
startLocalCrashDumps(); // after the (possibly throwaway) profile path is final; never uploads
configureChildEnv(app.isPackaged);
if (!gotInstanceLock) {
  // Lands in the e2e harness's captured output, so this failure diagnoses itself.
  console.error("KKSS is already running — handing the file argument to that instance.");
  app.quit();
}

const launchQueue = new LaunchQueue();
launchQueue.enqueue(launchFiles(process.argv, app.isPackaged, process.cwd()));
// `--example <id>` and `kkss://open?example=<id>` take the same single-instance route as a file.
const exampleQueue = new ExampleQueue();
exampleQueue.enqueue(launchExamples(process.argv, app.isPackaged, process.cwd(), path.resolve));
const startupUnsupported = unsupportedLaunchFiles(process.argv, app.isPackaged, process.cwd());

app.on("open-file", (event, value) => {
  event.preventDefault();
  const example = exampleFromUrl(value);
  const file = example ? undefined : localLaunchFile(value, process.cwd());
  if (example) exampleQueue.enqueue([example]);
  else if (file) launchQueue.enqueue([file]);
  else {
    console.warn("Rejected unsupported external open request");
    reportUnsupported(unsupportedLaunchFile(value, process.cwd()));
  }
  focusMainWindow();
});
app.on("open-url", (event, value) => {
  event.preventDefault();
  const example = exampleFromUrl(value);
  const file = example ? undefined : localLaunchFile(value, process.cwd());
  if (example) exampleQueue.enqueue([example]);
  else if (file) launchQueue.enqueue([file]);
  else {
    console.warn("Rejected unsupported external open request");
    reportUnsupported(unsupportedLaunchFile(value, process.cwd()));
  }
  focusMainWindow();
});

app.on("second-instance", (_event, argv, workingDirectory) => {
  focusMainWindow();
  launchQueue.enqueue(launchFiles(argv, app.isPackaged, workingDirectory));
  exampleQueue.enqueue(launchExamples(argv, app.isPackaged, workingDirectory, path.resolve));
  reportUnsupported(...unsupportedLaunchFiles(argv, app.isPackaged, workingDirectory));
});

app.whenReady().then(() => {
  installWebGuard();
  // electron-builder registers this in installed desktop files. Development
  // launches use explicit CLI arguments and must not alter the host desktop's
  // default application during tests.
  if (app.isPackaged) app.setAsDefaultProtocolClient("kkss");
});

/** Brings the existing window forward — a forwarded open must be visible. */
function focusMainWindow(): void {
  if (!main) return;
  if (main.win.isMinimized()) main.win.restore();
  main.win.show();
  main.win.focus();
}

let main: MainWindow | null = null;
// Set after menu dependencies exist; screen changes must refresh enabled flags.
let refreshMenu = (): void => {};
/** One CadHost/MeshHost per open tab, keyed by that tab's id (windows.ts's Tab.id). */
const cadHosts = new Map<string, CadHost>();
const meshHosts = new Map<string, MeshHost>();
const docWatcherTabs = new Map<string, string>();
const docWatcher = new DocumentWatcher({
  onExternalChange: ({ tabId, mode, filePath, kind }) => {
    const host = mode === "cad" ? cadHosts.get(tabId) : meshHosts.get(tabId);
    if (!host) return;
    const reload = () => {
      docWatcher.clearExternalChange(tabId);
      if (mode === "cad") {
        (host as CadHost).reloadFromDisk(kind === "sidecar" ? 0 : undefined);
      } else {
        void (host as MeshHost).dispatchReload();
      }
    };
    if (!host.isDirty()) {
      const autoReloadEntry = entryById("files.autoReloadClean");
      if (autoReloadEntry && effective(autoReloadEntry, stateStore.get("filesAutoReloadClean"))) {
        reload();
        toast("info", t("Reloaded {0} after external change.", { 0: path.basename(filePath) }));
      } else {
        toast("info", t("{0} changed on disk.", { 0: path.basename(filePath) }), {
          label: t("Reload"),
          run: reload,
        });
      }
      return;
    }
    persistentToast(
      "warning",
      t("{0} changed on disk while you have unsaved edits.", { 0: path.basename(filePath) }),
      [
        { label: t("Reload and discard"), run: reload },
        { label: t("Keep mine"), run: () => { docWatcher.clearExternalChange(tabId); } },
      ]
    );
  },
});
/** Shared, ref-counted across every open mesh tab — see meshHost.ts's header. */
let flowgraph: FlowgraphController | null = null;
/** Shared across every open mesh tab — a solve outlives the tab that started
 *  it, so this is one registry for the app, disposed on will-quit. */
let runs: RunManager | null = null;
/** Shared across every open mesh tab (mesh 3.15.0). Backed only by globalState,
 *  so per-tab instances would share the list but each fire their own change
 *  events — one instance is the correct reading. Surfaced as File ▸ Open
 *  Recent, since the activity-bar view upstream reads it from is unreachable. */
let recents: RecentMeshStore | null = null;
let terminal: TerminalService | null = null;
let outputPanel: OutputPanel | null = null;
let editor: EditorService | null = null;
/** Crash-recovery checkpoints (services/recovery.ts). Created in the ready block. */
let recovery: RecoveryService | null = null;
/** What the Home recovery notice currently lists, by the opaque key it was sent. */
const recoveryListed = new Map<string, ListedRecovery>();
let chat: ChatService | null = null;
let mcpHub: McpHub | null = null;
let userServers: UserServerStore | null = null;
let assistantDefs: AssistantDefsStore | null = null;
let hookEngine: HookEngine | null = null;
let jobs: JobsService | null = null;
let studyPanel: StudyPanelService | null = null;
let projectPanel: ProjectPanelService | null = null;
let projectWatch: ProjectWatchService | null = null;
let workflows: WorkflowService | undefined;
let metaServer: MetaMcpServer | null = null;
let cloud: CloudService | null = null;
/** `before-quit` holds the quit open exactly once: for cloud uploads and/or the live shell. */
let quitDrainAttempted = false;

/**
 * True while the close handler could still cancel the quit: a live window with a
 * dirty editor or CAD/mesh tab. Once the window is destroyed no prompt can run,
 * even though Don't Save leaves its edits (so `isDirty()`) in place.
 */
function closeMayPrompt(): boolean {
  if (!main || main.win.isDestroyed()) return false;
  return editor?.isDirty() === true || [...cadHosts.values(), ...meshHosts.values()].some((host) => host.isDirty());
}

function sendShell(message: unknown): void {
  if (!main || main.win.isDestroyed() || main.shell.webContents.isDestroyed()) return;
  main.shell.webContents.send("shell:toWebview", message);
}

/** Posts to the tab-strip overlay view (its own channel, not the shell's). */
function sendTabs(message: TabsToWebview): void {
  if (!main || main.win.isDestroyed() || main.tabStrip.webContents.isDestroyed()) return;
  main.tabStrip.webContents.send("tabs:toWebview", message);
}

/** Last measured tab-strip content width (CSS px) — seeded into every viewer
 *  page load via initialState and pushed live on every tabsWidth report. */
let lastTabsWidthCss = 0;

/** Forwards the strip width to the focused mode's webview menubar clearance. */
function pushTabsWidth(): void {
  const mode = main?.mode();
  if (mode === "cad") activeCadHost()?.setTabsWidth(lastTabsWidthCss);
  else if (mode === "mesh") activeMeshHost()?.setTabsWidth(lastTabsWidthCss);
}

function sendHome(message: HomeToWebview): void {
  if (!main || main.win.isDestroyed() || main.home.webContents.isDestroyed()) return;
  main.home.webContents.send("home:toWebview", message);
}

/** The active study's next checklist step for the chat's (synchronous) context suffix; refreshed with every workflow push. */
let activeNextStep: NextStepContext | undefined;

/** Queue tasks that are dispatching or running show on the Output panel's Progress tab; their outcome is a message. */
const trackedQueueTasks = new Set<string>();
let previousTaskStates = new Map<string, string>();
const osNotifyDeps = {
  enabled: () => stateStore.get<boolean>("osNotifications", true) ?? true,
  focused: () => main?.win.isFocused() ?? false,
  focus: () => focusMainWindow(),
};
// A downloaded update is worth one OS notice; its click opens About KKSS,
// where the Install button already lives.
attachUpdateReadyHandler((version) => {
  osNotify({ ...updateReadyNotice(version), show: () => showAbout() }, osNotifyDeps);
});
function mirrorQueueProgress(snapshot: unknown): void {
  syncQueueProgress(
    progressRegistry,
    trackedQueueTasks,
    snapshot,
    (taskId) => { void callAppTool("app__queue_cancel", { taskId }).then(() => pushWorkflows()).catch((err) => logMessage("error", "queue", String(err))); },
    logMessage,
  );
  const project = (snapshot as { project?: { queue?: { tasks?: Array<{ id: string; studyId: string; kind: string; state: string; error?: string }> } } | null })?.project;
  const tasks = project?.queue?.tasks ?? [];
  const notice = planNotice(previousTaskStates, tasks);
  previousTaskStates = new Map(tasks.map(t => [t.id, t.state]));
  if (notice) osNotify(notice, osNotifyDeps);
}

async function pushWorkflows(): Promise<void> {
  let snapshot: unknown;
  try { snapshot = await workflows?.snapshot(); sendHome({ type: "workflowState", value: snapshot }); mirrorQueueProgress(snapshot); void jobs?.refreshRuns(); }
  catch (error) { sendHome({ type: "workflowError", message: String(error) }); }
  let checklist: Awaited<ReturnType<NonNullable<typeof workflows>["activeNextStep"]>> = null;
  try {
    checklist = (await workflows?.activeNextStep()) ?? null;
    activeNextStep = checklist ? nextStepContext(checklist) : undefined;
    sendHome({ type: "nextStep", value: checklist });
  } catch { activeNextStep = undefined; }
  // The study panel mirrors the same snapshot, so a reopened panel is never stale.
  studyPanel?.update(buildStudyPanel(snapshot, checklist));
}

/**
 * New Simulation wizard: put the geometry in place (an example is extracted into
 * a folder the user picks; "own" is a file picker), create a study on it through
 * the same `app__study_create` Home's New study uses (project-relative reference
 * rules live in the service), and report back. Opens nothing and records no recents.
 */
async function wizardStart(kind: "example" | "own", id: string | undefined): Promise<void> {
  try {
    let source: string | undefined;
    if (kind === "example") {
      if (typeof id !== "string") return void sendHome({ type: "wizardDone" });
      source = await extractExample(id, __dirname);
    } else {
      source = (await showOpenDialog({ title: translate("Choose the geometry for the new simulation"), openLabel: translate("Use this geometry") }))?.[0];
    }
    if (!source) return void sendHome({ type: "wizardDone" });
    const result = await callAppTool("app__study_create", { source, name: path.basename(source, path.extname(source)) });
    const value = result.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    if (result.isError) { sendHome({ type: "workflowError", message: value }); return; }
    let studyId: string | undefined;
    try { studyId = (JSON.parse(value) as { id?: string }).id; } catch { /* the push below still shows the new study */ }
    await pushWorkflows();
    sendHome({ type: "wizardDone", studyId });
  } catch (error) { sendHome({ type: "workflowError", message: String(error) }); }
}

async function checkSimulationEnvironment(): Promise<void> {
  setScreen("home");
  sendHome({ type: "workflowBusy", busy: true });
  try {
    sendHome({ type: "environmentReport", value: await workflows?.environment(true) });
    runs?.requestCapabilityRefresh(true);
  }
  catch (error) { sendHome({ type: "workflowError", message: String(error) }); }
  finally { sendHome({ type: "workflowBusy", busy: false }); }
}

/**
 * Home ▸ Install Kratos solver…: a user-initiated, confirmed install of the
 * pinned solver runtime (services/workflows/solverRuntime.ts). It touches no
 * PATH or profile, and sets `kratos.pythonPath` only after the install verified —
 * and only with the user's say-so when that setting already holds another value.
 */
let solverInstall: AbortController | undefined;
async function installKratosSolver(): Promise<void> {
  if (solverInstall) { toast("info", t("The Kratos solver install is already running.")); return; }
  const confirm = await dialog.showMessageBox({
    type: "question",
    buttons: [t("Install"), t("Cancel")],
    defaultId: 0,
    cancelId: 1,
    message: t("Install the Kratos solver for KKSS?"),
    detail: t("KKSS will download Kratos {0} and its applications into a private folder inside its own data directory ({1}). Nothing on your PATH or in your shell profile changes and no administrator rights are used. This needs the uv tool and a network connection, and can take several minutes.", { 0: "10.4.3", 1: path.join(app.getPath("userData"), "runtimes") }),
  });
  if (confirm.response !== 0) return;
  const abort = new AbortController();
  solverInstall = abort;
  const progress = progressToast(t("Installing the Kratos solver…"), true);
  progress.onCancel(() => abort.abort());
  try {
    const uv = await new KratosRuntime(app.getPath("userData")).findUv(abort.signal);
    if (!uv) throw new Error(t("uv is not installed. Use Install uv for KKSS in the environment report first."));
    const installer = new SolverRuntimeInstaller(app.getPath("userData"), path.join(__dirname, "kratos"));
    const result = await installer.install(uv, abort.signal);
    const current = stateStore.get<string>("kratos.pythonPath", "");
    let adopt = true;
    if (current && current !== result.python) {
      adopt = (await dialog.showMessageBox({
        type: "question", buttons: [t("Use the new runtime"), t("Keep my interpreter")], defaultId: 0, cancelId: 1,
        message: t("Point Kratos Python Interpreter at the new runtime?"),
        detail: t("Settings ▸ Kratos ▸ Python Interpreter currently holds {0}. The new runtime is at {1}.", { 0: current, 1: result.python }),
      })).response === 0;
    }
    if (adopt) await stateStore.update("kratos.pythonPath", result.python);
    toast("info", adopt
      ? t("Kratos solver ready at {0}. {1}", { 0: result.directory, 1: result.note })
      : t("Kratos solver installed at {0}; your interpreter setting was left as it was.", { 0: result.directory }));
    await checkSimulationEnvironment();
  } catch (error) {
    toast(abort.signal.aborted ? "info" : "error", abort.signal.aborted ? t("Kratos solver install cancelled.") : (error as Error).message);
  } finally {
    progress.done();
    solverInstall = undefined;
  }
}

/** Pushes the recents list to the home screen. Label and folder are formatted
 *  here because that renderer is a browser bundle and cannot import node:path.
 *  A file inside the project root shows its folder relative to the root, which
 *  is what makes the list read as "this project's files". */
function pushRecents(): void {
  const home = app.getPath("home");
  const root = projectRoot.explicit();
  sendHome({
    type: "recents",
    entries: recentFiles
      .list()
      .slice(0, HOME_RECENT_LIMIT)
      .map((entry) => ({
        path: entry.path,
        mode: entry.mode,
        label: entry.cloud ? entry.cloud.name : recentLabel(entry.path),
        // The renderer has no node:path, so both shapes are formatted here. A
        // staging path would read as gibberish, hence the provider and folder.
        description: entry.cloud
          ? `${providerLabel(entry.cloud.provider)} · ${entry.cloud.folder ?? "cloud"}`
          : describeWithin(root, entry.path, home),
      })),
  });
}

/** A short code (translated by the Home renderer) for what the session was doing. */
function recoveryTask(): string | undefined {
  return runs?.list().some(run => run.status === "starting" || run.status === "running") ? "kratosRun" : undefined;
}

/**
 * Offers interrupted-session entries on Home. Nothing is applied here: an entry
 * stays until the user restores or discards it, so declining today does not
 * cost the work tomorrow. The keys are opaque and re-validated on every action.
 */
async function pushRecovery(): Promise<void> {
  if (!recovery || !main) return;
  const listed = await recovery.list();
  recoveryListed.clear();
  const entries: RecoveryInfo[] = [];
  for (const item of listed) {
    const { entry } = item;
    const key = `${path.basename(item.directory)}/${entry.id}`;
    recoveryListed.set(key, item);
    const stat = entry.originalPath ? await fsSync.promises.stat(entry.originalPath).then(s => ({ mtimeMs: s.mtimeMs, size: s.size }), () => null) : null;
    entries.push({
      key,
      kind: entry.kind,
      name: entry.originalPath ? path.basename(entry.originalPath) : "",
      path: entry.originalPath,
      savedAt: entry.savedAt,
      ...(entry.task ? { task: entry.task } : {}),
      verdict: classifyRestore(entry, stat),
    });
  }
  sendHome({ type: "recovery", entries });
}

/** Restore into new work, then discard the entry only once an equivalent live checkpoint exists. */
async function restoreRecovery(key: string): Promise<void> {
  const item = recoveryListed.get(key);
  if (!item || !recovery || !main) return;
  const { entry } = item;
  const stat = entry.originalPath ? await fsSync.promises.stat(entry.originalPath).then(s => ({ mtimeMs: s.mtimeMs, size: s.size }), () => null) : null;
  if (classifyRestore(entry, stat) !== "restorable") {
    toast("warning", t("{0} changed since this was saved, so it was not restored. Use Show file or Discard.", { 0: entry.originalPath ? path.basename(entry.originalPath) : "" }));
    return;
  }
  const done = () => { void recovery?.discard(item).then(pushRecovery); };
  if (entry.kind === "mesh") {
    const recipe = recovery.recipeFileOf(item);
    if (!recipe || !fsSync.existsSync(recipe)) { toast("warning", t("The saved operations for this mesh are missing.")); return; }
    const tab = createTab("mesh");
    meshHosts.get(tab.id)?.openRecovered(entry.originalPath, recipe, done);
    setScreen("mesh");
    return;
  }
  if (!editor) return;
  if (editor.isDirty()) { toast("warning", t("Save or close the text editor's current changes before restoring another buffer.")); return; }
  editor.openRecovered(entry.originalPath, entry.content);
  void editor.checkpointCurrent().then(ok => { if (ok) done(); });
}

/** Pushes the project root to the shell chip and the home screen. Only an
 *  *explicit* root is ever shown — an inferred one would change as the user
 *  switched tabs (and would put a developer's absolute path into the committed
 *  docs screenshots, which run the real app). */
function pushProjectRoot(): void {
  const root = projectRoot.explicit();
  const payload = {
    type: "projectRoot" as const,
    path: root ?? null,
    label: root ? rootLabel(root) : null,
    display: root ? abbreviateHome(root, app.getPath("home")) : null,
  };
  sendShell(payload);
  sendHome(payload);
}

/** File ▸ Open Folder… / the toolbar chip / the home screen's Change. */
async function chooseProjectRoot(): Promise<void> {
  const picked = await showOpenDialog({
    title: t("Choose Project Root"),
    openLabel: t("Use as project root"),
    canSelectFolders: true,
    defaultPath: projectRoot.effective(),
  });
  if (!picked?.[0]) return;
  projectRoot.set(picked[0]);
  // The pty reads its cwd once, at spawn, and cannot be redirected afterwards —
  // so say what actually happens instead of letting it look ignored.
  if (main?.terminalVisible()) {
    toast("info", t("Project root set — the terminal picks it up on its next shell."));
  }
}

/** Persisted interface-scale (shared across launches). */
const UI_ZOOM_KEY = "uiZoom";

/** Applies an interface scale, persists it, and reflects it back to the shell picker. */
function setUiZoom(factor: number): void {
  if (!main) return;
  const applied = main.setZoom(stateStore.isManaged(UI_ZOOM_KEY) ? stateStore.get<number>(UI_ZOOM_KEY, factor)! : factor);
  void stateStore.update(UI_ZOOM_KEY, applied);
  sendShell({ type: "zoom", factor: applied });
}

/** Steps to the adjacent zoom preset (dir +1 = larger, -1 = smaller). */
function stepUiZoom(dir: number): void {
  if (!main) return;
  const presets = ZOOM_PRESETS as readonly number[];
  // Nearest current preset, so stepping is stable even after a clamp.
  let i = 0;
  for (let k = 1; k < presets.length; k++) {
    if (Math.abs(presets[k] - main.zoom()) < Math.abs(presets[i] - main.zoom())) i = k;
  }
  const next = Math.min(presets.length - 1, Math.max(0, i + dir));
  setUiZoom(presets[next]);
}

/** The CadHost/MeshHost backing whichever tab is currently focused for `mode`. */
function activeCadHost(): CadHost | undefined {
  const id = main?.activeTabId("cad");
  return id ? cadHosts.get(id) : undefined;
}
function activeMeshHost(): MeshHost | undefined {
  const id = main?.activeTabId("mesh");
  return id ? meshHosts.get(id) : undefined;
}

/** The focused mode view's selection summary (roadmap item 32): the cad host
 *  on the CAD screen, the mesh host on the Post-Processing screen. */
function focusedSelection(): { selection: import("./services/selectionSummary").SelectionSummary; mode: "cad" | "mesh" } | undefined {
  const mode = main?.mode();
  if (!mode) return undefined;
  const selection = (mode === "cad" ? activeCadHost() : activeMeshHost())?.selectionSummary();
  return selection ? { selection, mode } : undefined;
}

/** Capture the focused mode view for `app__view_snapshot` (roadmap item 32).
 *  Only a mode view is ever captured — never chat, the terminal or Settings —
 *  downscaled to 1024 px wide so the image stays a bounded tool result. */
async function captureFocusedView(): Promise<{ data: string; mimeType: string; mode: "cad" | "mesh"; file?: string }> {
  if (stateStore.get<boolean>("llmViewSnapshot", true) === false) {
    throw new Error("View snapshots are turned off in Settings ▸ LLM Assistant (View Snapshot).");
  }
  const mode = main?.mode();
  const host = mode === "cad" ? activeCadHost() : activeMeshHost();
  const contents = host?.viewWebContents();
  if (!mode || !contents || contents.isDestroyed()) {
    throw new Error("No focused CAD or mesh view is available to capture.");
  }
  const image = await contents.capturePage();
  const width = image.getSize().width;
  const sized = width > 1024 ? image.resize({ width: 1024 }) : image;
  return { data: sized.toPNG().toString("base64"), mimeType: "image/png", mode, file: host?.currentFile };
}

/** The focused viewer's raw embedder catalogue for `app__view_commands`
 *  (roadmap item 33): mesh builds it from the submodule's pure spec, cad
 *  answers a round-trip. CAD gains the host-direct `zoomToSelection`
 *  pseudo-command whenever a selection exists to frame. */
async function focusedViewCatalogue(): Promise<{ mode: "cad" | "mesh"; entries: import("./services/viewCommands").ViewCommandEntry[] }> {
  const mode = main?.mode();
  if (mode === "cad") {
    const host = activeCadHost();
    if (!host) throw new Error("No CAD document is open in the focused tab.");
    const entries = await host.requestCommandCatalogue();
    if (host.selectionSummary()) {
      entries.push({ id: "zoomToSelection", title: "Frame the current selection", category: "View", available: true });
    }
    return { mode, entries };
  }
  if (mode === "mesh") {
    const host = activeMeshHost();
    if (!host) throw new Error("No mesh document is open in the focused tab.");
    return { mode, entries: host.viewCommandCatalogue() };
  }
  throw new Error("No focused CAD or mesh view is available.");
}

/** Invoke one (already presentation-filtered) view command on the focused
 *  view. Mesh re-checks its own filter before sending; cad answers. */
async function invokeFocusedViewCommand(id: string, args?: Record<string, unknown>): Promise<{ ok?: boolean; reason?: string; sent?: boolean }> {
  const mode = main?.mode();
  if (mode === "cad") {
    const host = activeCadHost();
    if (!host) throw new Error("No CAD document is open in the focused tab.");
    if (id === "zoomToSelection") {
      host.zoomToSelection();
      return { sent: true };
    }
    return host.runViewCommand(id);
  }
  if (mode === "mesh") {
    const host = activeMeshHost();
    if (!host) throw new Error("No mesh document is open in the focused tab.");
    return host.invokeViewCommand(id, args);
  }
  throw new Error("No focused CAD or mesh view is available.");
}

/**
 * Renderer-crash recovery. windows.ts reports a dead view; the policy lives
 * here because this module owns the host maps and so knows what to replay.
 *
 * Every view already self-heals on a reload through its own ready handshake —
 * the shell replays screen + tab strips + zoom on `shellReady`, the editor
 * replays `lastDoc` on `editorReady`, the terminal's `termReady` reuses the
 * still-running pty, the chat replays from its main-side transcript, and a
 * mode tab re-runs the provider handshake from `openPath`. So recovery is a
 * reload plus, for a mode tab, replaying the file.
 *
 * Bounded: a view that keeps dying must not become a reload loop. The counter
 * ages out, so an isolated crash months later still gets its retries.
 */
const MAX_VIEW_RECOVERIES = 2;
const RECOVERY_WINDOW_MS = 5 * 60_000;
const recoveries = new Map<string, { count: number; last: number }>();
/** Set once the app is on its way out — a teardown crash is not worth reviving. */
let quitting = false;
/** A toast the shell cannot show yet — because it is reloading after a crash,
 *  or because it has not finished its first load during launch. Replayed from
 *  the shellReady handshake. */
let deferredShellToast: { kind: "info" | "warning" | "error"; text: string; action?: ToastAction } | undefined;
/** Whether the shell page is up. `toast()` is a silent no-op before its first
 *  load and while it reloads after a crash, so anything sent then must wait. */
let shellUp = false;

/** Toasts now if the shell can show it, otherwise on its next shellReady. */
function shellToast(kind: "info" | "warning" | "error", text: string, action?: ToastAction): void {
  if (shellUp) toast(kind, text, action);
  else deferredShellToast = { kind, text, action };
}

/** Tells the user why a file will not open and where the supported formats are
 *  listed. Several files at once (a multi-file launch) are summed up as one
 *  toast naming the first. Undefined entries are ignored. */
function reportUnsupported(...files: (string | undefined)[]): void {
  const named = files.filter((file): file is string => !!file);
  if (!named.length) return;
  const name = path.basename(named[0]);
  const suffix = unsupportedSuffix(named[0]);
  let text = suffix
    ? t("Can't open {0}: KKSS doesn't read \"{1}\" files.", {0: name, 1: suffix})
    : t("Can't open {0}: it has no file extension, so its format can't be told.", {0: name});
  if (named.length > 1) text += " " + t("{0} other files were also skipped.", {0: String(named.length - 1)});
  shellToast("warning", text, {
    label: t("Supported formats"),
    run: () => void shell.openExternal(`${DOCS_URL}guide/file-formats#which-mode-opens-what`),
  });
}

function viewKey(ref: ViewRef): string {
  return ref.kind === "tab" ? `tab:${ref.mode}:${ref.tabId}` : ref.kind;
}

/** A **Show** button for a view-related toast: focuses the tab (or screen) the toast is about.
 *  Undefined when there is nothing to focus (the tab is gone, or the view has no screen of its own). */
function showViewAction(ref: ViewRef): ToastAction | undefined {
  if (ref.kind === "tab") {
    const { mode, tabId } = ref;
    if (!mode || !tabId) return undefined;
    const exists = (mode === "cad" ? cadHosts : meshHosts).has(tabId);
    if (!exists) return undefined;
    return {
      label: translate("Show"),
      run: () => {
        // The tab may have been closed while the toast was up.
        if (!main || !(mode === "cad" ? cadHosts : meshHosts).has(tabId)) return;
        main.setActiveTab(mode, tabId);
        setScreen(mode);
      },
    };
  }
  if (ref.kind === "home" || ref.kind === "editor") {
    const screen = ref.kind;
    return { label: translate("Show"), run: () => { if (main) setScreen(screen); } };
  }
  return undefined;
}

function viewLabel(ref: ViewRef): string {
  return ref.kind === "tab" ? (ref.mode === "cad" ? "CAD viewer" : "Mesh viewer") : `${ref.kind} view`;
}

/**
 * A view that stays unresponsive gets a Wait / Reload prompt — never an
 * automatic reload (see `unresponsiveGuard.ts` and the `windows.ts` note: a
 * large mesh parse trips `unresponsive` legitimately). Reload is the user's
 * click, so it does not count against the crash-loop budget and reuses
 * `recoverView`, the crash path's own replay.
 */
const unresponsiveGuard = new UnresponsiveGuard<ViewRef>({
  setTimer: (run, ms) => {
    const handle = setTimeout(run, ms);
    handle.unref?.(); // a pending prompt must never hold the process open
    return handle;
  },
  clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout),
  prompt: promptUnresponsive,
  reload: (ref) => recoverView({ ...ref, reason: "unresponsive" }, viewLabel(ref), true),
});

async function promptUnresponsive(ref: ViewRef, info: { attempt: number; signal: AbortSignal }): Promise<UnresponsiveAnswer> {
  if (quitting || !main) return "gone";
  let detail: string | undefined;
  if (ref.kind === "tab") {
    const hosts: Map<string, CadHost | MeshHost> = ref.mode === "cad" ? cadHosts : meshHosts;
    const host = ref.tabId ? hosts.get(ref.tabId) : undefined;
    if (!host) return "gone"; // the tab was closed on the way here
    if (host.currentFile) {
      const name = path.basename(host.currentFile);
      detail = host instanceof CadHost
        ? t("Reloading reopens {0}; your edits are kept beside the file.", {0: name})
        : host.isDirty()
          ? t("Reloading reopens {0} and discards its unsaved changes in this tab.", {0: name})
          : t("Reloading reopens {0}.", {0: name});
    }
  } else if (ref.kind === "editor" && editor?.isDirty()) {
    detail = t("Reloading discards unsaved text in the editor.");
  }
  const { response } = await dialog.showMessageBox(main.win, {
    type: "warning",
    message: t("The {0} is not responding.", {0: viewLabel(ref)}),
    detail: [t("It may only be busy with a large file. Wait gives it more time; Reload restarts this view."), detail].filter(Boolean).join("\n\n"),
    buttons: [t("Wait"), t("Reload")],
    defaultId: 0,
    cancelId: 0,
    signal: info.signal,
  });
  eventLog.event("unresponsive-answer", viewKey(ref), response === 1 ? "reload" : "wait");
  return response === 1 ? "reload" : "wait";
}

function onViewCrash(crash: ViewCrash): void {
  eventLog.event("crash", viewKey(crash), crash.reason);
  if (quitting || !main) return;
  const key = viewKey(crash);
  const now = Date.now();
  const prev = recoveries.get(key);
  const count = prev && now - prev.last < RECOVERY_WINDOW_MS ? prev.count + 1 : 1;
  recoveries.set(key, { count, last: now });

  const label = crash.kind === "tab" ? (crash.mode === "cad" ? "CAD viewer" : "Mesh viewer") : `${crash.kind} view`;
  if (count > MAX_VIEW_RECOVERIES) {
    const action = showViewAction(crash);
    toast("error", t("The {0} keeps crashing ({1}). Your files on disk are untouched.", {0: label, 1: crash.reason}), action);
    osNotify({ ...crashNotice(label, crash.reason), show: action?.run }, osNotifyDeps);
    return;
  }
  recoverView(crash, label);
}

function recoverView(crash: ViewCrash, label: string, userInitiated = false): void {
  if (!main) return;
  if (crash.kind === "tab") {
    const { mode, tabId } = crash;
    if (!mode || !tabId) return;
    const host = mode === "cad" ? cadHosts.get(tabId) : meshHosts.get(tabId);
    if (!host) return; // the tab was closed on the way here
    const file = host.currentFile;
    if (file) {
      // openPath() reloads the view itself, and its disposeSession() is what
      // rejects the pending promises a crash would otherwise leak forever —
      // so never also call reloadView here, or the two reloads race.
      host.openPath(file);
      toast("warning", userInitiated
        ? t("{0} reloaded — {1}.", {0: label, 1: path.basename(file)})
        : t("{0} crashed — reloaded {1}.", {0: label, 1: path.basename(file)}), showViewAction(crash));
    } else {
      main.reloadView(crash);
      toast("warning", userInitiated ? t("{0} reloaded.", {0: label}) : t("{0} crashed — reloaded.", {0: label}), showViewAction(crash));
    }
    return;
  }

  main.reloadView(crash);
  switch (crash.kind) {
    case "shell":
      // The toast renderer *is* the shell, so hold the message until it is back
      // (replayed from the shellReady handshake below).
      shellUp = false;
      deferredShellToast = { kind: "warning", text: userInitiated ? t("{0} reloaded.", {0: label}) : t("Toolbar reloaded after a crash.") };
      break;
    case "editor":
      if (editor?.notifyRendererGone()) {
        toast("warning", userInitiated
          ? t("Text editor reloaded from disk; unsaved changes were lost.")
          : t("Text editor crashed — reloaded from disk; unsaved changes were lost."));
      } else {
        toast("warning", userInitiated ? t("{0} reloaded.", {0: label}) : t("Text editor crashed — reloaded."));
      }
      break;
    case "tabs":
      // The strip replays its whole state from tabsReady, so a reload loses
      // nothing but the in-flight width report (re-sent by its ResizeObserver).
      toast("info", userInitiated ? t("Tab bar reloaded.") : t("Tab bar crashed — reloaded."));
      break;
    case "terminal":
      toast("info", t("Terminal panel reloaded — the shell session is still running (scrollback lost)."));
      break;
    case "jobs":
      toast("info", t("Jobs panel reloaded — simulations are still tracked."));
      break;
    case "study":
      toast("info", t("Study panel reloaded."));
      break;
    case "chat":
      toast("info", t("Chat panel reloaded — the conversation is intact."));
      break;
    case "home":
      toast("info", t("Home screen reloaded."));
      break;
  }
}

/** What a relaunch would reopen: each mode's documents in tab order, which was
 *  focused, the screen, and the two panels. */
function currentSession() {
  const snapshot = (mode: Mode) => {
    const hosts = mode === "cad" ? cadHosts : meshHosts;
    const activeId = main!.activeTabId(mode);
    // A restored cloud tab still waiting on its download has no document yet;
    // it keeps its saved path (and ref) so quitting mid-download does not lose it.
    // Only while the tab is still blank: once the user has put another document
    // into it, the pending entry (and its ref) no longer describes the tab.
    const pendingOf = (tabId: string) => (hosts.get(tabId)?.currentFile ? undefined : pendingCloudTabs.get(tabId));
    const fileOf = (tabId: string) => hosts.get(tabId)?.currentFile ?? pendingOf(tabId)?.path;
    const files = main!.tabs(mode).map((t) => fileOf(t.id));
    // The cloud origin of every open staged copy. It must ride the session:
    // once the cache evicts a document its manifest entry goes with it, and
    // nothing else can say where it came from (see SessionCloudRef).
    const refs: Record<string, SessionCloudRef> = {};
    main!.tabs(mode).forEach((t, k) => {
      const file = files[k];
      const ref = file ? (pendingOf(t.id)?.ref ?? cloud?.refFor(file)) : undefined;
      if (file && ref) refs[file] = { provider: ref.provider, accountId: ref.accountId, itemId: ref.itemId, name: ref.name, ...(ref.parentId ? { parentId: ref.parentId } : {}) };
    });
    return { files, activeFile: activeId ? fileOf(activeId) : undefined, cloud: refs };
  };
  return captureSession({
    cad: snapshot("cad"),
    mesh: snapshot("mesh"),
    screen: main!.screen(),
    terminal: main!.terminalVisible(),
    chat: main!.chatVisible(),
    jobs: main!.jobsVisible(),
    study: main!.studyVisible(),
    project: main!.projectVisible(),
    panels: main!.panelSizes(),
    window: main && !main.win.isDestroyed()
      ? { ...(main.win.isMaximized() ? main.win.getNormalBounds() : main.win.getBounds()), ...(main.win.isMaximized() ? { maximized: true } : {}) }
      : undefined,
  });
}

const SESSION_SAVE_DEBOUNCE_MS = 1_000;
/** How long the quit hold may wait on cloud uploads (the shell has its own bounds: terminalShutdown.ts). */
const CLOUD_DRAIN_TIMEOUT_MS = 10_000;
/** Keeps the cache housekeeping off the launch critical path. */
const CLOUD_STARTUP_DELAY_MS = 5_000;
/** Floor between transfer-progress toast updates. */
const PROGRESS_REPORT_MS = 250;
let sessionSaveTimer: NodeJS.Timeout | undefined;
/** True while restoreSession() is opening tabs — its own churn must not be
 *  captured half-finished. */
let restoring = false;
/** Restored cloud tabs whose document is still downloading, by tab id. The tab
 *  exists (so order and focus are right) but its host has no file yet. */
const pendingCloudTabs = new Map<string, { mode: Mode; path: string; ref: CloudRef }>();

/**
 * Records the session as the user works, rather than only on quit: a SIGKILL
 * (or a crash) never runs `will-quit`, and the e2e harness kills the tree
 * outright. Debounced because it rides on every tab/screen/panel change.
 */
function saveSessionSoon(): void {
  if (!main || main.win.isDestroyed() || restoring) return;
  if (sessionSaveTimer) clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(() => {
    sessionSaveTimer = undefined;
    if (main && !main.win.isDestroyed()) saveSession(currentSession());
  }, SESSION_SAVE_DEBOUNCE_MS);
}

/** Resyncs one mode's whole tab strip to the shell (open/close/focus/title). */
function syncTabs(mode: Mode): void {
  // Hosts can finish an in-flight title/dirty notification as the user closes
  // the last window. The main-process state object remains allocated during
  // Electron teardown, but its BaseWindow methods throw after destruction.
  if (!main || main.win.isDestroyed()) return;
  const hosts = mode === "cad" ? cadHosts : meshHosts;
  const active = main.activeTabId(mode);
  const activeFile = active ? hosts.get(active)?.currentFile : undefined;
  main.win.setTitle(activeFile ? `${path.basename(activeFile)} — KKSS` : DEFAULT_WINDOW_TITLE);
  const tabs: ShellTabInfo[] = main.tabs(mode).map((t) => {
    const host = hosts.get(t.id);
    const file = host?.currentFile;
    if (file) {
      const resolved = path.resolve(file);
      if (docWatcherTabs.get(t.id) !== resolved) {
        docWatcherTabs.set(t.id, resolved);
        docWatcher.watchTab(t.id, mode, resolved);
      }
    }
    const origin = file ? cloud?.describe(file) : undefined;
    return {
      id: t.id,
      // A staged file keeps its own name — the sanitized local name and the
      // remote one are the same except where the OS forced a substitution.
      fileName: file ? path.basename(file) : null,
      cloud: origin ? { provider: origin.providerLabel, name: origin.name } : undefined,
      // mesh 3.18.0 gave its previews unsaved-edit tracking (MeshHost.isDirty());
      // a CAD tab is dirty while it holds an unbaked tail on a source that can
      // take it back (CadHost.isDirty — the document chip's own predicate).
      dirty: host?.isDirty(),
    };
  });
  sendTabs({ type: "tabs", mode, tabs, activeTabId: main.activeTabId(mode) });
  // The choke point for every open/close/focus/title change in a mode.
  saveSessionSoon();
}

/** The last view whose webContents reported focus (windows.ts's wireView). */
let focusedViewRef: ViewRef | undefined;

/** What the window is showing, for the Edit menu's surface resolver. */
function screenState(): ScreenState {
  if (!main) return { screen: "home", activeTabId: () => undefined, visible: { terminal: false, chat: false, study: false, jobs: false } };
  return {
    screen: main.screen(),
    activeTabId: (mode) => main?.activeTabId(mode),
    visible: { terminal: main.terminalVisible(), chat: main.chatVisible(), study: main.studyVisible(), jobs: main.jobsVisible(), project: main.projectVisible() },
  };
}

/**
 * What the Edit menu's Undo/Redo should say, from the surface the user is on:
 * a Post-Processing tab drives its viewer's `historyState` (mesh 5.43.0's
 * embedder event, relayed by MeshHost), a Pre-Processing tab has no report and
 * stays enabled, and every native-text surface — including a mesh page's own
 * input field, reported by the page shim's `kkss-focus` — gets the native
 * command. `editSurface` prefers the focus report while it still names a
 * visible surface and otherwise follows the screen. Click time re-resolves the
 * same facts (`routeHistory`), so a stale build can only mis-label, never
 * mis-route.
 */
function editMenuState(): EditMenuHistoryState {
  const ref = editSurface(focusedViewRef, screenState());
  if (ref?.kind === "tab" && ref.mode === "mesh" && ref.tabId) {
    const host = meshHosts.get(ref.tabId);
    if (host) {
      const h = host.historyState();
      if (!h.editable) {
        return {
          route: "mesh",
          canUndo: h.canUndo,
          canRedo: h.canRedo,
          ...(h.undoLabel ? { undoLabel: h.undoLabel } : {}),
          ...(h.redoLabel ? { redoLabel: h.redoLabel } : {}),
        };
      }
    }
  }
  if (ref?.kind === "tab" && ref.mode === "cad") return { route: "cad", canUndo: true, canRedo: true };
  return { route: "native", canUndo: true, canRedo: true };
}

/** Fingerprint-gated menu rebuild: focus events, `historyState` reports and the
 *  page's kkss-focus posts all funnel here, and only a state that actually
 *  changed rebuilds the (whole, static) template. */
let lastHistoryFingerprint: string | undefined;
function refreshHistoryMenuItems(): void {
  const fp = JSON.stringify(editMenuState());
  if (fp === lastHistoryFingerprint) return;
  lastHistoryFingerprint = fp;
  refreshMenu();
}

// cadHostHooks closes over no specific tab, so one object serves every cad tab.
// meshHostHooks does (onReveal has to focus *this* tab), so it is a factory.
/** Help ▸ Report an Issue… (roadmap item 37b): the CAD viewer's redacted
 *  issue draft for KKSS itself — reviewed in a modal, opened in the browser
 *  only on an explicit click, with no diagnostics bytes attached (the
 *  diagnostics zip above is the attach-it-yourself path). */
async function reportAppIssue(): Promise<void> {
  if (!main || main.win.isDestroyed()) return;
  const draft = buildIssueDraft({
    env: {
      extensionVersion: `KKSS ${app.getVersion()}`,
      vscodeVersion: `Electron ${process.versions.electron}`,
      platform: `${process.platform} ${process.arch}`,
      kernels: {},
    },
    scrub: [homedir()],
  });
  const { response } = await dialog.showMessageBox(main.win, {
    type: "question",
    buttons: ["Open on GitHub", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    message: draft.title,
    detail: `${draft.body.slice(0, 3000)}\n\nReview the draft. Nothing is sent until you open it on GitHub.`,
  });
  if (response === 0) await shell.openExternal(issueUrl("https://github.com/loumalouomega/KKSS", draft));
}
/** When a view was last restored after a lost WebGL context (ISO time) — told
 *  to the assistant through the context suffix, never the system prompt. */
let lastViewRestoreAt: string | undefined;
const cadHostHooks = {
  onOpenRequest: (fsPath: string) => { void openFile(fsPath); },
  onTitle: () => syncTabs("cad"),
  // A CAD tab's unsaved state (an unbaked tail on a source that can take it
  // back) drives the same tab dot a dirty mesh tab shows.
  onDirtyChanged: () => syncTabs("cad"),
  // The 3D Mouse checkbox mirrors the focused tab's connection state.
  onSpaceMouseChanged: () => refreshMenu(),
  // The first bake of a session rewrites the user's file — ask, like the
  // provider's modal "Save in place" / "Cancel".
  confirmSaveInPlace: async (message: string) => {
    if (!main || main.win.isDestroyed()) return false;
    const { response } = await dialog.showMessageBox(main.win, {
      type: "warning",
      message,
      buttons: [t("Save in place"), t("Cancel")],
      defaultId: 1,
      cancelId: 1,
    });
    return response === 0;
  },
  // A lost WebGL context leaves the CAD page alive but blank, with no
  // render-process-gone event to key the crash recovery on. Offer the same
  // replay the crash path uses (openPath re-reads the document), from the
  // user's click — so it never counts against the crash-loop budget.
  onContextLost: (sessionId: string) => {
    const host = cadHosts.get(sessionId);
    if (!host) return;
    const ref = { kind: "tab" as const, mode: "cad" as const, tabId: sessionId };
    eventLog.event("context-lost", "CAD viewer", host.currentFile ?? undefined);
    toast("warning", t("Graphics context lost in a CAD view — the model on disk is unchanged."), {
      label: t("Restore view"),
      run: () => {
        lastViewRestoreAt = new Date().toISOString();
        recoverView({ ...ref, reason: "webgl-context-lost" }, viewLabel(ref), true);
      },
    });
  },
  // Pre → post sync: a mesh exported from CAD that post mode can display
  // (.mdpa, .vtk, …) refreshes a matching clean tab or opens a NEW mesh tab.
  // Unrelated documents and tabs with unsaved operations are preserved.
  // The router gates this so shared formats (.stl/.obj/.ply) and CAD-only outputs never jump.
  // Layer structure (names/colours/visibility/lock — never membership, which
  // lives in incompatible id spaces) is translated from the source CAD layers
  // into the target's `.kratosview.json` after the tab opens.
  onMeshExported: (fsPath: string, sourcePath: string) => {
    if (!main || modeForFile(fsPath, main.mode()) !== "mesh") return;
    const resolved = path.resolve(fsPath);
    const syncLayers = (): void => {
      try {
        const summary = syncFilePair(path.resolve(sourcePath), resolved);
        if (summary) toast("info", summary);
      } catch (err) {
        toast("warning", `Layer sync skipped: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    for (const [id, host] of meshHosts) {
      if (!host.isDirty() && host.currentFile && path.resolve(host.currentFile) === resolved) {
        host.openPath(resolved);
        selectTab("mesh", id);
        setScreen("mesh");
        syncLayers();
        return;
      }
    }
    const tab = createTab("mesh");
    meshHosts.get(tab.id)?.openPath(resolved);
    setScreen("mesh");
    syncLayers();
  },
};
const meshHostHooks = (tabId: string) => ({
  onTitle: () => syncTabs("mesh"),
  // A provider called WebviewPanel.reveal() — mesh 3.8.0's "open latest
  // results" jumps an already-open preview to the newest step rather than
  // opening a duplicate, so bring that tab to the front.
  onReveal: () => {
    if (!main) return;
    main.setActiveTab("mesh", tabId);
    setScreen("mesh");
    syncTabs("mesh");
  },
  // mesh 3.18.0's unsaved-edit tracking — refresh the tab strip's dirty dot.
  onDirtyChanged: () => syncTabs("mesh"),
  // mesh 5.43.0's historyState event (or the page's kkss-focus report):
  // refreshHistoryMenuItems() resolves the Edit menu's Undo/Redo from the
  // focused tab's host, so a history change only rebuilds when it moves the
  // fingerprint — a background tab's op costs nothing.
  onHistoryChanged: () => refreshHistoryMenuItems(),
  // The mesh viewer's WebGL context was lost (preload probe — the viewer
  // has no upstream report): same offer as the CAD path, replayed from the
  // user's click through the crash-recovery path.
  onContextLost: () => {
    const host = meshHosts.get(tabId);
    if (!host) return;
    const ref = { kind: "tab" as const, mode: "mesh" as const, tabId };
    eventLog.event("context-lost", "Mesh viewer", host.currentFile ?? undefined);
    toast("warning", t("Graphics context lost in a mesh view — the model on disk is unchanged."), {
      label: t("Restore view"),
      run: () => {
        lastViewRestoreAt = new Date().toISOString();
        recoverView({ ...ref, reason: "webgl-context-lost" }, viewLabel(ref), true);
      },
    });
  },
});

/** Creates a new (focused) tab for `mode`: its WebContentsView + Host. */
function createTab(mode: Mode) {
  if (!main) throw new Error("main window not ready");
  const tab = main.openTab(mode);
  if (mode === "cad") {
    cadHosts.set(tab.id, new CadHost(tab.view, path.join(__dirname, "cad-runtime"), cadHostHooks, tab.id));
  } else {
    if (!flowgraph) flowgraph = new FlowgraphController();
    if (!runs) {
      // Mirrors extension.ts activate(): construct once, restore adopted run
      // sidecars, dispose on quit.
      runs = new RunManager(createMeshExtensionContext(__dirname));
      runs.setStartGuard(async (meshPath, problemtypeId, force) => {
        if (!workflows) return { allowed: false, reason: "Simulation environment checks are not ready yet." };
        const report = await workflows.environmentForMesh(meshPath, problemtypeId, force);
        const availability = manualLaunchAvailability(report);
        if (!availability.allowed) return availability;
        const configured = stateStore.get<number>("kratos.threads", 0);
        if (!report.manual.capabilities.threads) return configured ? { allowed: false, reason: "Verified thread control is unavailable." } : availability;
        try { return { ...availability, threads: resolveThreads(configured, report.cpuCount) }; }
        catch (error) { return { allowed: false, reason: String(error) }; }
      });
      runs.restore();
    }
    if (!recents) {
      // Same rule, and the same mirror of extension.ts activate(): construct
      // once, sync the context key, dispose on quit.
      recents = new RecentMeshStore(createMeshExtensionContext(__dirname));
      recents.syncContext();
    }
    meshHosts.set(
      tab.id,
      new MeshHost(tab.view, __dirname, meshHostHooks(tab.id), flowgraph, runs, recents, recovery ? { service: recovery, task: recoveryTask } : undefined)
    );
  }
  // Pipe webview console output through main for headless debugging/e2e.
  tab.view.webContents.on("console-message", (details) => {
    if (process.env.KKSS_E2E || details.level === "error" || details.level === "warning") {
      console.log(`[${mode}:console:${details.level}] ${details.message}`);
    }
  });
  main.setActiveTab(mode, tab.id);
  syncTabs(mode);
  return tab;
}

/**
 * "kratos.vtk.openLatestResults" — the only path behind mesh's
 * PtController.openResults() since 3.8.0. Ports extension.ts's handler: if any
 * open mesh tab is already showing this case's series, jump *that* tab to the
 * newest step rather than opening a duplicate; otherwise open the latest file
 * in a new tab. `excludeNewest` is set for a run that did not finish cleanly,
 * whose final step may be truncated (the vtk writer has no atomic rename).
 * mesh 5.11.0 added `outputFolder`: an optimization case writes its design
 * fields into the folder its optimization_parameters.json names rather than
 * `vtk_output`, and its Design-fields button opens exactly that.
 * mesh 5.44.0 (multi-stage roadmap item 57): a staged case writes one folder
 * per stage, and opening "the results" means the LAST stage's folder
 * (`lastStageOutputFolder`), the final state of the run.
 */
function openLatestResults(caseDir: string, options?: { excludeNewest?: boolean; outputFolder?: string }): void {
  const folder = options?.outputFolder ?? lastStageOutputFolder(caseDir) ?? "vtk_output";
  const outDir = path.join(caseDir, folder);
  let names: string[] = [];
  try {
    names = fsSync.readdirSync(outDir);
  } catch {
    /* reported below */
  }
  const latest = latestResultFile(names, { excludeNewest: options?.excludeNewest });
  if (!latest) {
    toast(
      "info",
      t("No results in {0}/ yet — run the case first (results appear as the solver writes steps).", { 0: folder })
    );
    return;
  }
  const groups = groupVtkFiles(names, TIMELINE_EXTENSIONS);
  for (const host of meshHosts.values()) {
    for (const open of host.openPanelPaths()) {
      if (path.dirname(open) !== outDir) continue;
      if (!findGroupForFile(groups, path.basename(open))) continue;
      if (host.revealLatestFrame(open)) return;
    }
  }
  // No tab is showing it — open in a NEW mesh tab, matching the pre → post
  // sync rule that results never replace what the user has focused.
  const tab = createTab("mesh");
  meshHosts.get(tab.id)?.openPath(path.join(outDir, latest.fileName));
  setScreen("mesh");
}

/** The focused tab's id for `mode`, creating a fresh (blank) tab if none is open. */
function ensureActiveTab(mode: Mode): string {
  const existing = main?.activeTabId(mode);
  return existing ?? createTab(mode).id;
}

/** File ▸ New [Mode] Tab / the tab strip's "+" button. */
function newTab(mode: Mode): void {
  createTab(mode);
  setScreen(mode);
}

/**
 * Save / Don't Save / Cancel for a dirty tab, mirroring
 * EditorService.confirmClose's exact dialog shape. Mesh tabs have been dirty
 * since mesh 3.18.0; a CAD tab is dirty while its unbaked edit tail has not
 * been written into the source file (File ▸ Save). Don't Save is harmless for
 * CAD — the edits stay in the sidecar either way — and the dialog says so.
 * Resolves false ("Cancel", or a Save that was declined or failed) to abort
 * whatever wanted to discard the tab.
 */
async function confirmDiscardTab(host: CadHost | MeshHost): Promise<boolean> {
  if (!main || !host.isDirty()) return true;
  const name = host.currentFile ? path.basename(host.currentFile) : t("this document");
  const { response } = await dialog.showMessageBox(main.win, {
    type: "warning",
    message: t("Save changes to {0}?", {0: name}),
    detail: host instanceof CadHost
      ? t("Your edits are kept beside the file either way. Save also writes them into {0} itself.", {0: name})
      : undefined,
    buttons: [t("Save"), t("Don't Save"), t("Cancel")],
    defaultId: 0,
    cancelId: 2,
  });
  if (response === 2) return false;
  // "Your edits are kept beside the file either way" has to be true the moment
  // the dialog is answered, not 500 ms later: disposing a CAD tab clears its
  // autosave timers, so flush them before Don't Save lets the tab go.
  if (response === 1 && host instanceof CadHost) await host.flushSidecars();
  if (response === 0) {
    try {
      // CadHost resolves false when the user declined the in-place
      // confirmation; MeshHost has no such second prompt and resolves void.
      if ((await host.saveDocument()) === false) return false;
    } catch (err) {
      toast("error", err instanceof Error ? err.message : String(err));
      return false; // the write failed — keep the tab open, still dirty
    }
  }
  return true;
}

/** ✕ on a tab. A dirty tab — mesh since 3.18.0, CAD while it holds an unbaked
 *  edit tail — prompts first (confirmDiscardTab); Cancel leaves it open,
 *  untouched. A clean CAD tab is a plain dispose: its sidecars autosave. */
async function closeTab(mode: Mode, tabId: string): Promise<void> {
  if (!main) return;
  const hosts = mode === "cad" ? cadHosts : meshHosts;
  const host = hosts.get(tabId);
  if (host && !(await confirmDiscardTab(host))) return;
  const closing = host?.currentFile;
  host?.dispose();
  hosts.delete(tabId);
  pendingCloudTabs.delete(tabId);
  docWatcherTabs.delete(tabId);
  docWatcher.unwatchTab(tabId);
  unresponsiveGuard.responsive(viewKey({ kind: "tab", mode, tabId })); // a closed tab has nothing to ask about
  main.closeTab(mode, tabId);
  // Stop watching the staging directory once no tab holds the document any
  // more. A pending upload still finishes — closing a tab must not discard a
  // change the user already made.
  if (closing && !openInAnyTab(closing)) cloud?.untrackPath(closing);
  if (!main.activeTabId(mode)) {
    const remaining = main.tabs(mode);
    const sibling = remaining[remaining.length - 1];
    if (sibling) main.setActiveTab(mode, sibling.id);
  }
  syncTabs(mode);
}

/** Ctrl+Tab cycling (roadmap item 14): next/previous tab of the mode on
 *  screen, wrapping. Reporting only — windows.ts preventDefaults the key. */
function cycleTab(dir: 1 | -1): void {
  if (!main) return;
  const mode = main.mode();
  if (main.screen() !== mode) return;
  const tabs = main.tabs(mode);
  if (tabs.length < 2) return;
  const active = main.activeTabId(mode);
  const index = tabs.findIndex((t) => t.id === active);
  const next = tabs[(index + dir + tabs.length) % tabs.length];
  if (next) selectTab(mode, next.id);
}

/** Ctrl/Cmd+1…9: activate the nth tab (1-based) of the mode on screen. */
function goToTab(index: number): void {
  if (!main) return;
  const mode = main.mode();
  if (main.screen() !== mode) return;
  const tab = main.tabs(mode)[index];
  if (tab) selectTab(mode, tab.id);
}

/** Right-click menu for a tab (roadmap item 14): the strip's own actions,
 *  through the same close path (dirty prompts included) as the ✕ button. */
function showTabContextMenu(mode: Mode, tabId: string): void {
  if (!main) return;
  const hosts = mode === "cad" ? cadHosts : meshHosts;
  const host = hosts.get(tabId);
  const tabs = main.tabs(mode);
  const index = tabs.findIndex((t) => t.id === tabId);
  if (index < 0) return;
  const closeMany = async (ids: string[]): Promise<void> => {
    for (const id of ids) await closeTab(mode, id);
  };
  const menu = Menu.buildFromTemplate([
    { label: t("Close Tab"), click: () => void closeTab(mode, tabId) },
    {
      label: t("Close Others"),
      enabled: tabs.length > 1,
      click: () => void closeMany(tabs.filter((t) => t.id !== tabId).map((t) => t.id)),
    },
    {
      label: t("Close to the Right"),
      enabled: index < tabs.length - 1,
      click: () => void closeMany(tabs.slice(index + 1).map((t) => t.id)),
    },
    { type: "separator" },
    {
      label: t("Copy Path"),
      enabled: !!host?.currentFile,
      click: () => { if (host?.currentFile) clipboard.writeText(host.currentFile); },
    },
    {
      label: t("Reveal in File Manager"),
      enabled: !!host?.currentFile,
      click: () => { if (host?.currentFile) shell.showItemInFolder(host.currentFile); },
    },
    {
      label: t("Reload from Disk"),
      enabled: !!host?.currentFile,
      click: () => {
        if (mode === "cad") (host as CadHost).reloadFromDisk();
        else (host as MeshHost).dispatchReload();
      },
    },
  ]);
  menu.popup({ window: main.win });
}

/** Clicking a tab in the strip. */
function selectTab(mode: Mode, tabId: string): void {
  if (!main) return;
  main.setActiveTab(mode, tabId);
  syncTabs(mode);
  maybeSyncSharedLayers(mode === "cad" ? cadHosts.get(tabId)?.currentFile : meshHosts.get(tabId)?.currentFile);
}

/**
 * Layer structure sync for files openable in both modes (`.stl`/`.obj`/`.ply`,
 * the router's active-mode-wins overlap). Both sidecars sit beside the same
 * file (`<file>.layers.json` + `<stem>.kratosview.json`); the newer one wins
 * and only structure travels (membership lives in incompatible id spaces).
 * Runs on open/focus transitions; `syncFilePair` is union-only and converges,
 * so repeats are null (no toast) rather than loops.
 */
const SHARED_LAYER_FORMATS = new Set([".stl", ".obj", ".ply"]);
function maybeSyncSharedLayers(fsPath: string | undefined): void {
  if (!fsPath) return;
  if (!SHARED_LAYER_FORMATS.has(path.extname(fsPath).toLowerCase())) return;
  try {
    const summary = syncFilePair(path.resolve(fsPath), path.resolve(fsPath));
    if (summary) toast("info", summary);
  } catch {
    // syncFilePair never throws; belt-and-braces around the toast path.
  }
}

/** File ▸ Open from Cloud… — pick a provider, drill down, stage, open. */
async function openFromCloud(): Promise<void> {
  if (!cloud?.isConnected()) {
    toast("info", t("Connect a cloud account first: Settings ▸ Cloud Accounts."));
    return;
  }
  const ref = await cloud.browse();
  if (ref) await openCloudFile(ref);
}

/** File ▸ Open Remote… — pick an ssh host, drill down, stage, open. */
async function openRemote(): Promise<void> {
  if (!cloud?.remoteHosts().length) {
    toast("info", t("Add hosts first: Settings ▸ Remote ▸ SSH Hosts."));
    return;
  }
  const ref = await cloud.browseRemote();
  if (ref) await openCloudFile(ref);
}

/** View ▸ New Remote Shell… — shows the terminal panel and starts ssh in it. */
async function openRemoteShell(host: string): Promise<void> {
  if (!terminal) return;
  if (!main?.terminalVisible()) toggleTerminal();
  await terminal.openRemote(host);
}

/** A recents row: local path when it is an ordinary file, staging layer when
 *  the entry remembers a cloud origin. */
function openRecentEntry(fsPath: string, mode: Mode): void {
  const entry = recentFiles.list().find((e) => e.path === fsPath);
  const ref = entry?.cloud;
  if (!ref) {
    void openFile(fsPath, mode);
    return;
  }
  // The mode the entry was recorded under wins, exactly as it does for a local
  // recent — a shared-surface format (.stl/.obj/.ply) must not reopen in
  // whichever mode happens to be active.
  void openCloudFile(
    {
      provider: ref.provider as CloudRef["provider"],
      accountId: ref.accountId,
      itemId: ref.itemId,
      name: ref.name,
      parentId: ref.parentId,
      folder: ref.folder,
    },
    mode
  );
}

/** Disconnecting is destructive for the cached copies, so it asks first. */
async function disconnectCloud(id: ProviderId): Promise<void> {
  if (!cloud || !main) return;
  const label = cloud.statuses().find((s) => s.id === id)?.label ?? id;
  const { response } = await dialog.showMessageBox(main.win, {
    type: "question",
    buttons: [t("Disconnect"), t("Disconnect and delete cached copies"), t("Cancel")],
    defaultId: 0,
    cancelId: 2,
    message: t("Disconnect from {0}?", {0: label}),
    detail:
      t("KKSS will forget the sign-in. Files already downloaded stay in the staging cache unless you delete them — any that still hold unsynced changes would be lost with them."),
  });
  if (response === 2) return;
  await cloud.disconnect(id, response === 1);
}

async function clearCloudCache(): Promise<void> {
  if (!cloud || !main) return;
  const { response } = await dialog.showMessageBox(main.win, {
    type: "warning",
    buttons: [t("Delete cached copies"), t("Cancel")],
    defaultId: 1,
    cancelId: 1,
    message: t("Delete every locally cached cloud file?"),
    detail:
      t("Anything that has not finished uploading will be lost. Files already on the provider are untouched and can be opened again."),
  });
  if (response !== 0) return;
  await cloud.clearCache();
  toast("info", t("Cloud cache cleared."));
}

/**
 * File ▸ Open from Cloud…, and a cloud recent whose staged copy was evicted.
 *
 * Downloads with a cancellable progress toast and then hands the **local**
 * staging path to `openFile()` — routing, tab selection, recents and the screen
 * switch are all untouched, which is the whole point of the staging layer.
 * `openFile` awaits the dirty-document guard and remains the one recents choke point; the
 * `cloud` ref is recorded through the same call so the row can re-download in a
 * later session.
 */
async function openCloudFile(ref: CloudRef, forcedMode?: Mode): Promise<void> {
  const result = await downloadCloud(ref);
  if (!result.ok) {
    if (result.kind !== "aborted") toast("error", t("Could not open {0}: {1}", {0: ref.name, 1: result.message}));
    return;
  }
  try {
    if (await openFile(result.path, forcedMode)) recordCloudRecent(result.path, ref, forcedMode);
  } catch (err) {
    toast("error", t("Could not open {0}: {1}", {0: ref.name, 1: err instanceof Error ? err.message : String(err)}));
  }
}

/**
 * Gets the local staging path for a cloud document — from the cache when it is
 * already there, otherwise with a cancellable progress toast. Shared by the
 * user-driven open (`openCloudFile`) and the session restore's background fill,
 * which differ only in what they do with the path. Never throws and never
 * toasts an error: the caller decides, since "not signed in" is one message for
 * a whole restore but one per click for an open.
 */
async function downloadCloud(ref: CloudRef): Promise<DownloadResult> {
  if (!cloud) return { ok: false, kind: "other", message: t("Cloud accounts are not available.") };
  // Already on disk from an earlier session: no round trip.
  const cached = cloud.stagedPath(ref);
  if (cached) return { ok: true, path: cached };
  const progress = progressToast(t("Downloading {0}…", {0: ref.name}), true);
  const abort = new AbortController();
  progress.onCancel(() => abort.abort());
  // One IPC message per network chunk would be ~8 000 for a 500 MB .vtu, all
  // of them repainting a toast nobody can read that fast.
  let lastReport = 0;
  try {
    const staged = await cloud.stage(ref, {
      signal: abort.signal,
      onProgress: (done, total) => {
        const now = Date.now();
        if (now - lastReport < PROGRESS_REPORT_MS && done !== total) return;
        lastReport = now;
        progress.report(transferLabel(ref.name, done, total));
      },
    });
    return { ok: true, path: staged };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (abort.signal.aborted) return { ok: false, kind: "aborted", message };
    return { ok: false, kind: err instanceof CloudError && err.kind === "auth" ? "auth" : "other", message };
  } finally {
    progress.done();
  }
}

/** Re-records the entry `openFile` just wrote, now carrying its cloud origin. */
function recordCloudRecent(localPath: string, ref: CloudRef, forcedMode?: Mode): void {
  const mode = forcedMode ?? modeForFile(localPath, main?.mode() ?? "cad");
  if (!mode) return;
  recentFiles.record(localPath, mode, {
    provider: ref.provider,
    accountId: ref.accountId,
    itemId: ref.itemId,
    name: ref.name,
    parentId: ref.parentId,
    folder: ref.folder,
  });
}

function transferLabel(name: string, done: number, total?: number): string {
  const mb = (n: number) => (n / (1024 * 1024)).toFixed(1);
  return total
    ? t("Downloading {0}… {1} / {2} MB", {0: name, 1: mb(done), 2: mb(total)})
    : t("Downloading {0}… {1} MB", {0: name, 1: mb(done)});
}

/** A stored provider id rendered for a human. Falls back to the raw id, since
 *  a persisted entry can outlive the provider it names. */
function providerLabel(id: string): string {
  return PROVIDER_LABELS[id as ProviderId] ?? id;
}

/** Whether any tab, in either mode, currently holds this document. */
function openInAnyTab(fsPath: string): boolean {
  for (const host of [...cadHosts.values(), ...meshHosts.values()]) {
    if (host.currentFile === fsPath) return true;
  }
  return false;
}

/** Opens a file in the mode the router picks (active mode wins on overlap),
 *  replacing the focused tab's document — "+ New Tab" is the explicit way to
 *  open a second document instead. */
const replaceDocument = documentReplacementQueue();
const pendingOpenHosts = new WeakSet<CadHost | MeshHost>();

/**
 * The large-model guard (roadmap item 34): a CAD-routed file bigger than the
 * mesh summary threshold asks before the kernel starts tessellating it. The
 * mesh route already has its in-viewer summary at the same threshold, and
 * session restore / crash replay use `openPath` directly — neither passes
 * here, so a restore never prompts.
 */
async function confirmLargeOpen(resolved: string, mode: Mode): Promise<boolean> {
  if (!main || main.win.isDestroyed()) return true;
  if (mode === "cad") {
    let size: number;
    try {
      size = fsSync.statSync(resolved).size;
    } catch {
      return true; // unmeasurable: the host's own open error path reports it
    }
    const entry = entryById("kratos.preview.summaryThresholdMb")!;
    const thresholdMb = effective(entry, stateStore.get(entry.storeKey!)) as number;
    if (!isOversizedOpen(size, thresholdMb)) return true;
    const { response } = await dialog.showMessageBox(main.win, {
      type: "warning",
      message: t("Large CAD file"),
      detail: t("{0} is {1} MB. Tessellating it can use a lot of memory and take a while. Open it anyway?", {
        0: path.basename(resolved),
        1: String(sizeMbLabel(size)),
      }),
      buttons: [t("Open anyway"), t("Cancel")],
      defaultId: 1,
      cancelId: 1,
    });
    return response === 0;
  }
  // Mesh route (item 34 remainder): byte size already has the in-viewer
  // summary path, but a dense binary file can be small on disk and huge in
  // the renderer. When the format's header declares counts, estimate from
  // them and ask only when the estimate clears the budget; anything
  // unparseable opens silently, like the byte guard's unmeasurable case.
  let head: string;
  try {
    const fd = fsSync.openSync(resolved, "r");
    try {
      const buf = Buffer.alloc(256 * 1024);
      const read = fsSync.readSync(fd, buf, 0, buf.length, 0);
      head = buf.subarray(0, read).toString("utf8");
    } finally {
      fsSync.closeSync(fd);
    }
  } catch {
    return true;
  }
  const counts = parseHeaderCounts(head, meshExtname(resolved).toLowerCase().replace(/^\./, ""));
  if (!counts) return true;
  const estimate = estimateHeaderBytes(counts);
  if (estimate <= headerBudgetBytes(totalmem())) return true;
  const { response } = await dialog.showMessageBox(main.win, {
    type: "warning",
    message: t("Large mesh file"),
    detail: t("{0} declares about {1} points and {2} cells — roughly {3} MB in the viewer. Open it anyway?", {
      0: path.basename(resolved),
      1: String(counts.points),
      2: String(counts.cells),
      3: String(sizeMbLabel(estimate)),
    }),
    buttons: [t("Open anyway"), t("Cancel")],
    defaultId: 1,
    cancelId: 1,
  });
  return response === 0;
}

async function openFile(fsPath: string, forcedMode?: Mode, external = false): Promise<boolean> {
  if (!main) return false;
  const resolved = path.resolve(fsPath);
  const mode = forcedMode ?? modeForFile(resolved, main.mode());
  if (!mode) {
    reportUnsupported(resolved);
    return false;
  }
  if (!(await confirmLargeOpen(resolved, mode))) return false;
  const tabId = ensureActiveTab(mode);
  const hosts = mode === "cad" ? cadHosts : meshHosts;
  const host = hosts.get(tabId);
  const previous = host?.currentFile;
  if (!host) return Promise.resolve(false);
  pendingOpenHosts.add(host);
  return replaceDocument(
    () => !!main && !main.win.isDestroyed() && hosts.get(tabId) === host && host.currentFile === previous && (external || main.activeTabId(mode) === tabId),
    () => confirmDiscardTab(host),
    () => {
      beginOpen(resolved);
      host.openPath(resolved);
      cloud?.trackIfStaged(resolved);
      if (previous && !openInAnyTab(previous)) cloud?.untrackPath(previous);
      // The sole user-open recents choke point; cancellation never records a file.
      recentFiles.record(resolved, mode);
      logMessage("info", mode, t("Opened {0}", { 0: path.basename(resolved) }));
      main?.setActiveTab(mode, tabId);
      setScreen(mode);
      maybeSyncSharedLayers(resolved);
    },
  ).catch(error => {
    toast("error", error instanceof Error ? error.message : String(error));
    return false;
  }).finally(() => pendingOpenHosts.delete(host));
}

/** Switches screens and keeps the shell's active-screen highlight in sync.
 *  Entering a mode screen guarantees it has at least one tab (creating a
 *  blank one if the user closed all of them), so the mode's viewer is never
 *  left literally empty. */
function setScreen(screen: Screen): void {
  if (!main) return;
  if (screen === "cad" || screen === "mesh") ensureActiveTab(screen);
  main.setScreen(screen);
  refreshMenu();
  sendShell({ type: "screen", screen });
  // The tab strip shows whichever mode screen is active, so it follows every
  // screen switch too. A mode switch also changes which webview needs the
  // current width clearance.
  sendTabs({ type: "screen", screen });
  pushTabsWidth();
  saveSessionSoon();
  if (screen === "cad" || screen === "mesh") {
    const id = main.activeTabId(screen);
    maybeSyncSharedLayers(id ? (screen === "cad" ? cadHosts.get(id)?.currentFile : meshHosts.get(id)?.currentFile) : undefined);
  }
}

/**
 * Reopens the last run's documents, screen and panels. Returns whether anything
 * was restored (the launch-file path below needs to know).
 *
 * Ordering matters, and is why this is called late in the ready block: the
 * panels can only be shown once their services exist, and toasts go nowhere
 * before configureNotifications().
 */
function restoreSession(hasLaunchFile: boolean): boolean {
  if (!main || !restoreEnabled()) return false;
  // Missing files are dropped BEFORE anything opens. Both hosts' openPath() is
  // synchronous and never stats the file — it titles the tab and reloads the
  // view — so a vanished path would otherwise become a ghost tab whose error
  // only ever appears as an in-pane banner, never a toast.
  const loaded = loadSession();
  if (!loaded) return false;
  const { missing } = loaded;
  const state = loaded;
  const fills: PendingCloudTab<CloudRef>[] = [];

  restoring = true;
  try {
    for (const mode of ["cad", "mesh"] as Mode[]) {
      const { slots, activeFile } = state[mode];
      if (slots.length === 0) continue;
      // The blank starter tab this mode was seeded with; without closing it,
      // every launch would leave a leading empty tab behind.
      const starter = main.activeTabId(mode);
      const hosts = mode === "cad" ? cadHosts : meshHosts;
      let focusId: string | undefined;
      for (const { path: file, ref: saved } of slots) {
        const tab = createTab(mode);
        if (saved && cloud) {
          // An evicted cloud document: keep its slot now, fill it once the
          // download lands (restoreCloudTabs). Restore itself stays synchronous.
          const ref: CloudRef = { ...saved, provider: saved.provider as ProviderId };
          pendingCloudTabs.set(tab.id, { mode, path: file, ref });
          fills.push({ tabId: tab.id, path: file, ref });
        } else if (saved) {
          // No cloud layer to fetch it with: same outcome as before — dropped.
          void closeTab(mode, tab.id);
          continue;
        } else {
          // openPath, not openFile: the mode is already known (re-routing a
          // restored .stl through modeForFile could flip it), tabs must be
          // appended rather than replaced, and a restore is not a user open, so
          // it must not touch the recents list.
          hosts.get(tab.id)?.openPath(file);
          // Restore bypasses stage()/stagedPath(), the only other places a staging
          // directory starts being watched — without this a restored cloud tab
          // would show the ☁ mark and silently never upload an edit again.
          cloud?.trackIfStaged(file);
        }
        if (file === activeFile) focusId = tab.id;
      }
      if (starter) void closeTab(mode, starter);
      if (focusId) main.setActiveTab(mode, focusId);
      syncTabs(mode);
    }

    // A launch-time file wins and takes the screen (see the deferred open).
    if (!hasLaunchFile) setScreen(state.screen);

    // These are toggles with no setVisible(bool), hence the guards.
    if (state.terminal && !main.terminalVisible()) toggleTerminal();
    if (state.chat && !main.chatVisible()) toggleChat();
    if (state.jobs && !main.jobsVisible()) toggleJobs();
    if (state.study && !main.studyVisible()) toggleStudy();
    if (state.project && !main.projectVisible()) toggleProject();
    // Both panels focus themselves when shown, so the document the user was
    // last working in gets the focus back.
    if (!hasLaunchFile && (state.screen === "cad" || state.screen === "mesh")) {
      const activeId = main.activeTabId(state.screen);
      const tab = activeId ? main.tabs(state.screen).find((t) => t.id === activeId) : undefined;
      tab?.view.webContents.focus();
    }
  } finally {
    restoring = false;
  }

  if (missing > 0) {
    // The shell page may still be mid-first-load at this point in the launch,
    // and toast() silently drops anything sent before it is up.
    shellToast(
      "warning",
      missing === 1
        ? t("Restored your last session — 1 file could not be found.")
        : t("Restored your last session — {0} files could not be found.", {0: String(missing)})
    );
  }
  if (fills.length) whenShellUp(() => void restoreCloudTabs(fills));
  saveSessionSoon();
  return true;
}

/** Runs `run` once the shell page can show toasts: now, or on its next shellReady. */
const shellUpCallbacks: (() => void)[] = [];
function whenShellUp(run: () => void): void {
  if (shellUp) run();
  else shellUpCallbacks.push(run);
}

/**
 * Fills restored cloud tabs in the background (policy: services/cloudRestore.ts).
 * Deliberately not `openFile`: that replaces the *focused* tab behind a dirty
 * guard and records a recent, while a restore fills a *specific* tab it already
 * made and, like the rest of restore, records nothing.
 */
async function restoreCloudTabs(tabs: PendingCloudTab<CloudRef>[]): Promise<void> {
  const where = (tab: PendingCloudTab<CloudRef>) => pendingCloudTabs.get(tab.tabId);
  await fillCloudTabs(tabs, {
    download: (tab) => downloadCloud(tab.ref),
    tabState: (tab) => {
      const mode = where(tab)?.mode;
      const host = mode ? (mode === "cad" ? cadHosts : meshHosts).get(tab.tabId) : undefined;
      return !host ? "gone" : host.currentFile ? "used" : "untouched";
    },
    open: (tab, staged) => {
      const mode = where(tab)?.mode;
      if (!mode) return;
      (mode === "cad" ? cadHosts : meshHosts).get(tab.tabId)?.openPath(staged);
      cloud?.trackIfStaged(staged);
      syncTabs(mode);
    },
    close: (tab) => {
      const mode = where(tab)?.mode;
      if (mode) void closeTab(mode, tab.tabId);
    },
    settle: (tab) => {
      pendingCloudTabs.delete(tab.tabId);
      saveSessionSoon();
    },
    notify: (event) => {
      if (event.kind === "failed") {
        toast("error", t("Could not open {0}: {1}", {0: event.tab.ref.name, 1: event.message}));
      } else if (event.kind === "used") {
        toast("info", t("{0} finished downloading, but its tab was in use — open it from Recent files.", {0: event.tab.ref.name}));
      } else {
        const label = providerLabel(event.provider);
        toast("warning", event.count === 1
          ? t("Not signed in to {0} — 1 document from your last session was not restored. Reconnect under Settings ▸ Cloud Accounts.", {0: label})
          : t("Not signed in to {0} — {1} documents from your last session were not restored. Reconnect under Settings ▸ Cloud Accounts.", {0: label, 1: String(event.count)}));
      }
    },
    stopped: () => quitting || !main || main.win.isDestroyed(),
  });
}

/** Tells the shell which panels are showing, so the toolbar toggles read as pressed. */
function pushPanels(): void {
  if (!main) return;
  sendShell({ type: "panels", terminal: main.terminalVisible(), chat: main.chatVisible(), study: main.studyVisible(), project: main.projectVisible(), bellUnread: bellUnread() });
}

/** The shell bell's unread count: warnings+errors since the last bell visit. */
const BELL_SEEN_KEY = "outputBellSeenAt";
function bellUnread(): number {
  return unreadWarnings(messageLog.snapshot(), stateStore.get<string>(BELL_SEEN_KEY));
}
let lastBellSent = -1;
messageLog.subscribe((entry) => {
  if (entry.level !== "warn" && entry.level !== "error") return;
  const n = bellUnread();
  if (n !== lastBellSent) {
    lastBellSent = n;
    pushPanels();
  }
});

/** View ▸ Reset Layout (roadmap item 13): the way back from a persisted
 *  window placement nobody remembers choosing — default size centred on the
 *  primary display, unmaximised; the next session save records it. */
function resetLayout(): void {
  if (!main || main.win.isDestroyed()) return;
  const wa = screen.getPrimaryDisplay().workArea;
  const width = Math.min(1360, wa.width);
  const height = Math.min(860, wa.height);
  if (main.win.isMaximized()) main.win.unmaximize();
  main.win.setBounds({
    x: wa.x + Math.round((wa.width - width) / 2),
    y: wa.y + Math.round((wa.height - height) / 2),
    width,
    height,
  });
  main.setPanelSizes(); // back to the default terminal height / sidebar width
  saveSessionSoon();
}

/** Shows/hides the shared terminal panel, attaching the pty session on first use. */
function toggleTerminal(): void {
  if (!main || !terminal) return;
  if (main.screen() === "home" && !main.terminalVisible()) setScreen(main.mode());
  const { view } = main.toggleTerminal();
  terminal.attach(view.webContents);
  outputPanel?.attach(view.webContents);
  outputPanel?.setVisible(main.terminalVisible());
  pushPanels();
  saveSessionSoon();
}

/** Creates (if needed) and opens the folder with the user's instructions, skills and prompts. */
function openAssistantDir(): void {
  const dir = assistantDefs?.ensureUserDir();
  if (dir) void shell.openPath(dir);
}

/** Shows/hides the AI chat sidebar, attaching the chat service on first use. */
function toggleChat(): void {
  if (!main || !chat) return;
  if (main.screen() === "home" && !main.chatVisible()) setScreen(main.mode());
  const { view, visible } = main.toggleChat();
  chat.attach(view.webContents);
  jobs?.setVisible(main.jobsVisible());
  pushPanels();
  if (visible) chat.ensureStarted();
  saveSessionSoon();
}

/** Shows/hides the study panel. Like Jobs it shares the right-hand slot with Chat, so opening it closes them. */
function toggleStudy(): void {
  if (!main || !studyPanel) return;
  if (main.screen() === "home" && !main.studyVisible()) setScreen(main.mode());
  const { view, visible } = main.toggleStudy();
  studyPanel.attach(view.webContents);
  jobs?.setVisible(main.jobsVisible());
  if (visible) void pushWorkflows(); // the view may be new: hand it the current chain
  pushPanels();
  saveSessionSoon();
}

/** Shows/hides the Project panel. It shares the right-hand slot with Chat,
 *  Jobs and Study, so opening it closes them. */
function toggleProject(): void {
  if (!main || !projectPanel) return;
  if (main.screen() === "home" && !main.projectVisible()) setScreen(main.mode());
  const { view, visible } = main.toggleProject();
  projectPanel.attach(view.webContents);
  if (visible) void projectPanel.refresh(); // the view may be new: hand it the current tree
  pushPanels();
  saveSessionSoon();
}

/** View ▸ Command Palette… / Ctrl+Shift+P / Ctrl+K outside a viewer
 *  (roadmap item 12): one searchable list over the native menu, settings,
 *  open tabs, recents, examples and manual pages. */
function screenHelpPath(): string {
  const screen = main!.screen();
  const ctx: HelpContext = screen === "cad" || screen === "mesh" || screen === "home" || screen === "editor" ? screen
    : main!.chatVisible() ? "chat" : "home";
  return helpPath(ctx);
}

function openPalette(): void {
  if (!main) return;
  const win = main;
  void showPalette({
    mainWindow: () => win.win,
    settings: () => registry()
      .map((e) => ({ id: e.id, label: translate(e.label), category: e.category })),
    openSettingsAt: (id) => showSettings(id),
    tabs: () => (["cad", "mesh"] as const).flatMap((mode) =>
      win.tabs(mode).map((tab) => {
        const file = (mode === "cad" ? cadHosts : meshHosts).get(tab.id)?.currentFile;
        return {
          mode,
          tabId: tab.id,
          label: file ? path.basename(file) : t("Untitled"),
          active: win.activeTabId(mode) === tab.id,
        };
      })
    ),
    activateTab: (mode, tabId) => { setScreen(mode); win.setActiveTab(mode, tabId); },
    recents: () => recentFiles.list().map((r) => ({ fsPath: r.path, label: path.basename(r.path), mode: r.mode })),
    helpForScreen: () => screenHelpPath(),
    openHelp: (p) => showManual(p),
    openFile: (p) => void openFile(p),
    examples: () => EXAMPLES.map((x) => ({ id: x.id, label: t(x.label) })),
    openExample: (id) => void openExample(id, __dirname, (p) => openFile(p)),
    openManual: (p) => showManual(p),
    // Viewer commands only while a mode screen is focused: on Home/editor
    // the last mode would otherwise lend its hidden view's commands.
    viewerCatalogue: async () => {
      if (win.screen() !== win.mode()) throw new Error("no focused viewer");
      return focusedViewCatalogue();
    },
    invokeViewerCommand: (id) => invokeFocusedViewCommand(id),
  });
}

function toggleJobs(): void {
  if (!main || !jobs) return;
  if (main.screen() === "home" && !main.jobsVisible()) setScreen(main.mode());
  const { view, visible } = main.toggleJobs();
  jobs.attach(view.webContents);
  jobs.setVisible(visible);
  pushPanels(); // opening Jobs closes Chat (mutually exclusive right-hand views)
  saveSessionSoon();
}

/** Configured meta-server port (falls back to the default on an invalid value). */
function metaServerPort(): number {
  const value = Number(stateStore.get(META_SERVER_KEYS.port, DEFAULT_META_SERVER_PORT));
  return Number.isInteger(value) && value > 0 && value < 65536 ? value : DEFAULT_META_SERVER_PORT;
}

/** Returns the stored bearer token, generating and persisting one on first use. */
async function ensureMetaServerToken(): Promise<string> {
  let token = getSecret(META_SERVER_KEYS.token);
  if (!token) {
    token = randomUUID();
    await setSecret(META_SERVER_KEYS.token, token);
  }
  return token;
}

/** Persists the opt-in and starts/stops the listener (surfaces bind errors). */
async function setMetaServerEnabled(enabled: boolean): Promise<void> {
  if (!metaServer) return;
  if (stateStore.isManaged(META_SERVER_KEYS.enabled)) enabled = stateStore.get<boolean>(META_SERVER_KEYS.enabled)!;
  await stateStore.update(META_SERVER_KEYS.enabled, enabled);
  if (!enabled) {
    await metaServer.disable();
    return;
  }
  await ensureMetaServerToken();
  try {
    await metaServer.enable();
    toast("info", t("MCP server listening on {0}", {0: metaServer.address()}));
  } catch (error) {
    await stateStore.update(META_SERVER_KEYS.enabled, false);
    toast("error", t("MCP server failed to start: {0}", {0: error instanceof Error ? error.message : String(error)}));
  }
}

/** Copies the endpoint URL + bearer token for pasting into an external MCP client. */
async function copyMetaServerConfig(): Promise<void> {
  const token = await ensureMetaServerToken();
  const url = metaServer?.address() ?? `http://127.0.0.1:${metaServerPort()}/mcp`;
  clipboard.writeText(`${url}\nAuthorization: Bearer ${token}`);
  await dialog.showMessageBox({
    type: "info",
    title: t("MCP Server Address Copied"),
    message: t("Endpoint + bearer token copied to the clipboard."),
    detail:
      t("URL: {0}\nHeader: Authorization: Bearer {1}\n\n", {0: url, 1: token}) +
      t("These tools read and write files on disk and can run simulations. Only share this ") +
      t("address and token with a client you trust.\n\n") +
      (projectRoot.explicit()
        ? `Project root: ${projectRoot.explicit()} — note this is a default, not a sandbox: the tools can reach any path the app can.`
        : "No project root is set; the tools can reach any path the app can."),
  });
}

/** Rotates the bearer token, restarting the listener if it is running. */
async function regenerateMetaServerToken(): Promise<void> {
  if (stateStore.isManaged(META_SERVER_KEYS.token)) return;
  await setSecret(META_SERVER_KEYS.token, randomUUID());
  if (metaServer?.isRunning()) {
    await metaServer.disable();
    await metaServer.enable();
  }
  toast("info", t("MCP server token regenerated — update any connected clients."));
}

/** Settings ▸ Open Settings… — also the home card and the chat's gear. */
function openSettings(): void {
  showSettings();
}

app.whenReady().then(() => {
  // The lock loser is on its way out (app.quit() before ready does not
  // reliably suppress this handler) — it must not build a second app.
  if (!gotInstanceLock || headlessCli) return;
  installProtocolHandlers(__dirname);
  configurePicker(__dirname);
  configureAbout(__dirname);
  configureWhatsNew(__dirname);
  configureLicense(__dirname);
  // User keybindings (roadmap item 15): validated once at startup; problems
  // are reported after notifications exist, and listed in the window itself.
  const keybindingsPath = path.join(app.getPath("userData"), "keybindings.json");
  let keybindingOverrides: Record<string, string> = {};
  let keybindingProblems: KeybindingProblem[] = [];
  try {
    const parsed = parseKeybindings(fsSync.readFileSync(keybindingsPath, "utf8"));
    keybindingOverrides = parsed.overrides;
    keybindingProblems = parsed.problems;
  } catch (err) {
    if ((err as { code?: string }).code !== "ENOENT") {
      keybindingProblems = [{ code: "unreadable", detail: err instanceof Error ? err.message : String(err) }];
    }
  }
  configureShortcutsWindow(__dirname, {
    getInit: () => ({ rows: [], problems: keybindingProblems, keybindingsPath }),
    viewerRows: () => {
      const entry = entryById("cadPreview.keymap");
      if (!entry?.storeKey) return [];
      return cadViewerRows(effective(entry, stateStore.get(entry.storeKey)) as Record<string, string>);
    },
    openKeybindings: () => {
      try {
        if (!fsSync.existsSync(keybindingsPath)) fsSync.writeFileSync(keybindingsPath, "{}\n", "utf8");
      } catch { /* the editor open below reports the missing file itself */ }
      void editor?.openPath(keybindingsPath);
    },
  });
  // Before the first view: every preload fetches the theme synchronously.
  configureLocale();
  configureAppearance();
  configurePerformance();
  recovery = new RecoveryService(path.join(app.getPath("userData"), "recovery"));
  main = createMainWindow(__dirname, stateStore.get<number>(UI_ZOOM_KEY, DEFAULT_ZOOM) ?? DEFAULT_ZOOM, {
    onViewCrash,
    onViewUnresponsive: (ref) => { eventLog.event("unresponsive", viewKey(ref)); if (!quitting) unresponsiveGuard.unresponsive(viewKey(ref), ref); },
    onViewResponsive: (ref) => { eventLog.event("responsive", viewKey(ref)); unresponsiveGuard.responsive(viewKey(ref)); },
    // The Edit menu's Undo/Redo describe the focused surface (labels, disabled
    // states), and the Electron menu is static once built — every focus move
    // re-resolves the state and rebuilds only when it differs.
    onFocusChanged: (ref) => {
      focusedViewRef = ref;
      refreshHistoryMenuItems();
    },
    onCycleTab: (dir) => cycleTab(dir),
    onGoToTab: (index) => goToTab(index),
    onPaletteKey: (view) => {
      const win = main;
      if (!win) return false;
      // A focused viewer tab keeps its own Ctrl+K command search.
      const viewerFocused = (["cad", "mesh"] as const).some((mode) => {
        const id = win.activeTabId(mode);
        return !!id && win.tabs(mode).find((tab) => tab.id === id)?.view === view;
      });
      if (viewerFocused) return false;
      openPalette();
      return true;
    },
    onPanelSizesChanged: () => saveSessionSoon(),
  }, (() => {
    // Window bounds restore (roadmap item 13): fitted to the displays that
    // exist now, so a moved/removed monitor never strands the window.
    if (!restoreEnabled()) return undefined;
    const stored = storedSessionWindow();
    if (!stored) return undefined;
    return resolveWindowBounds(stored, screen.getAllDisplays().map((d) => d.workArea));
  })(), restoreEnabled() ? storedSessionPanels() : undefined);
  main.win.setBackgroundColor(windowBackground());
  configureNotifications(sendShell);
  if (keybindingProblems.length > 0) {
    toast("warning", t("Keybindings: {0} problem(s) in keybindings.json — see Help ▸ Keyboard Shortcuts.", { 0: String(keybindingProblems.length) }));
  }
  // The inferred half of the root: the focused document's folder, which is what
  // every consumer used before this concept existed — so with no explicit root
  // nothing changes.
  configureProjectRoot(() => {
    const current = (main?.mode() === "cad" ? activeCadHost() : activeMeshHost())?.currentFile;
    return current ? path.dirname(current) : undefined;
  });

  __configureVscodeShim({
    openWith: async (fsPath, viewType, beside) => {
      const mode = modeForViewType(viewType);
      if (!mode) throw new Error(`Unsupported preview type: ${viewType}`);
      if (beside && main) {
        const hosts = mode === "cad" ? cadHosts : meshHosts;
        const existing = [...hosts].find(([, host]) => host.currentFile && path.resolve(host.currentFile) === path.resolve(fsPath));
        if (existing) { main.setActiveTab(mode, existing[0]); setScreen(mode); return; }
        createTab(mode);
      }
      if (!await openFile(fsPath, mode, beside)) throw new Error("Could not open the owning result");
    },
    openTextDocument: (fsPath) => void editor?.openPath(fsPath),
    openLatestResults,
    // Only the explicit root becomes a workspace folder — see the shim.
    projectRoot: () => projectRoot.explicit(),
    // mesh 3.18.0's workspace.save(uri) — see the shim's own comment. Finds
    // the tab whose current document owns this uri (there is at most one:
    // openPath replaces, never duplicates) and lets it save itself; a uri no
    // open mesh tab owns resolves without doing anything, same as VS Code.
    saveMesh: async (fsPath) => {
      for (const host of meshHosts.values()) {
        if (host.currentFile === fsPath) {
          await host.saveDocument();
          return;
        }
      }
    },
    // mesh 5.41.0's workbench.action.files.revert: VS Code's command targets
    // the active group's active editor, which in KKSS is the active mesh tab.
    // The provider's session recognizes the call it makes itself (to clear the
    // tab dot) and no-ops it; there is nothing to do when no mesh tab is
    // active, exactly as VS Code would find no custom editor to revert.
    revertMesh: async () => {
      await activeMeshHost()?.revertDocument();
    },
    // mesh 5.15.0's kratos.materials.previewTables — the Materials form's
    // Preview tables button routes here through ptController. mesh's own host
    // half (materialsPreview.ts) reads the request or picks a file and opens
    // one plot panel per table over the plot-builder route the Scientific
    // plots menu entry uses, so it gets the same fake ExtensionContext.
    previewMaterialTables: (arg) => previewMaterialTables(createMeshExtensionContext(__dirname), arg),
  });

  for (const mode of ["cad", "mesh"] as Mode[]) {
    ipcMain.on(`${mode}:initialState`, (event) => {
      const orientation = entryById("kratos.flowgraph.splitOrientation")!;
      event.returnValue = {
        mode,
        theme: stateStore.get("sceneTheme", "auto"),
        flowgraphOrientation: effective(orientation, stateStore.get(orientation.storeKey!)),
        tabsWidth: lastTabsWidthCss,
      };
    });
  }

  // One starter tab per mode, mirroring the pre-tabs behavior of both mode
  // views existing (and loading their bundle) from app launch.
  createTab("cad");
  createTab("mesh");

  editor = new EditorService({
    webContents: () => main!.editor.webContents,
    getWindow: () => main!.win,
    showEditor: () => setScreen("editor"),
    onTitle: (fileName, dirty) => sendShell({ type: "title", view: "editor", fileName, dirty }),
    recovery: recovery ? { service: recovery, task: recoveryTask } : undefined,
  });

  // Closing the window is the one destructive path for an unsaved buffer —
  // screen switches only hide the editor/mode views, so they need no guard.
  // mesh 3.18.0 gave its previews the same kind of unsaved-edit tracking the
  // text editor already had; both are checked here rather than in before-quit.
  // The one before-quit hold waits for this prompt to resolve (`closeMayPrompt`),
  // so a cancelled quit never finds its shell already shut down. Dirty tabs (CAD and mesh) are
  // confirmed first, one dialog per dirty tab, sequentially — a Cancel at any
  // point aborts the whole close before the editor is even asked. If the
  // editor is ALSO dirty, its own confirmClose() owns window.destroy() when
  // it finishes (the pendingClose flag); otherwise this destroys the window
  // itself once every mesh tab has resolved.
  main.win.on("close", (event) => {
    if (headlessStopping) return;
    const dirtyTabs = [...cadHosts.values(), ...meshHosts.values()].filter((host) => host.isDirty());
    if (!closeMayPrompt()) return;
    event.preventDefault();
    void (async () => {
      for (const host of dirtyTabs) {
        if (!(await confirmDiscardTab(host))) return;
      }
      if (editor?.isDirty()) {
        void editor.confirmClose();
        return;
      }
      main?.win.destroy();
    })();
  });

  terminal = new TerminalService(
    // Read once per shell, at spawn (a running pty cannot be redirected).
    () => projectRoot.effective(),
    () => {
      if (main?.terminalVisible()) toggleTerminal();
    },
    sshControlPath
  );

  outputPanel = new OutputPanel({
    showMemory: () => stateStore.get<boolean>("output.showMemory", true) ?? true,
    autoReveal: () => stateStore.get<boolean>("output.autoReveal", false) ?? false,
    reveal: () => { if (!main?.terminalVisible()) toggleTerminal(); },
    panelVisible: () => main?.terminalVisible() === true,
  });

  // One McpManager owner, shared by the chat loop and the HTTP meta server, so
  // the three MCP child servers are spawned once (whichever front-end starts first).
  workflows = new WorkflowService({
    root: () => projectRoot.explicit(),
    activeMesh: () => activeMeshHost()?.currentFile ?? undefined,
    runtime: new KratosRuntime(app.getPath("userData")),
    environment: () => ({
      python: stateStore.get<string>("kratos.pythonPath", "") || defaultPythonPath(process.platform),
      threads: stateStore.get<number>("kratos.threads", 0),
      mpiRanks: stateStore.get<number>("kratos.mpiRanks", 0),
      env: { ...externalProcessEnv(process.env), ...kratosEnvDelta() },
      bundledPython: process.env.KKSS_KRATOS_PYTHON,
      installPath: stateStore.get<string>("kratos.installPath", "") || undefined,
      extraEnv: stateStore.get<Record<string, string>>("kratos.extraEnv", {}) ?? {},
    }),
    open: async (file) => { await openFile(file); },
    captureView: () => captureFocusedView(),
    viewCatalogue: () => focusedViewCatalogue(),
    printHtmlToPdf: (html) => printHtmlToPdf(html),
    invokeViewCommand: (id, args) => invokeFocusedViewCommand(id, args),
    changed: () => { sessionJournal?.record("queue", "workflow/queue updated"); void pushWorkflows(); },
    templatesDir: () => path.join(app.getPath("userData"), "templates"),
    callMcpTool: (name, args) => mcpHub?.ensureStarted().callToolRaw(name, args) ?? Promise.resolve({ isError: true, content: [{ type: "text", text: "MCP manager is unavailable." }] }),
    remote: () => { const host = kratosRemoteHost(); return host ? { host, ssh: spawnSsh } : undefined; },
    scheduler: () => schedulerConfig(),
    toolReady: (key) => mcpHub?.statuses().some(status => status.key === key && status.state === "ready") ?? false,
    mergedRuns: async () => { await jobs?.refreshRuns(); return jobs?.mergedRuns() ?? []; },
    prepareQueue: async () => {
      if (!mcpHub) throw new Error("MCP manager is unavailable.");
      await waitForServers(mcpHub, ["cad", "mesh"]);
    },
  });
  // User- and project-configured MCP servers (the sidebar's manager). The
  // project half is keyed on the *explicit* root only — see folderTrustCore.ts.
  userServers = new UserServerStore({
    get: (key) => stateStore.get(key),
    update: (key, value) => stateStore.update(key, value),
    isManaged: (key) => stateStore.isManaged(key),
    getSecret,
    setSecret,
    explicitRoot: () => projectRoot.explicit(),
    env: () => process.env,
    now: () => Date.now(),
  });
  mcpHub = new McpHub(__dirname, userServers);
  // Text-only definitions: the user's `<userData>/assistant` plus, once the
  // project folder is trusted, its `.kkss/assistant`. `app__skill_load` joins the
  // workflow tools in the one app-tool registry.
  assistantDefs = new AssistantDefsStore({
    userDir: path.join(app.getPath("userData"), "assistant"),
    enabled: () => stateStore.get<boolean>("llmAssistantDefs", true) !== false,
    trustedProjectFiles: () => userServers?.trustedProjectFiles() ?? {},
    onProjectChange: (listener) => userServers?.onChange(listener),
  });
  const sessionJournal = new SessionJournal();
  const busyReason = (): string | undefined => {
    if (hasActiveDialog()) return "a native dialog is open";
    if (chat?.hasPendingApproval()) return "the chat assistant is waiting for tool approval";
    if (replaceDocument.isRunning()) return "a document open/replace is in progress";
    return undefined;
  };
  registerAppTools([...workflows.tools(), ...assistantDefs.tools(), ...outputTools(), sessionJournal.tool(busyReason)]);
  // Lifecycle hooks: commands the user (or a trusted project folder) runs around
  // tool calls and turns. One engine shared by the sidebar and the HTTP endpoint,
  // so its children are tracked — and killed at quit — in one place.
  hookEngine = new HookEngine({
    userDir: path.join(app.getPath("userData"), "assistant"),
    enabled: () => stateStore.get<boolean>("llmHooks", true) !== false,
    trustedProjectFiles: () => userServers?.trustedProjectFiles() ?? {},
    onProjectChange: (listener) => userServers?.onChange(listener),
    projectRoot: () => projectRoot.explicit(),
    // The SDK's minimal environment, not process.env: a project file must not
    // be able to read the host's variables by running a command.
    baseEnv: () => getDefaultEnvironment(),
    log: (message) => console.warn("[hooks]", message),
  });
  studyPanel = new StudyPanelService({
    hide: () => { if (main?.studyVisible()) toggleStudy(); },
    select: async (studyId, runId) => {
      const r = await callAppTool("app__study_select", { studyId, ...(runId ? { runId } : {}) });
      if (r.isError) throw new Error(r.content.map((b) => (b.type === "text" ? b.text : "")).join(" "));
    },
    open: async (studyId, stage, runId) => {
      const r = await callAppTool("app__study_open", { studyId, stage, ...(runId ? { runId } : {}) });
      if (r.isError) throw new Error(r.content.map((b) => (b.type === "text" ? b.text : "")).join(" "));
    },
    fail: (message) => toast("error", message),
  });
  projectPanel = new ProjectPanelService({
    hide: () => { if (main?.projectVisible()) toggleProject(); },
    load: async () => {
      const root = projectRoot.explicit();
      if (!root || !workflows) return { type: "state", hasProject: false, entries: [] };
      const tree = await workflows.projectTree() as { entries: import("./services/projectTreeCore").ProjectTreeEntry[]; truncated: boolean };
      const project = await workflows.store().read().catch(() => null);
      const active = project?.studies.find(s => s.id === project.activeStudyId);
      return { type: "state", hasProject: true, truncated: tree.truncated, entries: tree.entries, ...(active ? { activeStudy: { id: active.id, name: active.name } } : {}) };
    },
    attach: async (rel) => {
      const root = projectRoot.explicit();
      if (!root || !workflows) throw new Error("No explicit project folder is set, so there is no study to attach to.");
      const project = await workflows.store().read();
      const study = project?.studies.find(s => s.id === project.activeStudyId);
      if (!study) throw new Error("Select a study on Home first, then attach documents to it from here.");
      const abs = path.join(root, rel);
      const tool = modeForFile(abs, "cad") === "mesh" ? "app__study_attach_mesh" : "app__study_relink_source";
      const result = tool === "app__study_attach_mesh"
        ? await callAppTool(tool, { studyId: study.id, meshPath: abs })
        : await callAppTool(tool, { studyId: study.id, sourcePath: abs });
      if (result.isError) throw new Error(result.content.map(b => (b.type === "text" ? b.text : "")).join(" "));
      toast("info", t("Attached {0} to {1}.", { 0: rel, 1: study.name }));
      void projectPanel?.refresh();
    },
    open: async (rel) => { await openFile(path.join(projectRoot.explicit() ?? "", rel)); },
    reveal: (rel) => { shell.showItemInFolder(path.join(projectRoot.explicit() ?? "", rel)); },
    rename: async (rel, name) => {
      const root = projectRoot.explicit();
      if (!root) throw new Error("No explicit project folder is set.");
      const abs = path.join(root, rel);
      const open = [...cadHosts.values(), ...meshHosts.values()].some(h => h.currentFile === abs);
      if (open) throw new Error(`${rel} is open in a tab — close it before renaming.`);
      const dir = path.dirname(abs);
      const dirNames = await fsSync.promises.readdir(dir).catch(() => []);
      const plan = planDocumentRename(dirNames, rel, name);
      if ("error" in plan) throw new Error(plan.error);
      for (const move of plan.moves) await fsSync.promises.rename(path.join(root, move.from), path.join(root, move.to));
      // Study references follow the rename (same bytes, new path + file name).
      if (workflows) {
        await workflows.store().update(project => {
          for (const study of project.studies) {
            if (study.source.kind === "project" && study.source.path === rel) study.source = { ...study.source, path: plan.moves[0].to };
            if (study.mesh?.kind === "project" && study.mesh.path === rel) study.mesh = { ...study.mesh, path: plan.moves[0].to };
          }
          return project;
        }).catch(() => undefined);
      }
      toast("info", t("Renamed {0} to {1}.", { 0: rel, 1: plan.moves[0].to }));
      void projectPanel?.refresh();
    },
    trash: async (rel) => {
      const root = projectRoot.explicit();
      if (!root) throw new Error("No explicit project folder is set.");
      const abs = path.join(root, rel);
      const open = [...cadHosts.values(), ...meshHosts.values()].some(h => h.currentFile === abs);
      if (open) throw new Error(`${rel} is open in a tab — close it before deleting.`);
      const dirNames = await fsSync.promises.readdir(path.dirname(abs)).catch(() => []);
      const { files } = planDocumentFiles(dirNames, rel);
      let trashed = true;
      for (const file of files) {
        const abs = path.join(root, file);
        try {
          await shell.trashItem(abs);
          if (fsSync.existsSync(abs)) trashed = false;
        } catch {
          trashed = false;
        }
        if (!trashed) await fsSync.promises.rm(abs, { force: true });
      }
      toast("info", trashed
        ? t("Moved {0} to the trash.", { 0: files[0] })
        : t("Deleted {0} permanently (no trash available).", { 0: files[0] }));
      void projectPanel?.refresh();
    },
    fail: (message) => toast("error", message),
  });
  projectWatch = new ProjectWatchService({ onChange: () => void projectPanel?.refresh() });
  projectWatch.setRoot(projectRoot.explicit());
  jobs = new JobsService({
    hub: mcpHub,
    hide: () => { if (main?.jobsVisible()) toggleJobs(); },
    changed: (active, visible, stale) => {
      if (main && !main.shell.webContents.isDestroyed())
        main.shell.webContents.send("shell:toWebview", { type: "jobs", active, visible, stale });
    },
    notify: (job) => {
      shellToast(job.state === "failed" ? "error" : "info", `Kratos: ${path.basename(job.case_dir)} ${job.state}.`);
      const notice = jobNotice(job, path.basename(job.case_dir));
      if (notice) osNotify(notice, osNotifyDeps);
    },
    queueRuns: async () => queueRunsOf(((await workflows?.snapshot()) as { project?: unknown } | undefined)?.project),
    meshRuns: () => meshRunsOf(runs?.list() ?? []),
    cancelQueueTask: async (taskId) => { await callAppTool("app__queue_cancel", { taskId }); },
    stopMeshRun: async (id) => { await runs?.stop(id); },
    reviewRun: (studyId, runId) => {
      setScreen("home");
      void callAppTool("app__study_select", { studyId, runId }).then(() => pushWorkflows());
    },
  });

  // Upgrade decision, taken once: a server that was already set up keeps
  // running every tool ("all"); a fresh install starts read-only.
  const migratedAccess = metaAccessMigration(
    stateStore.get(META_SERVER_KEYS.access),
    stateStore.get(META_SERVER_KEYS.enabled) === true || !!getSecret(META_SERVER_KEYS.token),
    stateStore.get(META_ACCESS_MIGRATED_KEY) === true
  );
  if (migratedAccess) void stateStore.update(META_SERVER_KEYS.access, migratedAccess);
  void stateStore.update(META_ACCESS_MIGRATED_KEY, true);

  metaServer = new MetaMcpServer({
    hub: mcpHub,
    version: app.getVersion(),
    port: metaServerPort,
    token: () => getSecret(META_SERVER_KEYS.token),
    hooks: hookEngine ?? undefined,
    busy: busyReason,
    access: () => ({
      access: readMetaAccess(stateStore.get(META_SERVER_KEYS.access)),
      allowedWrites: normalizeAllowedWrites(stateStore.get(META_SERVER_KEYS.allowedWrites)),
    }),
  });

  // One CloudService for the whole app: it owns the three providers, the
  // staging cache (whose manifest is a JsonStore, flushed on will-quit) and the
  // sync engine's directory watchers. Per-tab instances would each keep their
  // own watcher over the same directory and upload the same bytes N times.
  cloud = new CloudService(undefined, {
    onConflict: (name, providerLabel) => osNotify(conflictNotice(name, providerLabel), osNotifyDeps),
  });

  chat = new ChatService({
    hub: mcpHub,
    userServers,
    assistantDefs: assistantDefs ?? undefined,
    openAssistantDir,
    hooks: hookEngine ?? undefined,
    chatsDir: path.join(app.getPath("userData"), "chats"),
    projectRoot: () => projectRoot.explicit(),
    currentFiles: () => ({
      workflowContext: workflows?.context(),
      nextStep: activeNextStep,
      cad: [...cadHosts.values()].map((h) => h.currentFile).filter((f): f is string => !!f),
      mesh: [...meshHosts.values()].map((h) => h.currentFile).filter((f): f is string => !!f),
      activeCad: activeCadHost()?.currentFile,
      activeMesh: activeMeshHost()?.currentFile,
      projectRoot: projectRoot.explicit(),
      kratosHost: kratosRemoteHost(),
      viewRestored: lastViewRestoreAt,
      externallyChanged: docWatcher.externallyChangedFiles(),
      selection: focusedSelection()?.selection,
      selectionMode: focusedSelection()?.mode,
      // A staged path is valid for this session but not stable across them, so
      // the assistant is told which documents are cloud-backed rather than
      // being left to assume every path it sees is durable.
      cloud: cloud?.describeAll([
        ...[...cadHosts.values()].map((h) => h.currentFile),
        ...[...meshHosts.values()].map((h) => h.currentFile),
      ].filter((f): f is string => !!f)),
    }),
    openSettings,
    onHide: () => {
      if (main?.chatVisible()) toggleChat();
    },
  });

  const menuDeps: Parameters<typeof installMenu>[0] = {
    main,
    activeCadHost,
    activeMeshHost,
    editor,
    setScreen,
    newTab,
    closeTab,
    toggleTerminal,
    openPalette,
    toggleChat,
    toggleJobs,
    toggleStudy,
    toggleProject,
    zoom: {
      stepIn: () => stepUiZoom(1),
      stepOut: () => stepUiZoom(-1),
      reset: () => setUiZoom(DEFAULT_ZOOM),
    },
    resetLayout: () => resetLayout(),
    spaceMouseConnected: () => activeCadHost()?.isSpaceMouseConnected() ?? false,
    toggleSpaceMouse: () => activeCadHost()?.toggleSpaceMouse(),
    projectRoot: {
      current: () => projectRoot.explicit(),
      isSet: () => projectRoot.isSet(),
      choose: () => void chooseProjectRoot(),
      clear: () => projectRoot.clear(),
    },
    recentFiles: {
      list: () => recentFiles.list(),
      // Each entry reopens in the mode it was recorded under, rather than the
      // old mesh-only hardcoding. A cloud row goes through the staging layer,
      // which reuses the local copy when it survived and re-downloads when the
      // cache evicted it.
      open: (fsPath, mode) => openRecentEntry(fsPath, mode),
      clear: () => recentFiles.clear(),
    },
    cloud: {
      statuses: () => cloud?.statuses() ?? [],
      isConnected: () => cloud?.isConnected() ?? false,
      redirectHint: (id) => cloud?.redirectHint(id) ?? "",
      setClientId: (id, value) => void cloud?.setClientId(id, value),
      setClientSecret: (id, value) => void cloud?.setClientSecret(id, value),
      connect: (id) => void cloud?.connect(id),
      disconnect: (id) => void disconnectCloud(id),
      openFromCloud: () => void openFromCloud(),
      remoteHosts: () => cloud?.remoteHosts() ?? [],
      openRemote: () => void openRemote(),
      openRemoteShell: (host) => void openRemoteShell(host),
      saveNow: () => void cloud?.saveNow(),
      cacheLimitMb: () => cloud?.cacheLimitMb() ?? 0,
      setCacheLimitMb: (value) => void cloud?.setCacheLimitMb(value),
      clearCache: () => void clearCloudCache(),
    },
    openSettings,
    // The same check protocol.ts's mesh page rewrite uses, so the View menu's
    // "unavailable" note and the viewer's actual fallback cannot disagree.
    meshRendererRuntime: () => rendererAssetsPresent(__dirname),
    exportDiagnostics: () => void exportDiagnostics({ statuses: () => mcpHub?.statuses?.(), runFiles: () => workflows?.runDiagnostics() ?? Promise.resolve([]) }),
    reportIssue: () => void reportAppIssue(),
    exportProjectArchive: () => void exportProjectArchive(workflows),
    importProjectArchive: () => void importProjectArchive(workflows, projectRoot),
    contextHelp: () => {
      const screen = main!.screen();
      // A focused viewer panel (the `panelFocused` embedder reports) names
      // its guide section; anything else falls back to the screen's page.
      if (screen === "cad" || screen === "mesh") {
        const host = screen === "cad" ? activeCadHost() : activeMeshHost();
        const panel = modePanelFor(screen, host?.focusedPanel());
        if (panel) {
          showManual(panelHelpPath(panel));
          return;
        }
      }
      showManual(screenHelpPath());
    },
    openExample: (id) => void openExample(id, __dirname, (p) => openFile(p)),
    metaServer: {
      enabled: () => stateStore.get(META_SERVER_KEYS.enabled, false) ?? false,
      setEnabled: (enabled) => void setMetaServerEnabled(enabled),
      copyConfig: () => void copyMetaServerConfig(),
      regenerateToken: () => void regenerateMetaServerToken(),
    },
    // The focused surface's history report for the Edit menu's Undo/Redo —
    // resolved per build in editMenuState() above.
    historyState: () => editMenuState(),
    keybindings: keybindingOverrides,
  };
  refreshMenu = () => installMenu(menuDeps);
  refreshMenu();
  // Baseline the fingerprint with the first real build, so a focus event that
  // re-resolves to the same state does not rebuild for nothing.
  lastHistoryFingerprint = JSON.stringify(editMenuState());
  // The OS can toggle full screen itself (title-bar button, F11 on some desktops).
  main.win.on("enter-full-screen", () => refreshMenu());
  main.win.on("leave-full-screen", () => refreshMenu());
  configureSettings(__dirname, {
    setZoom: (factor) => setUiZoom(factor),
    checkSimulationEnvironment: () => { void checkSimulationEnvironment(); },
    projectRoot: {
      explicit: () => projectRoot.explicit(),
      choose: () => void chooseProjectRoot(),
      clear: () => projectRoot.clear(),
    },
    metaServer: menuDeps.metaServer,
    cloud: menuDeps.cloud,
    assistantDefs: { openFolder: openAssistantDir },
    assistantMcp: {
      open: () => {
        if (!main?.chatVisible()) toggleChat();
        chat?.openMcpManager();
      },
      status: () => ({
        servers: userServers?.userServers().length ?? 0,
        project: userServers?.projectInfo().state ?? "none",
        managed: userServers?.managed() ?? false,
      }),
    },
    restartKratos: () => {
      void mcpHub?.restartKratos();
      toast("info", t("Restarting the Kratos tools with the current environment."));
    },
    sshSessions: {
      statusText: () => {
        const rows = sshControlStatus();
        if (!rows.length) return t("No shared SSH session has been started this session. Open a remote shell and sign in to create one.");
        return rows
          .map((r) => t("{0} — socket {1} ({2})", { 0: r.host, 1: r.socket, 2: r.present ? t("present") : t("absent") }))
          .join("\n");
      },
    },
  });
  // The native menu's quick toggles mirror registry settings, and an Electron
  // menu is static once built — so a change from the Settings page (or the
  // shim) rebuilds it. Only registry keys: mesh's globalState and the session
  // also write through the store and must not rebuild the menu on every write.
  const settingKeys = new Set(registry().map((e) => e.storeKey).filter((k): k is string => !!k));
  stateStore.onDidChange((key) => {
    if (settingKeys.has(key)) installMenu(menuDeps);
    if (key === "llmAssistantDefs") assistantDefs?.emit();
    if (key === "llmHooks") hookEngine?.emit();
    if (key === META_SERVER_KEYS.access || key === META_SERVER_KEYS.allowedWrites) metaServer?.refreshTools();
    if (["kratos.pythonPath", "kratos.installPath", "kratos.extraEnv", "kratos.threads", "kratos.mpiRanks"].includes(key)) runs?.requestCapabilityRefresh();
    // The renderer is read when a preview's PAGE loads, so a change cannot
    // reach a scene already on screen (upstream says the same and shows the
    // same note). Announced here rather than from the menu's click, so the
    // Settings page and the View ▸ 3D Renderer radio cannot disagree about
    // whether the user was told.
    if (key === "meshRibbon" || key === "cadRibbon") {
      toast("info", t("The ribbon setting applies to previews and models opened from now on."));
    }
    if (key === "kratos.preview.renderer") {
      toast("info", t("The 3D renderer applies to mesh previews opened from now on; reopen a preview to switch it."));
    }
    // One Navigation Preset for both viewers (roadmap item 19): CAD reads it
    // on its next open; mesh previews take it live via setNavPreset.
    if (key === "cadNavigationPreset") {
      for (const host of meshHosts.values()) host.applyNavPreset();
    }
  });
  // An Electron menu is static once built, so the Open Recent submenu only
  // tracks the store by rebuilding the whole template. `record()` fires once
  // per file open and `clear()` once per click, so this is not a hot path.
  recentFiles.onDidChange(() => {
    installMenu(menuDeps);
    pushRecents();
  });
  // Connect/disconnect changes the Cloud Accounts status rows and whether
  // File ▸ Open from Cloud… is enabled — same static-menu reason as above.
  cloud?.onDidChange(() => {
    installMenu(menuDeps);
    refreshSettingsRows();
  });
  // The root shows in the File menu's label, and changes how recents describe
  // their folders, so both surfaces are rebuilt with it.
  projectRoot.onDidChange(() => {
    void projectPanel?.refresh();
    projectWatch?.setRoot(projectRoot.explicit());
    userServers?.reloadProject();
    installMenu(menuDeps);
    refreshSettingsRows();
    pushProjectRoot();
    pushRecents();
    void pushWorkflows();
  });

  // Honor the persisted opt-in on startup.
  if (stateStore.get(META_SERVER_KEYS.enabled, false)) void setMetaServerEnabled(true);

  // Reopen the last session (same "honor what was persisted" shape as above).
  // The launch file is resolved first because a restore must yield the screen
  // to it — but it is still opened by the single deferred open at the end.
  restoreSession(launchQueue.size > 0);

  // Off the launch critical path: report anything a crash or a timed-out drain
  // left unsynced, then trim the staging cache. Eviction must never take a file
  // that is open in a tab or named by the stored session, or a later restore
  // would find its documents gone.
  setTimeout(() => {
    cloud?.reportUnsynced();
    const keep = [
      ...[...cadHosts.values()].map((h) => h.currentFile),
      ...[...meshHosts.values()].map((h) => h.currentFile),
      ...sessionPaths(),
    ].filter((f): f is string => !!f);
    void cloud?.evict(keep);
  }, CLOUD_STARTUP_DELAY_MS);

  ipcMain.on("app:dropFile", (event, file: unknown) => {
    if (!main) return;
    const paths = (Array.isArray(file) ? file : [file]).filter(
      (p): p is string => typeof p === "string" && path.isAbsolute(p)
    );
    if (!paths.length) return;
    const views = [main.home, main.shell, ...main.tabs("cad").map(tab => tab.view), ...main.tabs("mesh").map(tab => tab.view)];
    if (!views.some(view => view.webContents === event.sender)) return;
    void (async () => {
      // First file through the guarded replace path (dirty prompt included);
      // the rest each in their own new tab — appending never discards, so no
      // prompt, but recents and cloud staging track them like any user open.
      await openFile(paths[0]);
      for (const extra of paths.slice(1)) {
        const mode = modeForFile(extra, main!.mode());
        if (!mode) {
          reportUnsupported(extra);
          continue;
        }
        const tab = createTab(mode);
        const host = (mode === "cad" ? cadHosts : meshHosts).get(tab.id);
        if (!host) continue;
        host.openPath(extra);
        cloud?.trackIfStaged(extra);
        recentFiles.record(extra, mode);
        syncTabs(mode);
      }
    })();
  });

  ipcMain.on("home:toHost", (_event, raw) => {
    if (_event.sender !== main?.home.webContents) return;
    const msg = raw as HomeToHost;
    if (!main) return;
    if (msg.type === "homeReady") {
      // The home page may finish loading long after a recents change (or after
      // a crash reload) — replay it, the same way shellReady replays below.
      pushRecents();
      pushProjectRoot();
      void pushWorkflows();
      void pushRecovery();
      return;
    }
    if (msg.type === "recoveryRestore" || msg.type === "recoveryShow" || msg.type === "recoveryDiscard") {
      const item = typeof msg.key === "string" ? recoveryListed.get(msg.key) : undefined;
      if (!item) return;
      if (msg.type === "recoveryRestore") void restoreRecovery(msg.key);
      else if (msg.type === "recoveryShow") shell.showItemInFolder(item.entry.originalPath && fsSync.existsSync(item.entry.originalPath) ? item.entry.originalPath : path.join(item.directory, item.files[0]));
      else void recovery?.discard(item).then(pushRecovery);
      return;
    }
    if (msg.type === "checkEnvironment") { void checkSimulationEnvironment(); return; }
    if (msg.type === "workflow") {
      void callAppTool(msg.tool, msg.args).then((result) => {
        if (result.isError) sendHome({ type: "workflowError", message: result.content.filter((b) => b.type === "text").map((b) => b.text).join("\n") });
        else {
          const value = result.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
          try { sendHome({ type: "workflowResult", value: JSON.parse(value) as unknown }); }
          catch { sendHome({ type: "workflowResult", value }); }
        }
        void pushWorkflows();
      }).catch(error => sendHome({ type: "workflowError", message: String(error) }));
      return;
    }
    if (msg.type === "queueTaskOutput") {
      if (typeof msg.taskId === "string" && msg.taskId) {
        void workflows?.queueTaskOutput(msg.taskId, { offset: typeof msg.offset === "number" ? msg.offset : undefined })
          .then((value) => sendHome({ type: "queueTaskOutput", value }))
          .catch((error) => sendHome({ type: "queueTaskOutput", value: { taskId: msg.taskId, error: String(error) } }));
      }
      return;
    }
    if (msg.type === "wizardStart") {
      if (msg.kind === "example" || msg.kind === "own") void wizardStart(msg.kind, msg.id);
      return;
    }
    if (msg.type === "installKratosSolver") { void installKratosSolver(); return; }
    if (msg.type === "retrySimulationTools") {
      void mcpHub?.retryKratos(msg.install).catch((error) => sendHome({ type: "workflowError", message: String(error) }));
      return;
    }
    if (msg.type === "openRecent") {
      openRecentEntry(msg.path, msg.mode);
      return;
    }
    if (msg.type === "clearRecents") {
      recentFiles.clear();
      return;
    }
    if (msg.type === "chooseProjectRoot") {
      void chooseProjectRoot();
      return;
    }
    if (msg.type === "clearProjectRoot") {
      projectRoot.clear();
      return;
    }
    if (msg.type !== "action") return;
    switch (msg.action) {
      case "preprocessing":
        setScreen("cad");
        break;
      case "postprocessing":
        setScreen("mesh");
        break;
      case "editor":
        void editor?.open();
        break;
      case "settings":
        openSettings();
        break;
      case "help":
        showAbout();
        break;
    }
  });

  ipcMain.on("shell:toHost", (_event, raw) => {
    const msg = raw as ShellToHost;
    if (!main || main.win.isDestroyed()) return;
    switch (msg.type) {
      case "shellReady":
        jobs?.publish();
        pushPanels();
        shellUp = true;
        shellUpCallbacks.splice(0).forEach((run) => run());
        // The shell page may finish loading after a CLI file-open already ran
        // (or after a reload) — replay the current screen + zoom. Tab strips
        // replay from the tabs page's own tabsReady handshake below.
        sendShell({ type: "screen", screen: main.screen() });
        sendShell({ type: "zoom", factor: main.zoom() });
        pushProjectRoot();
        if (deferredShellToast) {
          toast(deferredShellToast.kind, deferredShellToast.text, deferredShellToast.action);
          deferredShellToast = undefined;
        }
        break;
      case "setMode":
        setScreen(msg.mode);
        break;
      case "goHome":
        setScreen("home");
        break;
      case "toggleTerminal":
        toggleTerminal();
        break;
      case "toggleJobs":
        if (_event.sender === main.shell.webContents) toggleJobs();
        break;
      case "toggleStudy":
        if (_event.sender === main.shell.webContents) toggleStudy();
        break;
      case "toggleProject":
        if (_event.sender === main.shell.webContents) toggleProject();
        break;
      case "bellOpened": {
        if (_event.sender !== main.shell.webContents) break;
        void stateStore.update(BELL_SEEN_KEY, new Date().toISOString());
        lastBellSent = 0;
        if (!main.terminalVisible()) toggleTerminal();
        outputPanel?.showWarnings();
        pushPanels();
        break;
      }
      case "toggleChat":
        toggleChat();
        break;
      case "editCurrentFile": {
        const host = main.mode() === "cad" ? activeCadHost() : activeMeshHost();
        if (host?.currentFile) void editor?.openPath(host.currentFile);
        else toast("warning", t("No file open in the current mode — use Open… first."));
        break;
      }
      case "openFile": {
        if (main.mode() === "cad") {
          const tabId = ensureActiveTab("cad");
          void cadHosts.get(tabId)?.openFileDialog();
        } else {
          void openMesh(); // mesh/src/meshExport openMesh → dialog → openWith hook
        }
        break;
      }
      case "setZoom":
        setUiZoom(msg.factor);
        break;
      case "toastButton":
        handleToastButton(msg.id, msg.button);
        break;
      case "chooseProjectRoot":
        void chooseProjectRoot();
        break;
    }
  });

  ipcMain.on("tabs:toHost", (_event, raw) => {
    const msg = raw as TabsToHost;
    if (!main || main.win.isDestroyed()) return;
    if (_event.sender !== main.tabStrip.webContents) return;
    switch (msg.type) {
      case "tabsReady":
        // The tabs page may finish loading after tabs already opened (or after
        // a reload) — replay the current screen + both strips, like shellReady.
        sendTabs({ type: "screen", screen: main.screen() });
        syncTabs("cad");
        syncTabs("mesh");
        break;
      case "newTab":
        newTab(msg.mode);
        break;
      case "closeTab":
        void closeTab(msg.mode, msg.tabId);
        break;
      case "selectTab":
        selectTab(msg.mode, msg.tabId);
        break;
      case "tabContextMenu":
        showTabContextMenu(msg.mode, msg.tabId);
        break;
      case "tabsWidth":
        lastTabsWidthCss = msg.width;
        main.setTabsWidth(msg.width);
        pushTabsWidth();
        break;
    }
  });

  // Shows the "What's New" changelog once per version bump (silent on a fresh
  // install and under the e2e smoke test — see services/whatsNew.ts).
  checkForNewVersion();

  // Each external open gets an empty tab, preserving restored and active work.
  reportUnsupported(...startupUnsupported);
  // Interrupted-session work is offered, never applied: a toast points at the
  // Home notice, which keeps the entries until the user decides.
  void pushRecovery().then(() => {
    if (recoveryListed.size > 0) toast("warning", t("Unsaved work from an interrupted session was found."), { label: t("Review"), run: () => setScreen("home") });
  }).catch(error => console.error("Recovery scan failed", error));
  exampleQueue.ready(request => {
    if (!isExampleId(request.id)) {
      const known = EXAMPLES.map(e => e.id).join(", ");
      console.error(`Unknown example "${request.id}". Known examples: ${known}.`);
      toast("error", t("Unknown example {0}. Known examples: {1}.", { 0: request.id, 1: known }));
      return;
    }
    const into = request.into ?? (request.source === "cli" ? freshExampleRoot(app.getPath("documents"), request.id) : undefined);
    void openExample(request.id, __dirname, p => openFile(p), into);
  });
  launchQueue.ready(file => {
    const mode = modeForFile(file, main!.mode());
    if (!mode) return;
    const host = mode === "cad" ? activeCadHost() : activeMeshHost();
    if (host && (host.currentFile || pendingOpenHosts.has(host))) createTab(mode);
    void openFile(file, mode, true);
  });
});

let headlessStopping = false;
let headlessPrepared = false;
let headlessExitCode = 0;
async function stopHeadless(): Promise<void> {
  if (headlessStopping) return;
  headlessStopping = true;
  const timeout = setTimeout(() => { console.error("Headless shutdown exceeded its persistence budget"); app.exit(1); }, 29000);
  const failures = await prepareHeadlessShutdown([
    ...[...cadHosts.values()].map(host => () => host.flushSidecars()),
    ...[...meshHosts.values()].filter(host => host.isDirty()).map(host => () => host.saveForShutdown(path.join(app.getPath("userData"), "recovery"))),
    () => editor?.saveForShutdown(path.join(app.getPath("userData"), "recovery")) ?? Promise.resolve(),
  ], async () => {
    // Awaited even when the cloud drain rejects: quit goes on to `will-quit`
    // either way, and a shell still exiting must not outlive it.
    const shell = terminal?.shutdown() ?? Promise.resolve();
    try {
      if (cloud?.hasPending()) await Promise.race([
        cloud.flushPending(),
        new Promise<void>((_, reject) => setTimeout(() => reject(new Error("Cloud upload drain timed out; pending uploads retained")), CLOUD_DRAIN_TIMEOUT_MS)),
      ]);
    } finally {
      await shell;
    }
  });
  quitDrainAttempted = true;
  if (failures.length) { headlessExitCode = 1; console.error("Headless persistence failures:", failures); }
  if (app.isReady()) {
    if (main) saveSession(currentSession());
    try { await stateStore.flush(); } catch (error) { headlessExitCode = 1; console.error("State flush failed", error); }
  }
  headlessPrepared = true;
  clearTimeout(timeout);
  app.quit();
}
if (process.env.KKSS_HEADLESS === "1") {
  process.on("SIGTERM", () => void stopHeadless());
  process.on("SIGINT", () => void stopHeadless());
  void app.whenReady().then(async () => {
    if (headlessStopping) return;
    const token = process.env.KKSS_CONTROL_TOKEN;
    if (!token) return;
    const controlPort = Number(process.env.KKSS_CONTROL_PORT ?? 6083);
    if (!Number.isInteger(controlPort) || controlPort < 1 || controlPort > 65535) throw new Error("KKSS_CONTROL_PORT must be an integer from 1 to 65535");
    await startHeadlessControl(token, controlPort, () => {
      const snapshot = jobs?.snapshot();
      const local = runs?.list() ?? [];
      return {
        ready: !!main && !!editor, connectedBrowsers: 0, shuttingDown: headlessStopping,
        jobs: (snapshot?.jobs.filter(j => ['queued', 'running'].includes(j.state)).length ?? 0) + local.filter(r => ['starting', 'running'].includes(r.status)).length,
        unknownJobs: !jobs || !!snapshot?.stale || !!snapshot?.loading || !!snapshot?.error || local.some(r => ['orphaned', 'detached'].includes(r.status)),
        uploads: cloud?.hasPending() ?? false,
      };
    }, () => void stopHeadless());
  }).catch(error => { console.error("Headless control failed", error); app.exit(1); });
}

// Single teardown for the shared MCP manager + the HTTP meta server + the
// Flowgraph child process (the chat service only aborts its in-flight turn).
// A renderer dying during teardown is not worth reviving.
app.on("before-quit", (event) => {
  if (process.env.KKSS_HEADLESS === "1" && !headlessPrepared) { event.preventDefault(); void stopHeadless(); return; }
  quitting = true;
  // `will-quit` cannot await, so this is the only window Electron gives an async
  // task at shutdown: an HTTPS upload draining, or the live shell's exit being
  // delivered while the app can still take it (terminal.ts). Held open exactly
  // once — the flag makes a repeated preventDefault impossible, so a stuck upload
  // or shell can delay the quit by its cap and never block it. Taken only when no
  // dirty prompt can still cancel the quit, so a cancelled quit keeps the shell
  // running; once those prompts resolve, the window closes, `window-all-closed`
  // quits again, and the hold runs then.
  const pendingCloud = cloud?.hasPending() === true ? cloud : null;
  const liveShell = terminal?.hasLiveShell() === true ? terminal : null;
  if (!shouldHoldQuit({ attempted: quitDrainAttempted, mayPrompt: closeMayPrompt(), hasPendingCloud: pendingCloud !== null, hasLiveShell: liveShell !== null })) return;
  quitDrainAttempted = true;
  event.preventDefault();
  const progress = pendingCloud ? progressToast(t("Finishing cloud uploads…"), false) : undefined;
  void Promise.allSettled([
    pendingCloud && Promise.race([
      pendingCloud.flushPending(),
      new Promise((resolve) => setTimeout(resolve, CLOUD_DRAIN_TIMEOUT_MS)),
    ]),
    liveShell?.shutdown(),
  ]).then((results) => {
    for (const result of results) if (result.status === "rejected") console.error("Quit drain failed", result.reason);
  }).finally(() => {
    progress?.done();
    // Anything still unsent stays `dirty: true` in the manifest and is
    // offered again on the next launch, rather than vanishing silently.
    app.quit();
  });
});

app.on("will-quit", () => {
  quitting = true;
  runQuitTeardown({
    closeSshControlPaths,
    disposeUnresponsive: () => unresponsiveGuard.dispose(),
    saveSession: () => { if (main) saveSession(currentSession()); },
    flushStateSync: () => stateStore.flushSync(),
    flushChatSync: () => chat?.flushSync(),
    killHooks: () => hookEngine?.killAll(),
    flushCloudSync: () => cloud?.flushSync(),
    disposeMetaServer: () => { void metaServer?.dispose(); },
    disposeJobs: () => jobs?.dispose(),
    disposeStudyPanel: () => studyPanel?.dispose(),
    disposeProjectPanel: () => projectPanel?.dispose(),
    disposeProjectWatch: () => projectWatch?.dispose(),
    disposeMcpHub: () => { void mcpHub?.dispose(); },
    disposeFlowgraph: () => flowgraph?.dispose(),
    disposeRuns: () => runs?.dispose(),
    disposeRecents: () => recents?.dispose(),
    disposeRecovery: () => recovery?.dispose(),
  });
});

app.on("window-all-closed", () => {
  app.quit();
});

app.on("quit", () => { if (headlessExitCode) process.exitCode = headlessExitCode; });

// `kkss --headless study (run|plan|enqueue|replay)`: run once, print the JSON report, exit with its code.
if (headlessCli) {
  void app.whenReady().then(async () => {
    if (!headlessCli.ok) { console.error(headlessCli.error); app.exit(3); return; }
    const code = headlessCli.options.command === "plan" ? await runHeadlessPlanCli(headlessCli.options, __dirname)
      : headlessCli.options.command === "enqueue" ? await runHeadlessEnqueueCli(headlessCli.options, __dirname)
      : headlessCli.options.command === "replay" ? await runHeadlessReplayCli(headlessCli.options, __dirname)
      : await runHeadlessStudyCli(headlessCli.options, __dirname);
    app.exit(code);
  });
}
