import { describe, expect, it } from "vitest";
import { crashRecoveryAction, crashViewLabel, viewKeyOf } from "../app/main/services/recoveryPlan";

describe("viewKeyOf", () => {
  it("keys tabs by mode+id and other views by kind", () => {
    expect(viewKeyOf({ kind: "tab", mode: "cad", tabId: "cad-2" })).toBe("tab:cad:cad-2");
    expect(viewKeyOf({ kind: "tab", mode: "mesh", tabId: "mesh-1" })).toBe("tab:mesh:mesh-1");
    expect(viewKeyOf({ kind: "terminal" })).toBe("terminal");
    expect(viewKeyOf({ kind: "shell" })).toBe("shell");
  });
});

describe("crashViewLabel", () => {
  it("names mode viewers and falls back to '<kind> view'", () => {
    expect(crashViewLabel({ kind: "tab", mode: "cad" })).toBe("CAD viewer");
    expect(crashViewLabel({ kind: "tab", mode: "mesh" })).toBe("Mesh viewer");
    expect(crashViewLabel({ kind: "terminal" })).toBe("terminal view");
    expect(crashViewLabel({ kind: "home" })).toBe("home view");
  });
});

describe("crashRecoveryAction", () => {
  const tab = { kind: "tab", mode: "cad", tabId: "cad-1" };

  it("replays the file when the tab host still holds one", () => {
    expect(crashRecoveryAction(tab, true, true)).toBe("replay-file");
  });

  it("reloads the bare view when the host holds no file", () => {
    expect(crashRecoveryAction(tab, true, false)).toBe("reload-view");
  });

  it("does nothing when the tab or its host is already gone", () => {
    expect(crashRecoveryAction(tab, false, true)).toBe("none");
    expect(crashRecoveryAction({ kind: "tab", tabId: "cad-1" }, true, true)).toBe("none");
    expect(crashRecoveryAction({ kind: "tab", mode: "cad" }, true, true)).toBe("none");
  });

  it("reloads every non-tab view regardless of host/file facts", () => {
    for (const kind of ["shell", "editor", "tabs", "terminal", "jobs", "study", "chat", "home"]) {
      expect(crashRecoveryAction({ kind }, false, false)).toBe("reload-view");
      expect(crashRecoveryAction({ kind }, true, true)).toBe("reload-view");
    }
  });
});
