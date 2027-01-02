import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseMdpaGeometry, preflightLines, runPreflight } from "../app/main/services/workflows/preflight";
import { summarizeRegion } from "../app/main/services/workflows/regionSummary";
import { missedCopies, noticedByReview, plantMistakes } from "../app/main/services/workflows/plantedMistakes";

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

  it("leaves the edges of a 2D body to Generate, which turns them", () => {
    const mesh = (name: string, edge: string) => `Begin Nodes\n1 0 0 0\n2 1 0 0\n3 1 1 0\n4 0 1 0\nEnd Nodes\nBegin Elements Element2D4N\n1 1 1 2 3 4\nEnd Elements\nBegin Conditions ${name}\n1 0 ${edge}\nEnd Conditions\nBegin SubModelPart Load\nBegin SubModelPartNodes\n2\n3\nEnd SubModelPartNodes\nBegin SubModelPartConditions\n1\nEnd SubModelPartConditions\nEnd SubModelPart\n`;
    const check = (mdpaText: string) => {
      const report = runPreflight({ mdpaText, caseSettings: { assignments: [{ conditionId: "surfacePressure", smpPath: "Load", values: { value: 1 } }] } });
      return [...report.findings, ...report.incomplete].filter(f => f.check === "pressure-face");
    };
    expect(check(mesh("LineCondition2D2N", "2 3"))).toEqual([]);
    expect(check(mesh("LineCondition2D2N", "3 2"))).toEqual([]);
    // A face in space still has to match one solid.
    expect(check(mesh("SurfaceCondition3D4N", "1 2 3 4"))).toHaveLength(1);
  });

  it("is incomplete, never ready, without a readable mesh", () => {
    const report = runPreflight({ caseSettings: settings(), meshUnavailableReason: "mesh.mdpa could not be read" });
    expect(report.status).toBe("incomplete");
    expect(report.incomplete[0].reason).toContain("mesh.mdpa");
  });
});

describe("scoring the run review", () => {
  it("solves only what the pre-solve check lets through, and counts only new warnings and worse verdicts", () => {
    const ids = missedCopies({ caseSettings: settings(), mdpaText: mdpa }).map(m => m.id);
    expect(ids).toContain("young-half-again");
    expect(ids).not.toContain("no-support");
    const review = (status: string, ...findings: [string, string][]) => ({ verdicts: [{ label: "tip", status, detail: "d" }], evidence: { findings: findings.map(([severity, message]) => ({ severity, message })) } });
    expect(noticedByReview(review("pass", ["warning", "old"]), review("fail", ["warning", "old"], ["unavailable", "x"], ["warning", "new"]))).toEqual(['Limit "tip" now reads fail: d', "new"]);
    expect(noticedByReview(review("fail"), review("fail"))).toEqual([]);
  });
});

