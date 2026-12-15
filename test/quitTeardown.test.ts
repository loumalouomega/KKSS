import { describe, expect, it } from "vitest";
import { runBeforeQuit, runQuitTeardown, runStopHeadless, shouldHoldQuit, type BeforeQuitDeps, type QuitTeardownDeps, type StopHeadlessDeps } from "../app/main/services/quitTeardown";

function recording(): { deps: QuitTeardownDeps; order: string[] } {
  const order: string[] = [];
  const record = (name: string) => () => { order.push(name); };
  const deps: QuitTeardownDeps = {
    closeSshControlPaths: record("closeSshControlPaths"),
    disposeUnresponsive: record("disposeUnresponsive"),
    saveSession: record("saveSession"),
    flushStateSync: record("flushStateSync"),
    flushChatSync: record("flushChatSync"),
    killHooks: record("killHooks"),
    flushCloudSync: record("flushCloudSync"),
    disposeMetaServer: record("disposeMetaServer"),
    disposeJobs: record("disposeJobs"),
    disposeStudyPanel: record("disposeStudyPanel"),
    disposeProjectPanel: record("disposeProjectPanel"),
    disposeProjectWatch: record("disposeProjectWatch"),
    disposeMcpHub: record("disposeMcpHub"),
    disposeFlowgraph: record("disposeFlowgraph"),
    disposeRuns: record("disposeRuns"),
    disposeRecents: record("disposeRecents"),
    disposeRecovery: record("disposeRecovery"),
  };
  return { deps, order };
}

describe("runQuitTeardown", () => {
  it("runs every step exactly once, in the contract order", () => {
    const { deps, order } = recording();
    runQuitTeardown(deps);
    expect(order).toEqual([
      "closeSshControlPaths",
      "disposeUnresponsive",
      "saveSession",
      "flushStateSync",
      "flushChatSync",
      "killHooks",
      "flushCloudSync",
      "disposeMetaServer",
      "disposeJobs",
      "disposeStudyPanel",
      "disposeProjectPanel",
      "disposeProjectWatch",
      "disposeMcpHub",
      "disposeFlowgraph",
      "disposeRuns",
      "disposeRecents",
      "disposeRecovery",
    ]);
  });

  it("saves the session before the state flush that stops the store", () => {
    const { deps, order } = recording();
    runQuitTeardown(deps);
    expect(order.indexOf("saveSession")).toBeLessThan(order.indexOf("flushStateSync"));
  });

  it("flushes chat transcripts before MCP teardown", () => {
    const { deps, order } = recording();
    runQuitTeardown(deps);
    expect(order.indexOf("flushChatSync")).toBeLessThan(order.indexOf("disposeMcpHub"));
    expect(order.indexOf("flushChatSync")).toBeLessThan(order.indexOf("disposeMetaServer"));
  });
});

describe("runBeforeQuit", () => {
  function fakeBeforeQuit(over: Partial<BeforeQuitDeps> = {}) {
    const events: string[] = [];
    let attempted = false;
    const deps: BeforeQuitDeps = {
      isHeadless: false,
      headlessPrepared: () => true,
      stopHeadless: () => { events.push("stopHeadless"); },
      markQuitting: () => { events.push("quitting"); },
      attempted: () => attempted,
      markAttempted: () => { attempted = true; events.push("attempted"); },
      mayPrompt: () => false,
      pendingCloud: () => null,
      liveShell: () => null,
      progressToast: (text) => { events.push(`progress:${text}`); return { done: () => { events.push("progressDone"); } }; },
      finishingText: "Finishing…",
      drainTimeoutMs: 5,
      quit: () => { events.push("quit"); },
      logError: (m, r) => { events.push(`error:${m}:${String(r)}`); },
      ...over,
    };
    return { deps, events, attempted: () => attempted };
  }
  const ev = () => {
    let prevented = false;
    return { event: { preventDefault: () => { prevented = true; } }, prevented: () => prevented };
  };

  it("headless unprepared: holds via preventDefault + stopHeadless only", async () => {
    const { deps, events } = fakeBeforeQuit({ isHeadless: true, headlessPrepared: () => false });
    const e = ev();
    await runBeforeQuit(deps, e.event);
    expect(e.prevented()).toBe(true);
    expect(events).toEqual(["stopHeadless"]);
  });

  it("nothing pending: marks quitting and lets the quit through", async () => {
    const { deps, events } = fakeBeforeQuit();
    const e = ev();
    await runBeforeQuit(deps, e.event);
    expect(e.prevented()).toBe(false);
    expect(events).toEqual(["quitting"]);
  });

  it("pending cloud: holds once, drains, progress done, quits; second call does not re-hold", async () => {
    const { deps, events } = fakeBeforeQuit({
      pendingCloud: () => ({ flushPending: async () => { events.push("flush"); } }),
    });
    const first = ev();
    await runBeforeQuit(deps, first.event);
    expect(first.prevented()).toBe(true);
    expect(events).toEqual(["quitting", "attempted", "progress:Finishing…", "flush", "progressDone", "quit"]);

    events.length = 0;
    const second = ev();
    await runBeforeQuit(deps, second.event);
    expect(second.prevented()).toBe(false);
    expect(events).toEqual(["quitting"]);
  });

  it("live shell alone holds without the progress toast; mayPrompt suppresses the hold", async () => {
    const shell = fakeBeforeQuit({ liveShell: () => ({ shutdown: async () => { shell.events.push("shutdown"); } }) });
    await runBeforeQuit(shell.deps, ev().event);
    expect(shell.events).toEqual(["quitting", "attempted", "shutdown", "quit"]);

    const prompted = fakeBeforeQuit({
      mayPrompt: () => true,
      pendingCloud: () => ({ flushPending: async () => {} }),
    });
    const e = ev();
    await runBeforeQuit(prompted.deps, e.event);
    expect(e.prevented()).toBe(false);
    expect(prompted.events).toEqual(["quitting"]);
  });

  it("drain rejection is logged and the quit still happens", async () => {
    const { deps, events } = fakeBeforeQuit({
      liveShell: () => ({ shutdown: async () => { throw new Error("shell stuck"); } }),
    });
    await runBeforeQuit(deps, ev().event);
    expect(events).toContain("error:Quit drain failed:Error: shell stuck");
    expect(events[events.length - 1]).toBe("quit");
  });
});

