/**
 * The `will-quit` teardown sequence, extracted from index.ts so the ordering
 * contract is testable (roadmap item 36). `will-quit` cannot await, so every
 * step is synchronous and best-effort in the original sense: a throw aborts
 * the remaining steps, exactly as the inline handler behaved. The load-
 * bearing order, preserved from the handler:
 *
 *  1. `saveSession` BEFORE `flushStateSync` — flushSync marks the store
 *     stopped, after which every queued write returns early; saving
 *     afterwards would be silently dropped on every quit.
 *  2. `flushChatSync` before the MCP teardown — transcripts must land while
 *     still coherent; each store file (state, chats, cloud manifest) is its
 *     own JsonStore, so the flushes neither depend on nor block each other.
 *  3. Disposals last, children (meta server, MCP hub, flowgraph) before the
 *     run manager that stops live solves.
 *
 * The `before-quit` hold decision lives here too (`shouldHoldQuit`): the
 * drain is taken exactly once, and only when no dirty-close prompt can
 * still cancel the quit.
 */

export interface QuitTeardownDeps {
  closeSshControlPaths(): void;
  disposeUnresponsive(): void;
  saveSession(): void;
  flushStateSync(): void;
  flushChatSync(): void;
  killHooks(): void;
  flushCloudSync(): void;
  disposeMetaServer(): void;
  disposeJobs(): void;
  disposeStudyPanel(): void;
  disposeProjectPanel(): void;
  disposeProjectWatch(): void;
  disposeMcpHub(): void;
  disposeFlowgraph(): void;
  disposeRuns(): void;
  disposeRecents(): void;
  disposeRecovery(): void;
}

export function runQuitTeardown(deps: QuitTeardownDeps): void {
  deps.closeSshControlPaths();
  deps.disposeUnresponsive();
  // Capture the final session BEFORE flushSync(): that call marks the store
  // stopped, after which every queued write returns early — saving afterwards
  // would be silently dropped on every quit.
  deps.saveSession();
  // Then the store's last-chance synchronous write, since `will-quit` cannot
  // await: a setting changed a moment ago must survive the quit.
  deps.flushStateSync();
  // Conversations live in their own files under userData/chats, so this neither
  // depends on nor blocks the stateStore flush — but it must run while the
  // transcript is still coherent, i.e. before the MCP teardown below.
  deps.flushChatSync();
  // Also covers the HTTP endpoint's hooks, which ChatService.flushSync does not own.
  deps.killHooks();
  // The staging manifest is its own JsonStore file, so like the transcripts
  // this neither depends on nor blocks the stateStore flush.
  deps.flushCloudSync();
  deps.disposeMetaServer();
  deps.disposeJobs();
  deps.disposeStudyPanel();
  deps.disposeProjectPanel();
  deps.disposeProjectWatch();
  deps.disposeMcpHub();
  deps.disposeFlowgraph();
  // Stops live solves (or detaches them, per kratos.run.stopOnWindowClose) so
  // a spawned child isn't re-parented to init with a broken stdout pipe.
  deps.disposeRuns();
  deps.disposeRecents();
  // A clean close: this session's checkpoints are resolved (saved, discarded
  // by the close prompts, or already written as flat shutdown entries).
  deps.disposeRecovery();
}

export interface QuitHoldInputs {
  /** The drain already ran (set when the hold is taken). */
  attempted: boolean;
  /** A dirty-close prompt may still cancel this quit. */
  mayPrompt: boolean;
  hasPendingCloud: boolean;
  hasLiveShell: boolean;
}

/** Whether `before-quit` should hold the quit open for the one async drain:
 *  exactly once, only with work pending, and never while a prompt can still
 *  cancel the quit (a cancelled quit must keep the shell running). */
export function shouldHoldQuit(inputs: QuitHoldInputs): boolean {
  if (inputs.attempted || inputs.mayPrompt) return false;
  return inputs.hasPendingCloud || inputs.hasLiveShell;
}

