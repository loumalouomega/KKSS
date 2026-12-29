import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { WorkflowService } from "../app/main/services/workflows/service";
import { fingerprint } from "../app/main/services/workflows/project";
import type { Json } from "../app/main/services/workflows/contracts";
import { monitorVerdict } from "../app/main/services/workflows/review";
import { planRevision } from "../app/main/services/workflows/queue";
import { CONVERGENCE_ADAPTERS } from "../mesh-host/src/problemtype/mainKratosTemplate";
import { nextIterate, type Iterate, type SeekSpec } from "../app/main/services/workflows/goalSeek";
import { parameterPlotSvg, parameterTables } from "../app/main/services/workflows/parameterTable";

const adapter = CONVERGENCE_ADAPTERS.structural;
const step = (iteration: number, converged: boolean | null) =>
  JSON.stringify({ adapter, version: 2, event: "step", iteration, time: iteration * 0.1, converged, residual: 1e-3, criterion: "residual_criterion" });
const end = JSON.stringify({ adapter, version: 2, event: "end", completed: true });

describe("monitorVerdict", () => {
  it("reads converged only for a completed all-converged monitor on a succeeded run", () => {
    const text = [step(1, true), step(2, true), end].join("\n");
    const verdict = monitorVerdict(text, "structural", true);
    expect(verdict.state).toBe("converged");
    expect("step" in verdict).toBe(false);
    expect(monitorVerdict(text, "structural", false).state).toBe("unavailable");
    expect(monitorVerdict([step(1, true), step(2, true)].join("\n"), "structural", true).state).toBe("unavailable");
  });
  it("reads diverged with the step and criterion, regardless of run state", () => {
    const text = [step(1, true), step(2, false), end].join("\n");
    expect(monitorVerdict(text, "structural", true)).toMatchObject({ state: "diverged", step: 2, criterion: "residual_criterion" });
    expect(monitorVerdict(text, "structural", false).state).toBe("diverged");
  });
  it("reads unavailable for anything that is not a verdict, never a failure", () => {
    expect(monitorVerdict(undefined, "structural", true).state).toBe("unavailable");
    expect(monitorVerdict("{}", "structural", true).state).toBe("unavailable");
    expect(monitorVerdict([step(1, true), "{"].join("\n"), "structural", true).state).toBe("unavailable");
    expect(monitorVerdict(step(1, true), "structural", true).state).toBe("unavailable");
    expect(monitorVerdict(end, "structural", true).state).toBe("unavailable");
    expect(monitorVerdict(step(1, null), "structural", true).state).toBe("unavailable");
    expect(monitorVerdict("{}", "no-such-problemtype", true)).toMatchObject({ state: "unavailable", adapter: "none" });
  });
});

const spec: SeekSpec = { target: 10, relTolerance: 1e-3, lower: 0, upper: 100, maxStep: 50, maxSolves: 8, initialStep: 5 };

describe("goal-seek stops on a diverged iterate", () => {
  it("stops instead of stepping from a value the solver says is not established", () => {
    const history: Iterate[] = [{ x: 1, y: 2, state: "succeeded", converged: true }, { x: 2, y: 4, state: "succeeded", converged: false }];
    expect(nextIterate(history, spec)).toMatchObject({ kind: "stopped" });
    expect((nextIterate(history, spec) as { reason: string }).reason).toMatch(/did not converge/);
  });
  it("steps on when every iterate converged", () => {
    expect(nextIterate([{ x: 1, y: 2, state: "succeeded", converged: true }], spec)).toMatchObject({ kind: "next" });
    expect(nextIterate([{ x: 1, y: 2, state: "succeeded" }], spec)).toMatchObject({ kind: "next" });
  });
});

