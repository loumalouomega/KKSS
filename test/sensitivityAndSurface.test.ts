import { describe, expect, it } from "vitest";
import type { ParameterTable } from "../app/main/services/workflows/parameterTable";
import { computeSensitivity, sensitivityBarSvg } from "../app/main/services/workflows/sensitivity";
import { computeResponseSurface, evaluateResponseSurface, responseSurfaceSvg } from "../app/main/services/workflows/responseSurface";

const quantity = { field: "DISPLACEMENT", kind: "Nodal", component: "X", region: "Tip", time: 1, reduction: "max" };

function makeTable(rows: { studyId: string; name: string; parameters: Record<string, number | string | null>; value: number | null }[], parameters?: string[]): ParameterTable {
  const cols = parameters ?? Object.keys(rows[0]?.parameters ?? {});
  return { quantity, unit: "m", parameters: cols, rows: rows.map(row => ({ ...row, convergence: "converged" as const })), findings: [] };
}

describe("computeSensitivity", () => {
  it("recovers exact normalized main effects and R²=1 for a linear function", () => {
    // y = 10 + 4*x1 - 2*x2 over x1 in [0, 10] (effect = +40), x2 in [0, 5] (effect = -10)
    const pts: [number, number][] = [[0, 0], [10, 0], [0, 5], [10, 5], [5, 2.5], [2, 4]];
    const table = makeTable(pts.map(([x1, x2], i) => ({
      studyId: `s${i}`, name: `r${i}`, parameters: { x1, x2 }, value: 10 + 4 * x1 - 2 * x2,
    })));
    const result = computeSensitivity(table);
    expect(result.available).toBe(true);
    expect(result.rSquared).toBeCloseTo(1, 10);
    expect(result.intercept).toBeCloseTo(10, 10);
    expect(result.effects[0].parameter).toBe("x1");
    expect(result.effects[0].effect).toBeCloseTo(40, 10);
    expect(result.effects[1].parameter).toBe("x2");
    expect(result.effects[1].effect).toBeCloseTo(-10, 10);
    const svg = sensitivityBarSvg(result);
    expect(svg).toContain("<svg");
    expect(svg).not.toContain("<script");
  });

  it("excludes missing rows and refuses with 'not enough runs' below parameters + 2", () => {
    const table = makeTable([
      { studyId: "s0", name: "r0", parameters: { x1: 0, x2: 0 }, value: 1 },
      { studyId: "s1", name: "r1", parameters: { x1: 1, x2: 0 }, value: 2 },
      { studyId: "s2", name: "r2", parameters: { x1: 0, x2: 1 }, value: 3 },
      { studyId: "s3", name: "r3", parameters: { x1: 1, x2: 1 }, value: null },
    ]);
    const result = computeSensitivity(table);
    expect(result.available).toBe(false);
    expect(result.omittedRows).toBe(1);
    expect(result.validRows).toBe(3);
    expect(result.reason).toMatch(/Not enough runs: need at least 4/);
    expect(sensitivityBarSvg(result)).toBe("");
  });
});

describe("computeResponseSurface", () => {
  it("recovers a 2D quadratic bowl and its minimum exactly", () => {
    // y = 2 + (x1 - 3)^2 + 4*(x2 + 1)^2, minimum at (3, -1) -> y = 2
    const pts: [number, number][] = [
      [0, -3], [3, -3], [6, -3],
      [0, -1], [3, -1], [6, -1],
      [0, 1], [3, 1], [6, 1],
    ];
    const table = makeTable(pts.map(([x1, x2], i) => ({
      studyId: `s${i}`, name: `r${i}`, parameters: { x1, x2 }, value: 2 + (x1 - 3) ** 2 + 4 * (x2 + 1) ** 2,
    })));
    const surface = computeResponseSurface(table);
    expect(surface.available).toBe(true);
    expect(surface.note).toMatch(/Interpolation of solved runs/i);
    expect(surface.rSquared).toBeCloseTo(1, 10);
    expect(surface.rmse).toBeCloseTo(0, 10);
    expect(evaluateResponseSurface(surface, [3, -1])).toBeCloseTo(2, 10);
    expect(evaluateResponseSurface(surface, [4, 0])).toBeCloseTo(2 + 1 + 4, 10);
    const svg = responseSurfaceSvg(surface);
    expect(svg).toContain("<svg");
    expect(svg).not.toContain("<script");
  });

  it("recovers a 1D quadratic curve and refuses insufficient rows", () => {
    const pts = [0, 1, 2, 3, 4];
    const table1d = makeTable(pts.map((x, i) => ({
      studyId: `s${i}`, name: `r${i}`, parameters: { x }, value: 5 + 2 * x * x,
    })));
    const surface = computeResponseSurface(table1d);
    expect(surface.available).toBe(true);
    expect(surface.rSquared).toBeCloseTo(1, 10);
    expect(evaluateResponseSurface(surface, [2.5])).toBeCloseTo(5 + 2 * 6.25, 10);
    expect(responseSurfaceSvg(surface)).toContain("<svg");

    const tooFew = makeTable(pts.slice(0, 3).map((x, i) => ({
      studyId: `s${i}`, name: `r${i}`, parameters: { x }, value: 5 + 2 * x * x,
    })));
    const refused = computeResponseSurface(tooFew);
    expect(refused.available).toBe(false);
    expect(refused.reason).toMatch(/Not enough runs/);
    expect(responseSurfaceSvg(refused)).toBe("");
  });
});
