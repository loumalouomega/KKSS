import { describe, expect, it } from "vitest";
import { liveSamples, MAX_LIVE_SAMPLES, parseConvergenceHistory, parseLatestConvergence } from "../app/main/services/workflows/runOutputCore";

const line = (iteration: number, extra: object = {}) => JSON.stringify({ version: 2, event: "step", adapter: "kkss.structural-convergence", iteration, time: iteration / 10, converged: true, residual: 1 / iteration, ...extra });

describe("live convergence", () => {
  it("keeps every step in order, skipping a half-written last line", () => {
    const text = [line(1), line(2), '{"version":2,"ev'].join("\n");
    const history = parseConvergenceHistory(text);
    expect(liveSamples(history).map(s => s.residual)).toEqual([1, 0.5]);
    expect(parseLatestConvergence(text)?.step).toBe(2);
  });
  it("is bounded and leaves a missing residual missing", () => {
    const many = Array.from({ length: MAX_LIVE_SAMPLES + 5 }, (_, i) => line(i + 1)).join("\n");
    expect(parseConvergenceHistory(many)).toHaveLength(MAX_LIVE_SAMPLES);
    expect(liveSamples(parseConvergenceHistory(line(1, { residual: null })))[0]).not.toHaveProperty("residual");
  });
});
