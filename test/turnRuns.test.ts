import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { TurnHistory } from "../app/main/services/chat/turnHistory";
import { TurnUndo } from "../app/main/services/chat/turnUndo";
import { fileRevision, ProjectStore } from "../app/main/services/workflows/project";
import { turnRuns } from "../app/main/services/workflows/turnRuns";
import type { Project, Task } from "../app/main/services/workflows/contracts";

const exists = (file: string) => fs.access(file).then(() => true, () => false);

/** A project with one study; the "turn" queues and solves one run of it. */
async function turn(state: Task["state"] = "succeeded") {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "turnruns-"));
  const store = new ProjectStore(root);
  const project = { version: 1, id: "p", revision: 0, studies: [{ id: "s", name: "Beam", source: { kind: "project", path: "a.step", revision: "r" }, meshing: {}, caseSettings: null, runs: [] }], queue: { paused: true, tasks: [] } };
  await fs.mkdir(path.join(root, ".kkss"), { recursive: true });
  await fs.writeFile(path.join(root, ".kkss/project.json"), JSON.stringify(project));
  const trashed: string[] = [];
  const port = turnRuns(() => store, async dir => { trashed.push(dir); await fs.rm(dir, { recursive: true, force: true }); });
  const undo = new TurnUndo(port);
  await undo.before("app__queue_enqueue", "{}", root);
  await undo.before("app__queue_resume", "{}", root);
  const folder = path.join(root, ".kkss/runs/run-1"), result = path.join(folder, "out.vtk");
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(result, "result");
  const revision = await fileRevision(result);
  await store.update((p: Project) => {
    p.queue.tasks.push({ id: "t", studyId: "s", runId: "run-1", kind: "solve", dependencies: [], args: {}, inputRevision: "r", requiredArtifacts: [], state });
    p.studies[0]!.runs.push({ id: "run-1", studyId: "s", sourceRevision: "r", meshRevision: "m", settings: {}, directory: ".kkss/runs/run-1", state, artifacts: [{ role: "result", ownerId: "run-1", reference: { kind: "project", path: ".kkss/runs/run-1/out.vtk", revision } }] });
  });
  await undo.finish();
  return { root, store, undo, folder, result, trashed, port };
}

describe("undoing a turn that ran a solve", () => {
  it("removes the run it made and its files, once, with no redo", async () => {
    const { store, undo, folder, trashed } = await turn();
    expect(undo.changes()).toEqual({ state: "undo", files: [], notCovered: [], runs: 1 });
    const history = new TurnHistory();
    history.add(undo);
    await history.swap();
    const project = (await store.read())!;
    expect([project.queue.tasks, project.studies[0]!.runs, await exists(folder), trashed.length]).toEqual([[], [], false, 1]);
    expect(history.changes()).toBeNull();
  });

  it("is kept across a restart", async () => {
    const { undo, port, store } = await turn();
    const history = new TurnHistory();
    history.add(undo);
    const again = TurnHistory.parse(history.serialize(), port);
    expect(again.changes()).toMatchObject({ runs: 1 });
    await again.swap();
    expect((await store.read())!.queue.tasks).toEqual([]);
  });

  it("touches nothing when a result changed, or the run is still working", async () => {
    const changed = await turn();
    await fs.writeFile(changed.result, "edited");
    await expect(changed.undo.swap()).rejects.toThrow(/out\.vtk has changed/);
    expect((await changed.store.read())!.queue.tasks).toHaveLength(1);
    const busy = await turn("running");
    await expect(busy.undo.swap()).rejects.toThrow(/still working/);
    expect([await exists(busy.folder), busy.trashed]).toEqual([true, []]);
  });
});