describe("runStopHeadless", () => {
  function fakeStopDeps(over: Partial<StopHeadlessDeps> = {}) {
    const events: string[] = [];
    let stopping = false;
    let timerRun: (() => void) | undefined;
    const deps: StopHeadlessDeps = {
      alreadyStopping: () => stopping,
      markStopping: () => { stopping = true; events.push("stopping"); },
      persistenceBudgetMs: 29_000,
      setTimer: (run) => { timerRun = run; events.push("timer"); return "handle"; },
      clearTimer: (h) => { events.push(`clear:${String(h)}`); },
      exitApp: (code) => { events.push(`exit:${code}`); },
      logError: (m, d) => { events.push(`error:${m}:${String(d)}`); },
      persistenceTasks: () => [async () => { events.push("task1"); }, async () => { events.push("task2"); }],
      prepareShutdown: async (tasks, drain) => {
        for (const t of tasks) await t();
        await drain();
        return [];
      },
      drainCloudAndShell: async () => { events.push("drain"); },
      markDrainAttempted: () => { events.push("attempted"); },
      setExitCode: (code) => { events.push(`exitCode:${code}`); },
      isAppReady: () => true,
      saveSessionIfWindow: () => { events.push("saveSession"); },
      flushState: async () => { events.push("flush"); },
      markPrepared: () => { events.push("prepared"); },
      quitApp: () => { events.push("quit"); },
      ...over,
    };
    return { deps, events, fireTimer: () => timerRun?.() };
  }

  it("happy path: tasks+drain under prepare, then session+flush, prepared, timer cleared, quit", async () => {
    const { deps, events } = fakeStopDeps();
    await runStopHeadless(deps);
    expect(events).toEqual([
      "stopping", "timer", "task1", "task2", "drain", "attempted",
      "saveSession", "flush", "prepared", "clear:handle", "quit",
    ]);
  });

  it("second call while stopping is a no-op; budget expiry exits non-zero", async () => {
    const { deps, events, fireTimer } = fakeStopDeps({ alreadyStopping: () => true });
    await runStopHeadless(deps);
    expect(events).toEqual([]);

    const running = fakeStopDeps();
    void runStopHeadless(running.deps);
    running.fireTimer();
    expect(running.events).toContain("error:Headless shutdown exceeded its persistence budget:undefined");
    expect(running.events).toContain("exit:1");
    await new Promise((r) => setTimeout(r, 0));
  });

  it("persistence failures and state-flush failures set exit code 1 but still prepare + quit", async () => {
    const { deps, events } = fakeStopDeps({
      prepareShutdown: async () => ["sidecar write failed"],
      flushState: async () => { throw new Error("store locked"); },
    });
    await runStopHeadless(deps);
    expect(events).toContain("attempted");
    expect(events).toContain("exitCode:1");
    expect(events.some((e) => e.startsWith("error:Headless persistence failures:"))).toBe(true);
    expect(events).toContain("error:State flush failed:Error: store locked");
    expect(events.slice(-3)).toEqual(["prepared", "clear:handle", "quit"]);
  });

  it("not-ready app skips session save and state flush", async () => {
    const { deps, events } = fakeStopDeps({ isAppReady: () => false });
    await runStopHeadless(deps);
    expect(events).not.toContain("saveSession");
    expect(events).not.toContain("flush");
    expect(events.slice(-3)).toEqual(["prepared", "clear:handle", "quit"]);
  });
});

describe("shouldHoldQuit", () => {
  const base = { attempted: false, mayPrompt: false, hasPendingCloud: false, hasLiveShell: false };
  it("holds exactly once, only with pending work", () => {
    expect(shouldHoldQuit({ ...base, hasPendingCloud: true })).toBe(true);
    expect(shouldHoldQuit({ ...base, hasLiveShell: true })).toBe(true);
    expect(shouldHoldQuit({ ...base, attempted: true, hasPendingCloud: true })).toBe(false);
    expect(shouldHoldQuit(base)).toBe(false);
  });
  it("never holds while a dirty-close prompt can still cancel the quit", () => {
    expect(shouldHoldQuit({ ...base, mayPrompt: true, hasLiveShell: true })).toBe(false);
    expect(shouldHoldQuit({ ...base, mayPrompt: true, hasPendingCloud: true })).toBe(false);
  });
});
