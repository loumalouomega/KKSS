import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseMdpaGeometry, preflightLines, runPreflight } from "../app/main/services/workflows/preflight";
import { plantMistakes } from "../app/main/services/workflows/plantedMistakes";

const dir = path.join(__dirname, "../doc/public/examples/tutorials/structural");
const mdpa = fs.readFileSync(path.join(dir, "mesh.mdpa"), "utf8");
const settings = () => JSON.parse(fs.readFileSync(path.join(dir, "mesh.kratoscase.json"), "utf8"));

describe("plan preview preflight lines", () => {
  it("lists blocking findings first and caps long lists", () => {
    const lines = preflightLines({ status: "blocked", blocking: ["a", "b", "c", "d", "e", "f"], advisory: ["w"], incomplete: ["i"] });
    expect(lines[0]).toBe("Blocking: a");
    expect(lines).toContain("Blocking: 1 more (app__study_preflight lists all).");
    expect(lines.slice(-2)).toEqual(["Warning: w", "Not checked: i"]);
    expect(preflightLines(undefined)).toEqual([]);
  });
});

describe("study preflight", () => {
  it("reports the published cantilever as ready", () => {
    const report = runPreflight({ caseSettings: settings(), mdpaText: mdpa });
    expect(report.findings.filter(f => f.severity === "blocking")).toEqual([]);
    expect(report.status).toBe("ready");
    expect(report.checked).toEqual(expect.arrayContaining(["region", "material", "floating-body", "pressure-face", "units"]));
  });

  it("blocks and names a missing support region", () => {
    const s = settings();
    s.assignments.find((a: any) => a.conditionId === "displacement").smpPath = "Missing";
    const report = runPreflight({ caseSettings: s, mdpaText: mdpa });
    expect(report.status).toBe("blocked");
    expect(report.findings).toEqual(expect.arrayContaining([expect.objectContaining({ check: "region", region: "Missing" })]));
  });

  it("blocks a floating body when the support has no restraint", () => {
    const s = settings();
    s.assignments = s.assignments.filter((a: any) => a.conditionId !== "displacement");
    s.assignments.push({ conditionId: "displacement", smpPath: "Support", values: { value: [0, 0, 0], constrained: [true, false, false] } });
    const report = runPreflight({ caseSettings: s, mdpaText: mdpa });
    expect(report.findings.some(f => f.check === "floating-body" && f.severity === "blocking")).toBe(true);
  });

  it("blocks a missing material and a zero Young's modulus", () => {
    const none = settings(); none.materials = [];
    expect(runPreflight({ caseSettings: none, mdpaText: mdpa }).findings)
      .toEqual(expect.arrayContaining([expect.objectContaining({ check: "material", region: "Solid", severity: "blocking" })]));
    const zero = settings(); zero.materials[0].values.YOUNG_MODULUS = 0;
    expect(runPreflight({ caseSettings: zero, mdpaText: mdpa }).findings)
      .toEqual(expect.arrayContaining([expect.objectContaining({ check: "material", key: "YOUNG_MODULUS" })]));
  });

  it("flags a mixed unit system as advisory only", () => {
    const s = settings(); s.materials[0].values.DENSITY = 7.85e-9;
    const report = runPreflight({ caseSettings: s, mdpaText: mdpa });
    const unit = report.findings.filter(f => f.check === "units");
    expect(unit.length).toBeGreaterThan(0);
    expect(unit.every(f => f.severity === "advisory")).toBe(true);
    expect(report.status).toBe("ready");
  });

  it("detects a reversed pressure face by flipping the winding of the load facets", () => {
    const g = parseMdpaGeometry(mdpa);
    const load = g.regions.get("Load")!;
    const lines = mdpa.split("\n");
    const flipped = lines.map(line => {
      const p = line.trim().split(/\s+/);
      if (p.length === 5 && load.conditions.has(Number(p[0])) && Number.isInteger(Number(p[0]))) {
        const condition = g.conditions.find(c => c.id === Number(p[0]));
        if (condition && condition.nodes.join(" ") === p.slice(2).join(" ")) return `${p[0]} ${p[1]} ${p[2]} ${p[4]} ${p[3]}`;
      }
      return line;
    }).join("\n");
    const report = runPreflight({ caseSettings: settings(), mdpaText: flipped });
    expect(report.findings).toEqual(expect.arrayContaining([expect.objectContaining({ check: "pressure-face", region: "Load", severity: "blocking" })]));
  });

  it("is incomplete, never ready, without a readable mesh", () => {
    const report = runPreflight({ caseSettings: settings(), meshUnavailableReason: "mesh.mdpa could not be read" });
    expect(report.status).toBe("incomplete");
    expect(report.incomplete[0].reason).toContain("mesh.mdpa");
  });
});

describe("planted mistakes", () => {
  it("scores the pre-solve check on the cantilever and never edits the input", () => {
    const caseSettings = settings();
    const before = JSON.stringify(caseSettings);
    const report = plantMistakes({ caseSettings, mdpaText: mdpa });
    const outcome = Object.fromEntries(report.mistakes.map(m => [m.id, m.outcome]));
    expect(outcome["no-support"]).toBe("caught");
    expect(outcome["no-material"]).toBe("caught");
    expect(outcome["young-half-again"]).toBe("missed");
    expect(report.planted).toBeGreaterThanOrEqual(report.caught);
    expect(JSON.stringify(caseSettings)).toBe(before);
    expect(plantMistakes({ caseSettings: {}, mdpaText: mdpa }).mistakes.every(m => m.outcome === "not-planted")).toBe(true);
  });
});
