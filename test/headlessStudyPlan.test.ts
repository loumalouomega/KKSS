import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { WorkflowService } from "../app/main/services/workflows/service";
import {
  assertPlanDocumentForEnqueue,
  buildPlanDocument,
  parsePlanDocument,
  parseSweepFile,
  planDocumentFingerprint,
} from "../app/main/headless/studyPlanCore";
import { parseHeadlessCli } from "../app/main/headless/studyRunCore";
import { planRevision } from "../app/main/services/workflows/queue";

const ok = (argv: string[]) => {
  const r = parseHeadlessCli(argv);
  if (!r || !r.ok) throw new Error(JSON.stringify(r));
  return r.options;
};

describe("headless plan/enqueue CLI parsing", () => {
  it("parses study plan with its options", () => {
    const o = ok(["kkss", "--headless", "study", "plan", "/p", "--study", "s1"]);
    expect(o).toMatchObject({ command: "plan", project: "/p", study: "s1" });
    expect(ok(["kkss", "--headless", "study", "plan", "/p", "--study", "s1", "--stale-only", "--fresh-mesh", "--sweep", "s.json", "--output", "o.json"]))
      .toMatchObject({ command: "plan", staleOnly: true, freshMesh: true, sweepFile: "s.json", output: "o.json" });
    expect(ok(["kkss", "--headless", "study", "plan", "/p", "--study", "s1", "--on-not-converged", "hold"]))
      .toMatchObject({ command: "plan", onNotConverged: "hold" });
    expect(ok(["kkss", "--headless", "study", "plan", "/p", "--study", "s1", "--guards", '{"wallClockSeconds":60}']))
      .toMatchObject({ command: "plan", guards: { wallClockSeconds: 60 } });
  });
  it("parses study enqueue with its approval fingerprint", () => {
    expect(ok(["kkss", "--headless", "study", "enqueue", "/p", "plan.json", "--plan", "abc"]))
      .toMatchObject({ command: "enqueue", project: "/p", documentFile: "plan.json", plan: "abc" });
  });
  it("rejects cross-command options with a reason", () => {
    for (const argv of [
      ["--headless", "study", "plan", "/p"],
      ["--headless", "study", "plan", "/p", "--study", "s1", "--plan", "x"],
      ["--headless", "study", "plan", "/p", "--study", "s1", "--timeout", "5"],
      ["--headless", "study", "enqueue", "/p", "plan.json"],
      ["--headless", "study", "enqueue", "/p", "plan.json", "--plan", "x", "--study", "s1"],
      ["--headless", "study", "run", "/p", "--sweep", "s.json"],
      ["--headless", "study", "run", "/p", "--stale-only"],
      ["--headless", "study", "run", "/p", "--on-not-converged", "hold"],
      ["--headless", "study", "run", "/p", "--guards", '{"wallClockSeconds":60}'],
      ["--headless", "study", "enqueue", "/p", "plan.json", "--plan", "x", "--on-not-converged", "hold"],
      ["--headless", "study", "enqueue", "/p", "plan.json", "--plan", "x", "--guards", '{"wallClockSeconds":60}'],
      ["--headless", "study", "plan", "/p", "--study", "s1", "--on-not-converged", "sometimes"],
      ["--headless", "study", "plan", "/p", "--study", "s1", "--guards", '{"wallClockSeconds":0}'],
      ["--headless", "study", "plan", "/p", "--study", "s1", "--guards", 'nope'],
    ]) {
      const r = parseHeadlessCli(argv);
      expect(r && !r.ok, JSON.stringify(argv)).toBe(true);
    }
  });
});

