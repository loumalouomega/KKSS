import { describe, expect, it } from "vitest";
import { MAX_VIEW_RECOVERIES, nextRecoveryCount, RECOVERY_WINDOW_MS, recoveryExhausted } from "../app/main/services/recoveryBudget";

describe("nextRecoveryCount", () => {
  it("starts at 1 with no prior crash", () => {
    expect(nextRecoveryCount(undefined, 1000)).toBe(1);
  });

  it("increments inside the window (boundary exclusive)", () => {
    expect(nextRecoveryCount({ count: 1, last: 1000 }, 1000 + RECOVERY_WINDOW_MS - 1)).toBe(2);
    expect(nextRecoveryCount({ count: 2, last: 1000 }, 2000)).toBe(3);
  });

  it("restarts at 1 once the window has expired", () => {
    expect(nextRecoveryCount({ count: 5, last: 1000 }, 1000 + RECOVERY_WINDOW_MS)).toBe(1);
    expect(nextRecoveryCount({ count: 5, last: 1000 }, 1000 + RECOVERY_WINDOW_MS + 1)).toBe(1);
  });

  it("honours a custom window", () => {
    expect(nextRecoveryCount({ count: 1, last: 0 }, 500, 1000)).toBe(2);
    expect(nextRecoveryCount({ count: 1, last: 0 }, 1000, 1000)).toBe(1);
  });
});

describe("recoveryExhausted", () => {
  it("spends the budget after MAX_VIEW_RECOVERIES crashes in-window", () => {
    expect(MAX_VIEW_RECOVERIES).toBe(2);
    expect(recoveryExhausted(1)).toBe(false);
    expect(recoveryExhausted(2)).toBe(false);
    expect(recoveryExhausted(3)).toBe(true);
    expect(recoveryExhausted(1, 0)).toBe(true);
  });
});
