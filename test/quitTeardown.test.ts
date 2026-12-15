import { describe, expect, it } from "vitest";
import { runQuitTeardown, shouldHoldQuit, type QuitTeardownDeps } from "../app/main/services/quitTeardown";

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