describe("parameter tables mark non-converged values", () => {
  const definition = { field: "DISPLACEMENT", kind: "Nodal", component: "X", region: "Tip", time: 1, reduction: "max" };
  const comparison = (convergence: "converged" | "diverged" | "unavailable") => ({
    version: 2 as const, parentStudyId: "p", parentName: "Base", classification: "solver-parameter" as const,
    rows: [
      { studyId: "p", name: "Base", settings: null, state: "succeeded", variation: "solver-parameter" as const, convergence: "converged" as const },
      { studyId: "a", name: "a", settings: null, state: "succeeded", variation: "solver-parameter" as const, convergence },
      { studyId: "b", name: "b", settings: null, state: "succeeded", variation: "solver-parameter" as const, convergence: "converged" as const },
    ],
    differences: [
      { studyId: "a", changes: [{ path: "values.k", baseline: 1, value: 2, baselinePresent: true, valuePresent: true }] },
      { studyId: "b", changes: [{ path: "values.k", baseline: 1, value: 4, baselinePresent: true, valuePresent: true }] },
    ],
    quantities: [{ definition, compatible: true, values: [{ studyId: "p", value: 10 }, { studyId: "a", value: 20 }, { studyId: "b", value: 40 }] }],
    findings: [],
  });
  it("carries convergence per row, reports diverged rows, and marks the plot", () => {
    const [table] = parameterTables(comparison("diverged"), [{ id: "p" }, { id: "a" }, { id: "b" }]);
    expect(table.rows.find(r => r.studyId === "a")!.convergence).toBe("diverged");
    expect(table.findings.join(" ")).toMatch(/1 row did not converge/);
    expect(parameterPlotSvg(table)).toContain("did not converge");
    const [clean] = parameterTables(comparison("converged"), [{ id: "p" }, { id: "a" }]);
    expect(clean.findings.join(" ")).not.toMatch(/did not converge/);
    expect(parameterPlotSvg(clean)).not.toContain("did not converge");
  });
});