/** Effects of the headless shutdown sequence, injected. */
export interface StopHeadlessDeps {
  alreadyStopping: () => boolean;
  markStopping: () => void;
  persistenceBudgetMs: number;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  exitApp: (code: number) => void;
  logError: (message: string, detail?: unknown) => void;
  persistenceTasks: () => Array<() => Promise<void>>;
  prepareShutdown: (tasks: Array<() => Promise<void>>, drain: () => Promise<void>) => Promise<unknown[]>;
  drainCloudAndShell: () => Promise<void>;
  markDrainAttempted: () => void;
  setExitCode: (code: number) => void;
  isAppReady: () => boolean;
  saveSessionIfWindow: () => void;
  flushState: () => Promise<void>;
  markPrepared: () => void;
  quitApp: () => void;
}

/**
 * The headless shutdown sequence (extracted from index.ts's stopHeadless):
 * persist everything under a hard budget timer (expiry exits non-zero),
 * drain cloud + shell, then flush state and quit through the normal
 * before-quit/will-quit path. Persistence failures set the exit code but
 * never block the quit.
 */
export async function runStopHeadless(deps: StopHeadlessDeps): Promise<void> {
  if (deps.alreadyStopping()) return;
  deps.markStopping();
  const timeout = deps.setTimer(() => {
    deps.logError("Headless shutdown exceeded its persistence budget");
    deps.exitApp(1);
  }, deps.persistenceBudgetMs);
  const failures = await deps.prepareShutdown(deps.persistenceTasks(), deps.drainCloudAndShell);
  deps.markDrainAttempted();
  if (failures.length) {
    deps.setExitCode(1);
    deps.logError("Headless persistence failures:", failures);
  }
  if (deps.isAppReady()) {
    deps.saveSessionIfWindow();
    try {
      await deps.flushState();
    } catch (error) {
      deps.setExitCode(1);
      deps.logError("State flush failed", error);
    }
  }
  deps.markPrepared();
  deps.clearTimer(timeout);
  deps.quitApp();
}

/** Effects of the before-quit hold, injected (index.ts wires the real ones). */
export interface BeforeQuitDeps {
  isHeadless: boolean;
  headlessPrepared: () => boolean;
  stopHeadless: () => void;
  markQuitting: () => void;
  attempted: () => boolean;
  markAttempted: () => void;
  mayPrompt: () => boolean;
  pendingCloud: () => { flushPending: () => Promise<void> } | null;
  liveShell: () => { shutdown: () => Promise<void> } | null;
  progressToast: (text: string) => { done: () => void } | undefined;
  finishingText: string;
  drainTimeoutMs: number;
  quit: () => void;
  logError: (message: string, reason: unknown) => void;
}

/**
 * The `before-quit` handler body (extracted from index.ts): headless runs
 * go through stopHeadless unheld. Otherwise the quit is held open exactly
 * once — when cloud uploads are pending and/or the live shell is running,
 * and only when no dirty-close prompt can still cancel the quit — while
 * both drains settle (cloud also races its timeout cap, so a stuck upload
 * delays the quit by the cap and never blocks it). Anything still unsent
 * stays dirty in the manifest for the next launch.
 */
export async function runBeforeQuit(
  deps: BeforeQuitDeps,
  event: { preventDefault: () => void },
): Promise<void> {
  if (deps.isHeadless && !deps.headlessPrepared()) { event.preventDefault(); deps.stopHeadless(); return; }
  deps.markQuitting();
  const pendingCloud = deps.pendingCloud();
  const liveShell = deps.liveShell();
  if (!shouldHoldQuit({ attempted: deps.attempted(), mayPrompt: deps.mayPrompt(), hasPendingCloud: pendingCloud !== null, hasLiveShell: liveShell !== null })) return;
  deps.markAttempted();
  event.preventDefault();
  const progress = pendingCloud ? deps.progressToast(deps.finishingText) : undefined;
  try {
    const results = await Promise.allSettled([
      pendingCloud && Promise.race([
        pendingCloud.flushPending(),
        new Promise<void>((resolve) => setTimeout(resolve, deps.drainTimeoutMs)),
      ]),
      liveShell?.shutdown(),
    ]);
    for (const result of results) if (result.status === "rejected") deps.logError("Quit drain failed", result.reason);
  } finally {
    progress?.done();
    deps.quit();
  }
}
