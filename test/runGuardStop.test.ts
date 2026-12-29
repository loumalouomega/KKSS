import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { WorkflowService } from "../app/main/services/workflows/service";
import { planRevision } from "../app/main/services/workflows/queue";
import type { Json } from "../app/main/services/workflows/contracts";
import { CONVERGENCE_ADAPTERS } from "../mesh-host/src/problemtype/mainKratosTemplate";

const adapter = CONVERGENCE_ADAPTERS.structural;
const step = (iteration: number, converged: boolean, residual = 1e-3) =>
  JSON.stringify({ adapter, version: 2, event: "step", iteration, time: iteration * 0.1, converged, residual, criterion: "residual_criterion" });
const end = JSON.stringify({ adapter, version: 2, event: "end", completed: true });

describe("run guards stop an active solve through the queue", () => {
  const temp = () => fs.mkdtemp(path.join(os.tmpdir(), "kkss-guard-"));
  const calls: [string, Record<string, unknown>][] = [];
  const serviceFor = (root: string, statusCreatedAt: number = Date.now(), monitorRows?: { frame: number; time: number; values: (number | null)[] }[]) => new WorkflowService({ root: () => root, activeMesh: () => undefined,
    runtime: { discover: async () => ({ command: "uvx", args: [] }) }, environment: () => ({ python: "python", env: {} }),
    open: async () => undefined, changed: () => undefined,
    callMcpTool: async (name, args) => {
      calls.push([name, args]);
      const ids = args as { requestId?: unknown; ownerId?: unknown };
      if (name === "mesh__case_status") {
        return { structuredContent: { executionReceipt: { version: 1, requestId: ids.requestId, ownerId: ids.ownerId, state: "running", artifacts: [], createdAt: statusCreatedAt } } };
      }
      if (name === "mesh__case_stop") {
        return { structuredContent: { executionReceipt: { version: 1, requestId: ids.requestId, ownerId: ids.ownerId, state: "cancelled", artifacts: [], createdAt: statusCreatedAt, updatedAt: Date.now() } } };
      }
      if (name === "mesh__case_monitors") {
        return { structuredContent: monitorRows === undefined
          ? { available: true, monitors: [] }
          : { available: true, monitors: [{ id: "m1", name: "m1", rows: monitorRows }] } };
      }
      return { structuredContent: {} };
    },
    toolReady: () => true, prepareQueue: async () => undefined });
  /** A running solve with guards plus a waiting mesh task depending on it. */
  async function setup(guards: Record<string, unknown>, monitor: string | undefined, statusCreatedAt: number = Date.now()) {
    calls.length = 0;
    const root = await temp();
    const service = serviceFor(root, statusCreatedAt);
    const invoke = async (name: string, args: Record<string, unknown>) => service.tools().find(t => t.name === `app__${name}`)!.invoke(args);
    await fs.writeFile(path.join(root, "beam.step"), "geometry");
    const study = (await invoke("study_create", { name: "Beam", source: path.join(root, "beam.step") })) as { id: string; source: { path: string; revision: string } };
    const runDir = path.join(root, ".kkss", "runs", "rG", "solve");
    await fs.mkdir(runDir, { recursive: true });
    if (monitor !== undefined) await fs.writeFile(path.join(runDir, "kkss-convergence-v2.jsonl"), monitor);
    await service.store().update(p => {
      const stored = p.studies.find(s => s.id === study.id)!;
      p.queue.tasks.push({
        id: "s1", studyId: study.id, runId: "rG", kind: "solve", state: "running", dependencies: [],
        resources: { threads: 1, verified: true },
        args: { problemtype: "structural", runDirectory: ".kkss/runs/rG/solve", runtimeRevision: "x", threads: 1, guards: guards as Json },
        inputRevision: "x", requiredArtifacts: [],
        receipt: { version: 1, requestId: "s1", ownerId: study.id, state: "running", artifacts: [], startedAt: Date.now() },
      }, {
        id: "b1", studyId: study.id, runId: "rB", kind: "mesh", state: "waiting", dependencies: ["s1"],
        resources: { threads: 1, verified: true },
        args: { source: stored.source as unknown as Json, output: ".kkss/runs/rB/input/beam.mdpa", handoff: ".kkss/runs/rB/handoff.json", options: {}, sourceRevision: stored.source.revision },
        inputRevision: "x", requiredArtifacts: [],
      });
    });
    return { root, service, invoke };
  }
  const resumeAll = (invoke: (name: string, args: Record<string, unknown>) => Promise<unknown>, tasks: { id: string }[]) =>
    invoke("queue_resume", { planRevision: planRevision(tasks as never) });
  const queued = async (service: WorkflowService) =>
    (await service.snapshot() as { project: { queue: { tasks: { id: string; state: string; error?: string; receipt?: { state: string; guard?: { kind: string; detail: string } } }[] } } }).project.queue.tasks;

  it("stops a diverging run through the cooperative stop and holds its dependent", async () => {
    const { root, service, invoke } = await setup({ divergence: { factor: 5, windowSteps: 3 } }, [step(1, true, 1), step(2, true, 2), step(3, false, 30), end].join("\n"));
    try {
      await resumeAll(invoke, (await service.snapshot() as { project: { queue: { tasks: { id: string }[] } } }).project.queue.tasks);
      const tasks = await queued(service);
      const solve = tasks.find(t => t.id === "s1")!;
      expect(solve.state).toBe("cancelled");
      expect(solve.receipt?.guard?.kind).toBe("divergence");
      expect(solve.error).toMatch(/Stopped by guard \(divergence\)/);
      expect(calls.map(c => c[0])).toContain("mesh__case_stop");
      const dependent = tasks.find(t => t.id === "b1")!;
      expect(dependent.state).toBe("held");
      expect(dependent.error).toMatch(/stopped by guard \(divergence\)/);
      expect(dependent.error).toMatch(/run rG/);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it("stops a run past its wall-clock limit", async () => {
    const { root, service, invoke } = await setup({ wallClockSeconds: 60 }, [step(1, true), end].join("\n"), Date.now() - 3_600_000);
    try {
      await resumeAll(invoke, (await service.snapshot() as { project: { queue: { tasks: { id: string }[] } } }).project.queue.tasks);
      const tasks = await queued(service);
      expect(tasks.find(t => t.id === "s1")!.receipt?.guard?.kind).toBe("wallClock");
      expect(tasks.find(t => t.id === "b1")!.state).toBe("held");
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it("never stops a run whose guards cannot be evaluated", async () => {
    // Converged monitor, no plateau data: nothing fires, and no stop is attempted.
    const { root, service, invoke } = await setup(
      { wallClockSeconds: 3600, divergence: { factor: 5, windowSteps: 3 }, plateau: { tolerance: 0.5, windowFrames: 3 } },
      [step(1, true), step(2, true), end].join("\n"),
    );
    try {
      await resumeAll(invoke, (await service.snapshot() as { project: { queue: { tasks: { id: string }[] } } }).project.queue.tasks);
      const tasks = await queued(service);
      expect(calls.map(c => c[0])).not.toContain("mesh__case_stop");
      expect(tasks.find(t => t.id === "s1")!.state).toBe("running");
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it("stops a run when every saved monitor plateaued", async () => {
    calls.length = 0;
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "kkss-guard-"));
    try {
      const service = serviceFor(root, Date.now(), [
        { frame: 0, time: 0, values: [10.0] }, { frame: 1, time: 1, values: [10.05] }, { frame: 2, time: 2, values: [10.02] },
      ]);
      const invoke = async (name: string, args: Record<string, unknown>) => service.tools().find(t => t.name === `app__${name}`)!.invoke(args);
      await fs.writeFile(path.join(root, "beam.step"), "geometry");
      await fs.writeFile(path.join(root, "m.mdpa"), "Begin Nodes\n1 0 0 0\nEnd Nodes\n");
      const study = await invoke("study_create", { name: "Beam", source: path.join(root, "beam.step") }) as unknown as { id: string };
      await fs.writeFile(path.join(root, "m.kratosmonitors.json"), JSON.stringify({ monitors: [{ id: "m1", name: "m1", source: { type: "point", variable: "TEMPERATURE", coordinates: [0, 0, 0] } }] }));
      await service.store().update(p => {
        const stored = p.studies.find(s => s.id === study.id)!;
        stored.mesh = { kind: "project", path: "m.mdpa", revision: "r" };
        p.queue.tasks.push({
          id: "s1", studyId: study.id, runId: "rG", kind: "solve", state: "running", dependencies: [],
          resources: { threads: 1, verified: true },
          args: { problemtype: "structural", mesh: ".kkss/runs/rG/input/m.mdpa", runDirectory: ".kkss/runs/rG/solve", runtimeRevision: "x", threads: 1, guards: { plateau: { tolerance: 0.5, windowFrames: 3 } } },
          inputRevision: "x", requiredArtifacts: [],
          receipt: { version: 1, requestId: "s1", ownerId: study.id, state: "running", artifacts: [], startedAt: Date.now() },
        });
      });
      await resumeAll(invoke, (await service.snapshot() as { project: { queue: { tasks: { id: string }[] } } }).project.queue.tasks);
      const tasks = await queued(service);
      expect(calls.map(c => c[0])).toContain("mesh__case_monitors");
      expect(calls.map(c => c[0])).toContain("mesh__case_stop");
      expect(tasks.find(t => t.id === "s1")!.receipt?.guard?.kind).toBe("plateau");
      expect(tasks.find(t => t.id === "s1")!.state).toBe("cancelled");
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe("guard policy in previews", () => {
  const planTemp = () => fs.mkdtemp(path.join(os.tmpdir(), "kkss-guard-plan-"));
  async function planned(problemtypeId = "structural") {
    const root = await planTemp();
    const service = new WorkflowService({ root: () => root, activeMesh: () => undefined,
      runtime: { discover: async () => ({ command: "uvx", args: [] }) }, environment: () => ({ python: "python", env: {} }),
      open: async () => undefined, changed: () => undefined });
    const invoke = async (name: string, args: Record<string, unknown>) => service.tools().find(t => t.name === `app__${name}`)!.invoke(args);
    await fs.writeFile(path.join(root, "beam.step"), "geometry");
    const study = (await invoke("study_create", { name: "Beam", source: path.join(root, "beam.step") })) as { id: string };
    if (problemtypeId !== "structural") {
      await service.store().update(p => { p.studies.find(s => s.id === study.id)!.caseSettings = { problemtypeId } as never; });
    }
    return { root, service, invoke, study };
  }
  it("freezes guards into the solve args and names them in the summary", async () => {
    const { root, invoke, study } = await planned();
    try {
      const held = (await invoke("queue_plan_preview", {
        studyId: study.id, reuseMesh: false,
        guards: { wallClockSeconds: 3600, divergence: { factor: 5, windowSteps: 3 }, plateau: { tolerance: 0.5, windowFrames: 3 } },
      })) as { tasks: { kind: string; args: Record<string, unknown> }[]; summary: string[] };
      const solve = held.tasks.find(t => t.kind === "solve")!;
      expect(solve.args.guards).toEqual({ wallClockSeconds: 3600, divergence: { factor: 5, windowSteps: 3 }, plateau: { tolerance: 0.5, windowFrames: 3 } });
      expect(held.summary.join("\n")).toMatch(/guards \(wall clock 3600s, divergence ×5\/3 steps, plateau Δ0\.5\/3 frames\)/);
      const plain = (await invoke("queue_plan_preview", { studyId: study.id, reuseMesh: false })) as { tasks: { kind: string; args: Record<string, unknown> }[] };
      expect("guards" in plain.tasks.find(t => t.kind === "solve")!.args).toBe(false);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
  it("refuses invalid guard specs", async () => {
    const { root, invoke, study } = await planned();
    try {
      await expect(invoke("queue_plan_preview", { studyId: study.id, reuseMesh: false, guards: { wallClockSeconds: 0 } }))
        .rejects.toThrow(/positive number/);
      await expect(invoke("queue_plan_preview", { studyId: study.id, reuseMesh: false, guards: { divergence: { factor: 1, windowSteps: 3 } } }))
        .rejects.toThrow(/greater than 1/);
      await expect(invoke("queue_plan_preview", { studyId: study.id, reuseMesh: false, guards: {} }))
        .rejects.toThrow(/at least one guard/);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
  it("says in the preview when a guard cannot be evaluated", async () => {
    const noAdapter = await planned("fsi");
    try {
      const preview = (await noAdapter.invoke("queue_plan_preview", {
        studyId: noAdapter.study.id, reuseMesh: false, guards: { divergence: { factor: 2, windowSteps: 2 } },
      })) as { summary: string[] };
      expect(preview.summary.join("\n")).toMatch(/divergence guard cannot be evaluated for problemtype "fsi"/);
    } finally {
      await fs.rm(noAdapter.root, { recursive: true, force: true });
    }
    const noMonitors = await planned();
    try {
      const preview = (await noMonitors.invoke("queue_plan_preview", {
        studyId: noMonitors.study.id, reuseMesh: false, guards: { plateau: { tolerance: 0.5, windowFrames: 3 } },
      })) as { summary: string[] };
      expect(preview.summary.join("\n")).toMatch(/plateau guard needs saved monitors/);
    } finally {
      await fs.rm(noMonitors.root, { recursive: true, force: true });
    }
  });
});