describe("hold on non-convergence through the real queue", () => {
  const temp = () => fs.mkdtemp(path.join(os.tmpdir(), "kkss-hold-"));
  const calls: [string, Record<string, unknown>][] = [];
  const serviceFor = (root: string) => new WorkflowService({ root: () => root, activeMesh: () => undefined,
    runtime: { discover: async () => ({ command: "uvx", args: [] }) }, environment: () => ({ python: "python", env: {} }),
    open: async () => undefined, changed: () => undefined,
    callMcpTool: async (name, args) => { calls.push([name, args]); return {}; },
    toolReady: () => true, prepareQueue: async () => undefined });
  /** A succeeded hold-policy solve plus a waiting mesh task depending on it, with the given monitor on disk. */
  async function heldSetup(monitor: string | undefined) {
    calls.length = 0;
    const root = await temp();
    const service = serviceFor(root);
    const invoke = async (name: string, args: Record<string, unknown>) => service.tools().find(t => t.name === `app__${name}`)!.invoke(args);
    await fs.writeFile(path.join(root, "beam.step"), "geometry");
    const study = (await invoke("study_create", { name: "Beam", source: path.join(root, "beam.step") })) as { id: string; source: { path: string; revision: string } };
    const runDir = path.join(root, ".kkss", "runs", "rA", "solve");
    await fs.mkdir(runDir, { recursive: true });
    if (monitor !== undefined) await fs.writeFile(path.join(runDir, "kkss-convergence-v2.jsonl"), monitor);
    await service.store().update(p => {
      const stored = p.studies.find(s => s.id === study.id)!;
      p.queue.tasks.push({
        id: "a1", studyId: study.id, runId: "rA", kind: "solve", state: "succeeded", dependencies: [],
        args: { problemtype: "structural", runDirectory: ".kkss/runs/rA/solve", onNotConverged: "hold" },
        inputRevision: "x", requiredArtifacts: [],
      }, {
        id: "b1", studyId: study.id, runId: "rB", kind: "mesh", state: "waiting", dependencies: ["a1"],
        resources: { threads: 1, verified: true },
        args: { source: stored.source as unknown as Json, output: ".kkss/runs/rB/input/beam.mdpa", handoff: ".kkss/runs/rB/handoff.json", options: {}, sourceRevision: stored.source.revision },
        inputRevision: "x", requiredArtifacts: [],
      });
    });
    return { root, service, invoke };
  }
  const resumeAll = (invoke: (name: string, args: Record<string, unknown>) => Promise<unknown>, tasks: { id: string }[]) =>
    invoke("queue_resume", { planRevision: planRevision(tasks as never) });

  it("holds the dependent with the run, step and criterion, and never calls a runner", async () => {
    const { root, service, invoke } = await heldSetup([step(1, true), step(2, false), end].join("\n"));
    try {
      const before = (await service.snapshot() as { project: { queue: { tasks: { id: string }[] } } }).project.queue.tasks;
      await resumeAll(invoke, before);
      const tasks = (await service.snapshot() as { project: { queue: { tasks: { id: string; state: string; error?: string }[] } } }).project.queue.tasks;
      const held = tasks.find(t => t.id === "b1")!;
      expect(held.state).toBe("held");
      expect(held.error).toMatch(/run rA did not converge \(step 2.*residual_criterion\)/);
      expect(calls).toEqual([]);
      // Resume re-checks the verdict: a converged monitor releases the hold and the task dispatches.
      await fs.writeFile(path.join(root, ".kkss", "runs", "rA", "solve", "kkss-convergence-v2.jsonl"), [step(1, true), step(2, true), end].join("\n"));
      const waiting = (await service.snapshot() as { project: { queue: { tasks: { id: string }[] } } }).project.queue.tasks;
      await resumeAll(invoke, waiting);
      const after = (await service.snapshot() as { project: { queue: { tasks: { id: string; state: string; error?: string }[] } } }).project.queue.tasks;
      expect(after.find(t => t.id === "b1")!.error ?? "").not.toMatch(/did not converge/);
      expect(calls.map(c => c[0])).toContain("cad__export_mesh");
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it("lets converged and unavailable monitors through to dispatch", async () => {
    for (const monitor of [[step(1, true), step(2, true), end].join("\n"), undefined]) {
      const { root, service, invoke } = await heldSetup(monitor);
      try {
        const before = (await service.snapshot() as { project: { queue: { tasks: { id: string }[] } } }).project.queue.tasks;
        await resumeAll(invoke, before);
        const tasks = (await service.snapshot() as { project: { queue: { tasks: { id: string; state: string; error?: string }[] } } }).project.queue.tasks;
        expect(tasks.find(t => t.id === "b1")!.error ?? "").not.toMatch(/did not converge/);
        expect(calls.map(c => c[0])).toContain("cad__export_mesh");
      } finally {
        await fs.rm(root, { recursive: true, force: true });
      }
    }
  });
});

describe("hold policy in previews", () => {
  const temp = () => fs.mkdtemp(path.join(os.tmpdir(), "kkss-hold-plan-"));
  async function planned() {
    const root = await temp();
    const service = new WorkflowService({ root: () => root, activeMesh: () => undefined,
      runtime: { discover: async () => ({ command: "uvx", args: [] }) }, environment: () => ({ python: "python", env: {} }),
      open: async () => undefined, changed: () => undefined });
    const invoke = async (name: string, args: Record<string, unknown>) => service.tools().find(t => t.name === `app__${name}`)!.invoke(args);
    await fs.writeFile(path.join(root, "beam.step"), "geometry");
    const study = (await invoke("study_create", { name: "Beam", source: path.join(root, "beam.step") })) as { id: string };
    return { root, invoke, study };
  }
  it("freezes hold into the solve args and names it in the summary, leaving continue plans byte-identical", async () => {
    const { root, invoke, study } = await planned();
    try {
      const held = (await invoke("queue_plan_preview", { studyId: study.id, reuseMesh: false, onNotConverged: "hold" })) as { tasks: { kind: string; args: Record<string, unknown> }[]; summary: string[] };
      const solve = held.tasks.find(t => t.kind === "solve")!;
      expect(solve.args.onNotConverged).toBe("hold");
      expect(held.summary.join("\n")).toMatch(/hold dependents when not converged/);
      const plain = (await invoke("queue_plan_preview", { studyId: study.id, reuseMesh: false })) as { tasks: { kind: string; args: Record<string, unknown> }[] };
      expect("onNotConverged" in plain.tasks.find(t => t.kind === "solve")!.args).toBe(false);
      // Run directories carry fresh ids per preview, so compare with them normalized: only the policy flag differs.
      const norm = (args: Record<string, unknown>) => fingerprint(JSON.parse(JSON.stringify(args).replace(/\.kkss\/runs\/[^/]+/g, ".kkss/runs/RUN")));
      const solveArgs = (tasks: { kind: string; args: Record<string, unknown> }[]) => tasks.find(t => t.kind === "solve")!.args;
      expect(norm(solveArgs(held.tasks))).not.toBe(norm(solveArgs(plain.tasks)));
      const explicit = (await invoke("queue_plan_preview", { studyId: study.id, reuseMesh: false, onNotConverged: "continue" })) as { tasks: { kind: string; args: Record<string, unknown> }[] };
      expect("onNotConverged" in explicit.tasks.find(t => t.kind === "solve")!.args).toBe(false);
      expect(norm(solveArgs(explicit.tasks))).toBe(norm(solveArgs(plain.tasks)));
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
  it("refuses an invalid policy value", async () => {
    const { root, invoke, study } = await planned();
    try {
      await expect(invoke("queue_plan_preview", { studyId: study.id, reuseMesh: false, onNotConverged: "sometimes" }))
        .rejects.toThrow(/must be "hold" or "continue"/);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
  it("carries the policy through a parameter sweep", async () => {
    const { root, invoke, study } = await planned();
    try {
      const swept = (await invoke("queue_parameter_sweep_preview", {
        studyId: study.id, reuseMesh: false, onNotConverged: "hold",
        parameters: [{ path: "values.problem.timeStep", values: [0.05, 0.1] }],
      })) as { runCount: number };
      expect(swept.runCount).toBe(2);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
