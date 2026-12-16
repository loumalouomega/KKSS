import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readMdpaRegions } from "../app/main/services/workflows/meshCounts";
import type { Study } from "../app/main/services/workflows/contracts";
import {
  applyStudyTemplate,
  extractStudyTemplate,
  listTemplateFiles,
  saveTemplateFile,
} from "../app/main/services/workflows/templates";

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-tpl-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("study templates", () => {
  it("extracts region placeholders without meshes, results, or absolute paths", async () => {
    const study: Study = {
      id: "study-1",
      name: "Cantilever",
      source: { kind: "external", path: "/abs/path/cantilever.step", revision: "rev-1" },
      meshing: { size: 2.5, absoluteLeak: "/tmp/do-not-keep" },
      mesh: { kind: "project", path: "mesh.mdpa", revision: "rev-m" },
      caseSettings: {
        problemtype: "structural",
        assignments: [
          { smpPath: "FixedSupport", conditionId: "Displacement" },
          { smpPath: "TipLoad", conditionId: "PointLoad" },
        ],
        materials: [{ smpPath: "Body", lawId: "LinearElastic3D" }],
      },
      runs: [
        {
          id: "run-1",
          studyId: "study-1",
          sourceRevision: "rev-1",
          meshRevision: "rev-m",
          settings: {},
          directory: ".kkss/runs/run-1",
          state: "succeeded",
          artifacts: [],
          evidence: {
            version: 1,
            runId: "run-1",
            findings: [],
            mesh: {},
            convergence: { adapter: "structural", state: "converged", samples: [] },
            quantities: [
              {
                field: "DISPLACEMENT",
                kind: "Nodal",
                component: "magnitude",
                region: "TipLoad",
                time: 1,
                reduction: "max",
                unit: "m",
                value: 0.004,
                runId: "run-1",
                source: { kind: "project", path: "result.vtu", revision: "rev-r" },
              },
            ],
          },
        },
      ],
    };

    const template = extractStudyTemplate(study, {
      name: "Beam Template",
      regionLabels: { FixedSupport: "the fixed face", TipLoad: "the loaded tip" },
      resources: { threads: 4, mpiRanks: 0 },
    });

    expect(template.version).toBe(1);
    expect(template.problemtype).toBe("structural");
    expect(template.placeholders).toHaveLength(3);
    expect(template.placeholders[0]?.label).toBe("the fixed face");
    expect(JSON.stringify(template)).not.toContain("/abs/path");
    expect(JSON.stringify(template)).not.toContain("/tmp/do-not-keep");
    expect(JSON.stringify(template)).not.toContain("mesh.mdpa");
    expect(JSON.stringify(template)).not.toContain("result.vtu");
    expect(template.quantities[0]?.region).toBe("{{region:2}}");

    const dir = makeTempDir();
    await saveTemplateFile(dir, template);
    const loaded = await listTemplateFiles(dir);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.template.id).toBe("beam-template");

    // Apply with explicit map + name-matched prefill from a streamed MDPA.
    const mesh = path.join(dir, "template.mdpa");
    fs.writeFileSync(mesh, "// mesh\n".repeat(32768) + ["ClampFace", "EndEdge", "Body"]
      .map(name => `Begin SubModelPart ${name}\nEnd SubModelPart\n`).join(""));
    const applied = applyStudyTemplate(
      template,
      { "the fixed face": "ClampFace", "{{region:2}}": "EndEdge" },
      await readMdpaRegions(mesh)
    );
    expect(applied.missingPlaceholders).toEqual([]);
    expect(applied.caseSettings).toMatchObject({
      assignments: [
        { smpPath: "ClampFace", conditionId: "Displacement" },
        { smpPath: "EndEdge", conditionId: "PointLoad" },
      ],
      materials: [{ smpPath: "Body", lawId: "LinearElastic3D" }],
    });
  });

  it("reports missing placeholders when target regions cannot be matched", () => {
    const template = extractStudyTemplate(
      {
        id: "s2",
        name: "Flow",
        source: { kind: "project", path: "duct.step", revision: "r1" },
        meshing: {},
        caseSettings: { assignments: [{ smpPath: "Inlet", conditionId: "Velocity" }] },
        runs: [],
      },
      { name: "Duct" }
    );
    const res = applyStudyTemplate(template, {}, ["Wall"]);
    expect(res.missingPlaceholders).toEqual(["{{region:1}} (Inlet)"]);
  });
});