describe("plan documents", () => {
  const task = (id: string) => ({ id, studyId: "s1", runId: "r1", kind: "solve", state: "waiting", dependencies: [], args: {}, inputRevision: "x", requiredArtifacts: [] });
  it("fingerprints tasks, studies and host", () => {
    const a = [task("t1")];
    const base = planDocumentFingerprint(a as never, undefined, undefined);
    expect(planDocumentFingerprint([{ ...task("t1") }] as never, undefined, undefined)).toBe(base);
    expect(planDocumentFingerprint([task("t2")] as never, undefined, undefined)).not.toBe(base);
    expect(planDocumentFingerprint(a as never, [{ id: "n" }] as never, undefined)).not.toBe(base);
    expect(planDocumentFingerprint(a as never, undefined, "h")).not.toBe(base);
    expect(planRevision(a as never)).not.toBe(base);
  });
  it("round-trips through parse and enforces the approval", () => {
    const tasks = [task("t1")];
    const doc = buildPlanDocument({ studyId: "s1", studyRevision: "sr", tasks: tasks as never, summary: ["s"], runCount: 1, reuseMesh: true });
    expect(parsePlanDocument(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
    assertPlanDocumentForEnqueue(doc, "sr", doc.planRevision);
    expect(() => assertPlanDocumentForEnqueue(doc, "sr", "other")).toThrow(/nothing was persisted/);
    expect(() => assertPlanDocumentForEnqueue(doc, "changed", doc.planRevision)).toThrow(/changed after preview/);
    expect(() => assertPlanDocumentForEnqueue({ ...doc, tasks: [task("t2")] as never }, "sr", doc.planRevision)).toThrow(/edited after it was printed/);
    expect(() => assertPlanDocumentForEnqueue({ ...doc, tasks: [] as never }, "sr", doc.planRevision)).toThrow(/no tasks/);
    const empty = buildPlanDocument({ studyId: "s1", studyRevision: "sr", tasks: [], summary: [], runCount: 0, reuseMesh: true, nothingToDo: true });
    expect(() => assertPlanDocumentForEnqueue(empty, "sr", empty.planRevision)).toThrow(/no work to enqueue/);
    expect(() => parsePlanDocument({ version: 1, kind: "other" })).toThrow();
  });
  it("parses sweep files in both shapes", () => {
    expect(parseSweepFile({ kind: "parameters", parameters: [{ path: "a.b", values: [1] }] }))
      .toMatchObject({ kind: "parameters", reuseMesh: true });
    expect(parseSweepFile({ kind: "parameters", reuseMesh: false, parameterPath: "a", values: [1, 2], mode: "paired" }))
      .toMatchObject({ kind: "parameters", mode: "paired", reuseMesh: false });
    expect(parseSweepFile({ kind: "parameters", sampling: "sobol", count: 5, parameters: [{ path: "a", min: 0, max: 1 }] }))
      .toMatchObject({ kind: "parameters-sampled" });
    expect(parseSweepFile({ kind: "geometry", variable: "t", values: ["1", "2"] }))
      .toMatchObject({ kind: "geometry", mode: "grid" });
    expect(parseSweepFile({ kind: "geometry", variable: "t", values: ["1"], onNotConverged: "hold" }))
      .toMatchObject({ kind: "geometry", onNotConverged: "hold" });
    expect(parseSweepFile({ kind: "geometry", variable: "t", values: ["1"], guards: { wallClockSeconds: 60 } }))
      .toMatchObject({ kind: "geometry", guards: { wallClockSeconds: 60 } });
    expect(parseSweepFile({ kind: "parameters", parameters: [{ path: "a", values: [1] }], onNotConverged: "continue" }))
      .toMatchObject({ kind: "parameters" });
    for (const bad of [{}, { kind: "nope" }, { kind: "parameters" }, { kind: "geometry", variables: [] },
      { kind: "parameters", parameters: [{ path: "9bad", values: [] }] },
      { kind: "parameters", onNotConverged: "sometimes", parameters: [{ path: "a", values: [1] }] },
      { kind: "parameters", guards: { wallClockSeconds: -1 }, parameters: [{ path: "a", values: [1] }] },
      { kind: "parameters", sampling: "sobol", count: 5, parameters: [{ path: "a", values: [1] }] }]) {
      expect(() => parseSweepFile(bad), JSON.stringify(bad)).toThrow();
    }
  });
});

describe("headless plan and enqueue through the real service", () => {
  const temp = () => fs.mkdtemp(path.join(os.tmpdir(), "kkss-plan-"));
  const serviceFor = (root: string) => new WorkflowService({ root: () => root, activeMesh: () => undefined,
    runtime: { discover: async () => ({ command: "uvx", args: [] }) }, environment: () => ({ python: "python", env: {} }),
    open: async () => undefined, changed: () => undefined });
  it("plans a fresh-mesh document and enqueues it verbatim", async () => {
    const root = await temp();
    try {
      const service = serviceFor(root);
      const invoke = async (name: string, args: Record<string, unknown>) => service.tools().find((t) => t.name === `app__${name}`)!.invoke(args);
      await fs.writeFile(path.join(root, "beam.step"), "geometry");
      const study = (await invoke("study_create", { name: "Beam", source: path.join(root, "beam.step") })) as { id: string };
      const doc = await service.headlessPlanDocument(study.id, { reuseMesh: false });
      expect(doc.tasks.length).toBe(3);
      expect(doc.tasks.map((t) => t.kind)).toEqual(["mesh", "generate", "solve"]);
      // The approval fingerprint covers the printed tasks: re-deriving it matches.
      expect(doc.planRevision).toBe(planDocumentFingerprint(doc.tasks, undefined, undefined));
      const enqueued = await service.headlessEnqueueDocument(JSON.parse(JSON.stringify(doc)), doc.planRevision);
      expect(enqueued.tasks.length).toBe(3);
      expect(enqueued.queuePlanRevision).toBe(planRevision((await service.snapshot() as { project: { queue: { tasks: unknown[] } } }).project.queue.tasks as never));
      // Drift between plan and enqueue is refused and persists nothing further.
      await service.store().update((p) => { p.studies.find((s) => s.id === study.id)!.meshing = { changed: true }; });
      const doc2 = await service.headlessPlanDocument(study.id, { reuseMesh: false });
      await service.store().update((p) => { p.studies.find((s) => s.id === study.id)!.meshing = { changed: true, again: 1 }; });
      await expect(service.headlessEnqueueDocument(doc2, doc2.planRevision)).rejects.toThrow(/changed after preview/);
      expect(((await service.snapshot()) as { project: { queue: { tasks: unknown[] } } }).project.queue.tasks).toHaveLength(3);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
  it("freezes the hold policy in a headless document", async () => {
    const root = await temp();
    try {
      const service = serviceFor(root);
      const invoke = async (name: string, args: Record<string, unknown>) => service.tools().find((t) => t.name === `app__${name}`)!.invoke(args);
      await fs.writeFile(path.join(root, "beam.step"), "geometry");
      const study = (await invoke("study_create", { name: "Beam", source: path.join(root, "beam.step") })) as { id: string };
      const doc = await service.headlessPlanDocument(study.id, { reuseMesh: false, onNotConverged: "hold" });
      expect(doc.tasks.find(t => t.kind === "solve")!.args.onNotConverged).toBe("hold");
      expect(doc.summary.join("\n")).toMatch(/hold dependents when not converged/);
      const enqueued = await service.headlessEnqueueDocument(JSON.parse(JSON.stringify(doc)), doc.planRevision);
      expect(enqueued.queuePlanRevision).toBe(planRevision((await service.snapshot() as { project: { queue: { tasks: unknown[] } } }).project.queue.tasks as never));
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
  it("expands a geometry sweep file without persisting it", async () => {
    const root = await temp();
    try {
      const service = serviceFor(root);
      const invoke = async (name: string, args: Record<string, unknown>) => service.tools().find((t) => t.name === `app__${name}`)!.invoke(args);
      await fs.writeFile(path.join(root, "beam.step"), "geometry");
      const study = (await invoke("study_create", { name: "Beam", source: path.join(root, "beam.step") })) as { id: string };
      const doc = await service.headlessPlanDocument(study.id, {
        sweep: { kind: "geometry", variables: [{ name: "t", values: ["1", "2"] }], mode: "paired" },
      });
      expect(doc.runCount).toBe(2);
      expect(doc.studies).toHaveLength(2);
      expect(((await service.snapshot()) as { project: { queue: { tasks: unknown[] } } }).project.queue.tasks).toHaveLength(0);
      expect(doc.planRevision).toBe(planDocumentFingerprint(doc.tasks, doc.studies, undefined));
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
});
