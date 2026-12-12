/** Disk budget in the real plan preview: stated estimate, warning, refusal. */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { WorkflowService } from "../app/main/services/workflows/service";

const serviceFor = (root: string) => new WorkflowService({ root: () => root, activeMesh: () => undefined,
  runtime: { discover: async () => ({ command: "uvx", args: [] }) }, environment: () => ({ python: "python", env: {} }),
  open: async () => undefined, changed: () => undefined });
const invoke = (service: WorkflowService, name: string, args: Record<string, unknown>) =>
  service.tools().find((t) => t.name === `app__${name}`)!.invoke(args) as Promise<any>;

async function setup(free: number | undefined) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "kkss-budget-"));
  const service = serviceFor(root);
  (service as any).freeDisk = async () => free;
  await fs.writeFile(path.join(root, "beam.step"), "geometry");
  await fs.writeFile(path.join(root, "beam.mdpa"), "x".repeat(1000));
  const study = await invoke(service, "study_create", { name: "Beam", source: path.join(root, "beam.step") });
  await invoke(service, "study_attach_mesh", { studyId: study.id, meshPath: path.join(root, "beam.mdpa") });
  await invoke(service, "study_set_settings", { studyId: study.id, caseSettings: { problemtypeId: "structural",
    values: { problem: { solverType: "dynamic", startTime: 0, endTime: 1, timeStep: 0.1 } }, output: { controlType: "step", interval: 1 } } });
  return { root, service, studyId: study.id };
}

describe("plan preview disk budget", () => {
  it("states the estimate and refuses above nine tenths", async () => {
    const ok = await setup(1_000_000);
    try {
      const preview = await invoke(ok.service, "queue_plan_preview", { studyId: ok.studyId, reuseMesh: true });
      expect(preview.outputEstimate).toMatchObject({ available: true, frames: 10, totalBytes: 10_000 });
      expect(preview.summary.join("\n")).toMatch(/Output estimate/);
    } finally { await fs.rm(ok.root, { recursive: true, force: true }); }
    const tight = await setup(11_000);
    try {
      await expect(invoke(tight.service, "queue_plan_preview", { studyId: tight.studyId, reuseMesh: true })).rejects.toThrow(/nine tenths/);
    } finally { await fs.rm(tight.root, { recursive: true, force: true }); }
  });
  it("records unavailability instead of guessing", async () => {
    const s = await setup(undefined);
    try {
      const preview = await invoke(s.service, "queue_plan_preview", { studyId: s.studyId, reuseMesh: true });
      expect(preview.outputEstimate).toMatchObject({ available: false });
    } finally { await fs.rm(s.root, { recursive: true, force: true }); }
  });
});
