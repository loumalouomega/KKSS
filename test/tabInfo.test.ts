import { describe, expect, it } from "vitest";
import * as path from "node:path";
import { tabInfoOf, windowTitleOf } from "../app/main/services/tabInfo";

describe("tabInfoOf", () => {
  it("shows the file's basename and passes dirty through", () => {
    expect(tabInfoOf("t1", path.join("models", "case.step"), true)).toEqual({
      id: "t1", fileName: "case.step", cloud: undefined, dirty: true,
    });
    expect(tabInfoOf("t2", path.join("models", "case.step"), false).dirty).toBe(false);
  });

  it("blank tabs have no file name and no dirty flag", () => {
    expect(tabInfoOf("t3", undefined, undefined)).toEqual({
      id: "t3", fileName: null, cloud: undefined, dirty: undefined,
    });
  });

  it("reshapes a cloud origin to provider/name", () => {
    const info = tabInfoOf("t4", path.join("cache", "case.mdpa"), false, { providerLabel: "Google Drive", name: "case.mdpa" });
    expect(info.cloud).toEqual({ provider: "Google Drive", name: "case.mdpa" });
  });
});

describe("windowTitleOf", () => {
  it("titles the window with the active file's basename", () => {
    expect(windowTitleOf(path.join("models", "block.stp"), "KKSS")).toBe("block.stp — KKSS");
    expect(windowTitleOf(undefined, "KKSS")).toBe("KKSS");
  });
});
