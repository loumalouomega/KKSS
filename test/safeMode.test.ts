import { describe, expect, it } from "vitest";
import { beginStart, failedStarts, isSafeModeArgv, markStarted, FAILED_STARTS_BEFORE_OFFER } from "../app/main/services/safeModeCore";

const memory = (start?: string) => {
  let text = start;
  return { read: () => text, write: (next: string) => { text = next; }, get text() { return text; } };
};

describe("safe mode", () => {
  it("is asked for on the command line", () => {
    expect(isSafeModeArgv(["kkss", "--safe-mode", "a.mdpa"])).toBe(true);
    expect(isSafeModeArgv(["kkss"])).toBe(false);
  });
  it("offers safe mode after two starts that never reached the shell", () => {
    const io = memory();
    expect(beginStart(io)).toBe(0);
    expect(beginStart(io)).toBe(1);
    expect(beginStart(io)).toBe(FAILED_STARTS_BEFORE_OFFER);
    markStarted(io);
    expect(beginStart(io)).toBe(0);
  });
  it("treats a damaged record as none and survives an unwritable profile", () => {
    expect(failedStarts(memory("{oops"))).toBe(0);
    expect(failedStarts(memory('{"failed":-3}'))).toBe(0);
    expect(() => beginStart({ read: () => undefined, write: () => { throw new Error("read-only"); } })).not.toThrow();
  });
});
