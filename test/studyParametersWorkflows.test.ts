/**
 * Named study parameters through the real `WorkflowService`: set/preview/
 * apply, plan integration (single-study, sweeps, geometry rows), goal-seek
 * name resolution and journal carry-over.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { WorkflowService } from "../app/main/services/workflows/service";
import type { StudyParameter } from "../app/main/services/workflows/studyParameters";

const serviceFor = (root: string) => new WorkflowService({ root: () => root, activeMesh: () => undefined,
  runtime: { discover: async () => ({ command: "uvx", args: [] }) }, environment: () => ({ python: "python", env: {} }),
  open: async () => undefined, changed: () => undefined });
const invoke = (service: WorkflowService, name: string, args: Record<string, unknown>) =>
  service.tools().find((t) => t.name === `app__${name}`)!.invoke(args) as Promise<any>;

const temp = () => fs.mkdtemp(path.join(os.tmpdir(), "kkss-params-"));

async function makeStudy(root: string, geometry = "geometry-bytes"): Promise<{ service: WorkflowService; studyId: string }> {
  const service = serviceFor(root);
  await fs.writeFile(path.join(root, "beam.step"), geometry);
  await fs.writeFile(path.join(root, "beam.step.edits.json"),
    JSON.stringify({ version: 1, source: "beam.step", ops: [], variables: [{ name: "L", expr: "20", value: 20 }] }));
  await fs.writeFile(path.join(root, "beam.mdpa"), "Begin ModelPart\nBegin SubModelPart Inlet\nEnd SubModelPart\n");
  const study = (await invoke(service, "study_create", { name: "Beam", source: path.join(root, "beam.step") })) as { id: string };
  await invoke(service, "study_attach_mesh", { studyId: study.id, meshPath: path.join(root, "beam.mdpa") });
  await invoke(service, "study_set_settings", { studyId: study.id, caseSettings: { problemtypeId: "structural", thickness: 2 } });
  return { service, studyId: study.id };
}


const param = (p: Partial<StudyParameter> & { name: string }): StudyParameter =>
  ({ expression: "1", targets: [], ...p });

async function applyTable(service: WorkflowService, studyId: string, table: StudyParameter[]): Promise<string> {
  const preview = (await invoke(service, "study_parameters_set", { studyId, parameters: table })) as {
    proposedRevision: string;
  };
  const applied = (await invoke(service, "study_parameters_set",
    { studyId, parameters: table, apply: true, expectedParametersRevision: preview.proposedRevision })) as {
    proposedRevision: string;
  };
  return applied.proposedRevision;
}

describe("study parameters set and read", () => {
  it("previews old → new, then applies as one revision-bound edit", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeStudy(root);
      const table = [
        param({ name: "T", expression: "2 * 3", targets: [{ kind: "caseSettings", path: "thickness" }] }),
        param({ name: "W", expression: "T + 1", targets: [{ kind: "cadVariable", name: "L" }] }),
      ];
      const preview = (await invoke(service, "study_parameters_set", { studyId, parameters: table })) as {
        applied: boolean; rows: { status: string }[]; findings: unknown[]; wouldChange: number; proposedRevision: string;
      };
      expect(preview.applied).toBe(false);
      expect(preview.findings).toEqual([]);
      expect(preview.wouldChange).toBe(2);
      expect(preview.rows.map(r => r.status)).toEqual(["applied", "applied"]);
      // Nothing persisted by a preview.
      const read = (await invoke(service, "study_parameters", { studyId })) as { parameters: unknown[] };
      expect(read.parameters).toEqual([]);
      const applied = (await invoke(service, "study_parameters_set",
        { studyId, parameters: table, apply: true, expectedParametersRevision: preview.proposedRevision })) as {
        applied: boolean; parametersRevision: string;
      };
      expect(applied.applied).toBe(true);
      expect(applied.parametersRevision).toBe(preview.proposedRevision);
      const after = (await invoke(service, "study_parameters", { studyId })) as {
        values: Record<string, number>; rows: { parameter: string; status: string; oldValue: number }[];
      };
      expect(after.values).toEqual({ T: 6, W: 7 });
      expect(after.rows.map(r => [r.parameter, r.status])).toEqual([["T", "unchanged"], ["W", "applied"]]);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it("refuses a stale revision and a finding on apply", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeStudy(root);
      const table = [param({ name: "T", expression: "1", targets: [{ kind: "caseSettings", path: "gone" }] })];
      const preview = (await invoke(service, "study_parameters_set", { studyId, parameters: table })) as {
        findings: { message: string }[]; proposedRevision: string;
      };
      expect(preview.findings.map(f => f.message)).toEqual(['Parameter "T": target caseSettings path "gone" no longer exists.']);
      await expect(invoke(service, "study_parameters_set", { studyId, parameters: table, apply: true, expectedParametersRevision: "wrong" }))
        .rejects.toThrow(/changed since it was previewed/);
      await expect(invoke(service, "study_parameters_set", { studyId, parameters: table, apply: true, expectedParametersRevision: preview.proposedRevision }))
        .rejects.toThrow(/no longer exists/);
      await expect(invoke(service, "study_parameters_set", { studyId, parameters: table, apply: true }))
        .rejects.toThrow(/expectedParametersRevision/);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it("refuses a malformed table up front", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeStudy(root);
      await expect(invoke(service, "study_parameters_set", { studyId, parameters: [{ name: "9bad", expression: "1", targets: [] }] }))
        .rejects.toThrow(/needs a name/);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
});

describe("parameters in single-study plans", () => {
  it("refuses to enqueue a plan previewed before the parameters changed", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeStudy(root);
      const plan = (await invoke(service, "queue_plan_preview", { studyId, reuseMesh: true })) as { previewId: string };
      await applyTable(service, studyId,
        [param({ name: "T", expression: "4", targets: [{ kind: "caseSettings", path: "thickness" }] })]);
      await expect(invoke(service, "queue_enqueue", { previewId: plan.previewId })).rejects.toThrow(/changed after preview/);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
  it("applies case targets into the planned tasks without a geometry row", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeStudy(root);
      await applyTable(service, studyId,
        [param({ name: "T", expression: "4", targets: [{ kind: "caseSettings", path: "thickness" }] })]);
      const preview = (await invoke(service, "queue_plan_preview", { studyId, reuseMesh: true })) as {
        tasks: { kind: string; args: Record<string, unknown> }[];
      };
      expect(preview.tasks.map(t => t.kind)).toEqual(["generate", "solve"]);
      expect((preview.tasks.find(t => t.kind === "solve")!.args.caseState as Record<string, unknown>).thickness).toBe(4);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it("turns CAD-variable bindings into a geometry row and refuses mesh reuse", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeStudy(root);
      const table = [param({ name: "W", expression: "10", targets: [{ kind: "cadVariable", name: "L" }] })];
      await applyTable(service, studyId, table);
      await expect(invoke(service, "queue_plan_preview", { studyId, reuseMesh: true })).rejects.toThrow(/cannot be reused/);
      const plan = (await invoke(service, "queue_plan_preview", { studyId, reuseMesh: false })) as {
        tasks: { kind: string; args: Record<string, unknown> }[];
      };
      expect(plan.tasks.map(t => t.kind)).toEqual(["geometry", "mesh", "generate", "solve"]);
      expect((plan.tasks.find(t => t.kind === "geometry")!.args.variables as Record<string, string>)).toEqual({ L: "10" });
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
});

describe("parameters in sweeps", () => {
  it("sweeps a parameter by name over its targets", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeStudy(root);
      const table = [param({ name: "T", expression: "2", targets: [{ kind: "caseSettings", path: "thickness" }] })];
      await applyTable(service, studyId, table);
      const sweep = (await invoke(service, "queue_parameter_sweep_preview",
        { studyId, reuseMesh: true, parameters: [{ path: "T", values: [10, 20] }] })) as {
        summary: string[]; variants: { differences: string }[];
      };
      expect(sweep.summary[0]).toMatch(/"T" is a study parameter/);
      expect(sweep.variants).toHaveLength(2);
      expect(sweep.variants.map(v => v.differences)).toEqual([["thickness"], ["thickness"]]);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it("refuses an explicit row setting that a parameter also binds", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeStudy(root);
      const table = [param({ name: "T", expression: "2", targets: [{ kind: "caseSettings", path: "thickness" }] })];
      await applyTable(service, studyId, table);
      await expect(invoke(service, "queue_parameter_sweep_preview",
        { studyId, reuseMesh: true, parameters: [{ path: "thickness", values: [1, 2] }] }))
        .rejects.toThrow(/move it through the parameter/);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it("sweeps a CAD-bound parameter through geometry rows and refuses mesh reuse", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeStudy(root);
      const table = [param({ name: "W", expression: "10", targets: [{ kind: "cadVariable", name: "L" }] })];
      await applyTable(service, studyId, table);
      await expect(invoke(service, "queue_parameter_sweep_preview",
        { studyId, reuseMesh: true, parameters: [{ path: "W", values: [10, 20] }] }))
        .rejects.toThrow(/regenerate the mesh/);
      const sweep = (await invoke(service, "queue_parameter_sweep_preview",
        { studyId, reuseMesh: false, parameters: [{ path: "W", values: [10, 20] }] })) as {
        variants: { runId: string }[]; summary: string[];
      };
      expect(sweep.variants).toHaveLength(2);
      expect(sweep.summary.join("\n")).toMatch(/CAD variables L = 10/);
      expect(sweep.summary.join("\n")).toMatch(/CAD variables L = 20/);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it("refuses a geometry sweep and a continue when CAD variables are bound", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeStudy(root);
      const table = [param({ name: "W", expression: "10", targets: [{ kind: "cadVariable", name: "L" }] })];
      await applyTable(service, studyId, table);
      await expect(invoke(service, "queue_geometry_sweep_preview", { studyId, variable: "L", values: ["10"] }))
        .rejects.toThrow(/Sweep the parameter by name/);
      // A finished run with restart files still cannot continue: the restart
      // needs the source run's mesh byte for byte.
      await service.store().update(p => {
        const study = p.studies.find(s => s.id === studyId)!;
        study.runs.push({ id: "run-1", studyId, sourceRevision: study.source.revision, meshRevision: study.mesh!.revision, settings: {}, directory: ".kkss/runs/run-1", state: "succeeded", artifacts: [] });
      });
      await fs.mkdir(path.join(root, ".kkss", "runs", "run-1", "solve", "case__restart_files"), { recursive: true });
      await fs.writeFile(path.join(root, ".kkss", "runs", "run-1", "solve", "case__restart_files", "step_3.rest"), "restart");
      await expect(invoke(service, "queue_plan_preview", { studyId, reuseMesh: true, continueFrom: { runId: "run-1" } }))
        .rejects.toThrow(/byte for byte/);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
});

describe("parameters in goal-seek and journals", () => {
  it("resolves the goal-seek value from the named parameter", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeStudy(root);
      const table = [param({ name: "T", expression: "5", targets: [{ kind: "caseSettings", path: "thickness" }] })];
      await applyTable(service, studyId, table);
      const iterates = (await invoke(service, "goal_seek_iterates", {
        studyId, parameterPath: "T", field: "DISPLACEMENT", kind: "Nodal",
        component: "magnitude", region: "global", reduction: "max", unit: "m",
      })) as { start: number | null; iterates: unknown[] };
      expect(iterates.start).toBe(5);
      expect(iterates.iterates).toEqual([]);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it("carries parameters through a journal export and replay", async () => {
    const root = await temp(), target = await temp();
    try {
      const { service, studyId } = await makeStudy(root);
      const table = [param({ name: "T", expression: "4", targets: [{ kind: "caseSettings", path: "thickness" }] })];
      await applyTable(service, studyId, table);
      const journal = (await invoke(service, "study_journal_export", { studyId })) as {
        study: { parameters: { name: string }[] }; plan: { kinds: string[] };
      };
      expect(journal.study.parameters.map(p => p.name)).toEqual(["T"]);
      expect(journal.plan.kinds).toEqual(["generate", "solve"]);
      await fs.writeFile(path.join(target, "beam.step"), "geometry-bytes");
      await fs.writeFile(path.join(target, "beam.mdpa"), "Begin ModelPart\nBegin SubModelPart Inlet\nEnd SubModelPart\n");
      const replay = serviceFor(target);
      const result = await replay.headlessReplayDocument(JSON.parse(JSON.stringify(journal)), "Beam replay");
      expect(result.tasks.map(t => t.kind)).toEqual(["generate", "solve"]);
      const project = (await replay.store().read()) as { studies: { id: string; parameters: { name: string }[] }[] };
      expect(project.studies.find(s => s.id === result.studyId)!.parameters.map(p => p.name)).toEqual(["T"]);
      expect((result.tasks.find(t => t.kind === "solve")!.args.caseState as Record<string, unknown>).thickness).toBe(4);
    } finally { await fs.rm(root, { recursive: true, force: true }); await fs.rm(target, { recursive: true, force: true }); }
  });
});