describe("a structural case with no support", () => {
  it("is blocked, not ready, when the load is not a pressure", () => {
    const base = settings();
    const loads = [{ conditionId: "surfaceLoad", smpPath: "Load", values: { modulus: 1, direction: [0, -1, 0] } }];
    const run = (assignments: unknown[]) => runPreflight({ caseSettings: { ...base, assignments: [...base.assignments.filter((a: { conditionId: string }) => a.conditionId === "parts"), ...assignments] }, mdpaText: mdpa });
    expect(run(loads).findings.filter(f => f.check === "floating-body")).toEqual([expect.objectContaining({ severity: "blocking", message: expect.stringContaining("Floating body") })]);
    const sprung = run([...loads, { conditionId: "spring", smpPath: "Load", values: {} }]);
    expect(sprung.findings.filter(f => f.check === "floating-body")).toEqual([]);
    expect(sprung.status).not.toBe("ready");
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

describe("SubModelPart summary", () => {
  const geometry = parseMdpaGeometry(`Begin Nodes
1 0 0 0
2 1 0 0
3 0 1 0
4 0 0 1
End Nodes
Begin SubModelPart Skin
  Begin SubModelPartNodes
  1
  End SubModelPartNodes
  Begin SubModelPart Solid
    Begin SubModelPartNodes
    1
    2
    End SubModelPartNodes
    Begin SubModelPartElements
    1
    End SubModelPartElements
  End SubModelPart
  Begin SubModelPart Face
    Begin SubModelPartConditions
    1
    End SubModelPartConditions
  End SubModelPart
End SubModelPart
Begin SubModelPart Points
  Begin SubModelPartNodes
  3
  End SubModelPartNodes
End SubModelPart
`);
  it("counts children once, marks mixed parts and refuses a face load on nodes", () => {
    const skin = summarizeRegion(geometry, "Skin");
    expect(skin).toMatchObject({ direct: { nodes: 1, elements: 0 }, total: { nodes: 2, elements: 1, conditions: 1 }, mixed: true, faceLoad: { eligible: true } });
    expect(skin.children).toEqual(["Skin/Solid", "Skin/Face"]);
    expect(summarizeRegion(geometry, "Points").faceLoad).toMatchObject({ eligible: false, reason: expect.stringContaining("no conditions") });
    expect(() => summarizeRegion(geometry, "Nope")).toThrow(/Skin/);
  });
  it("blocks a pressure on a node-only part", () => {
    const report = runPreflight({ mdpaText: "Begin Nodes\n1 0 0 0\nEnd Nodes\nBegin SubModelPart P\nBegin SubModelPartNodes\n1\nEnd SubModelPartNodes\nEnd SubModelPart\n", caseSettings: { assignments: [{ conditionId: "surfacePressure", smpPath: "P", values: { value: 1 } }] } });
    expect(report.findings.find(f => f.check === "pressure-face")?.message).toContain("cannot be applied");
  });
});

describe("handoff mismatch", () => {
  const mdpaText = "Begin Nodes\n1 0 0 0\nEnd Nodes\nBegin SubModelPart Body\nBegin SubModelPart Fixed\nEnd SubModelPart\nEnd SubModelPart\n";
  const of = (intentParts: string[]) => runPreflight({ caseSettings: {}, mdpaText, intentParts }).findings.filter(f => f.check === "handoff");
  it("names the Parts the mesh lost, matching nested parts by their own name", () => {
    expect(of(["Body", "Fixed"])).toEqual([]);
    expect(of(["Body", "Load"])[0]).toMatchObject({ severity: "advisory", message: expect.stringContaining('"Load"') });
  });
});

describe("wedge, pyramid and higher-order shapes", () => {
  const nodes = "Begin Nodes\n1 0 0 0\n2 1 0 0\n3 0 1 0\n4 0 0 1\n5 1 0 1\n6 0 1 1\n7 1 1 0\n8 0.5 0.5 0.7\n9 1 0.02 0\nEnd Nodes\n";
  const report = (name: string, elements: string) =>
    runPreflight({ caseSettings: {}, mdpaText: `${nodes}Begin Elements ${name}\n${elements}\nEnd Elements\n` })
      .findings.filter(f => f.check === "mesh-shape").map(f => f.message);

  it("flags folded and skewed wedges and passes a good one", () => {
    expect(report("SmallDisplacementElement3D6N", "1 1 1 2 3 4 5 6")).toEqual([]);
    expect(report("SmallDisplacementElement3D6N", "1 1 1 3 2 4 6 5")).toEqual(["1 of 1 wedges are folded over or inside out."]);
    expect(report("SmallDisplacementElement3D6N", "1 1 1 2 9 4 5 6")[0]).toContain("wedges are badly skewed");
  });

  it("judges pyramids, and higher-order elements by their corners", () => {
    expect(report("Element3D5N", "1 1 1 2 7 3 8")).toEqual([]);
    expect(report("Element3D5N", "1 1 1 3 7 2 8")).toEqual(["1 of 1 pyramids are folded over or inside out."]);
    expect(report("Element3D10N", "1 1 1 3 2 4 5 5 5 5 5 5")).toContain("1 of 1 tetrahedra are inside out (negative volume).");
  });

  it("flags a mid-side node dragged far from its edge", () => {
    // Node 10 is the middle of edge 1-2; node 7 is nowhere near it.
    const mids = "Begin Nodes\n1 0 0 0\n2 1 0 0\n3 0 1 0\n10 0.5 0 0\n11 0.5 0.5 0\n12 0 0.5 0\n13 0.9 -0.4 0\nEnd Nodes\n";
    const found = (element: string) => runPreflight({ caseSettings: {}, mdpaText: `${mids}Begin Elements ShellElement3D6N\n1 1 ${element}\nEnd Elements\n` }).findings.map(f => f.message);
    expect(found("1 2 3 10 11 12")).toEqual([]);
    expect(found("1 2 3 13 11 12")).toEqual(["1 of 1 higher-order elements have a mid-side node far from the middle of its edge, which distorts them."]);
  });
});

it("blocks the shell element and material pairs that cannot be solved", () => {
  const run = (elementBase: string, lawId: string) => runPreflight({ caseSettings: { problemtypeId: "structural", values: { problem: { elementBase } }, assignments: [], materials: [{ smpPath: "Plate", lawId, values: {} }] } } as never)
    .findings.filter(f => f.check === "shell-law").length;
  expect([run("ShellThinElement", "shell"), run("ShellThickElementCorotational", "linear_elastic_3d"), run("CSDSG3ThickShellLinearElement", "linear_elastic_3d"), run("CSDSG3ThickShellLinearElement", "shell")]).toEqual([1, 1, 1, 0]);
});

it("blocks an optimisation limit that is a whole number", () => {
  const run = (refValue: number) => runPreflight({ caseSettings: { problemtypeId: "optimization", collections: { constraints: [{ name: "half", values: { refMode: "value", refValue } }] } } } as never)
    .findings.filter(f => f.check === "whole-limit").length;
  expect([run(1403600), run(1403600.5)]).toEqual([1, 0]);
});
