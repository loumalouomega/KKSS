/**
 * Study journals end to end: export, replay preview and headless replay
 * through the real `WorkflowService` over temporary projects.
 *
 * v1 scope: one study chain. Sweep rows and continued studies are recorded
 * with `replayable: false` and stop the preview at the plan step.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { WorkflowService } from "../app/main/services/workflows/service";
import { parseHeadlessCli } from "../app/main/headless/studyRunCore";
import { planRevision } from "../app/main/services/workflows/queue";
import type { StudyJournal } from "../app/main/services/workflows/studyJournal";

const serviceFor = (root: string) => new WorkflowService({ root: () => root, activeMesh: () => undefined,
  runtime: { discover: async () => ({ command: "uvx", args: [] }) }, environment: () => ({ python: "python", env: {} }),
  open: async () => undefined, changed: () => undefined });
const invoke = (service: WorkflowService, name: string, args: Record<string, unknown>) =>
  service.tools().find((t) => t.name === `app__${name}`)!.invoke(args) as Promise<any>;

const temp = () => fs.mkdtemp(path.join(os.tmpdir(), "kkss-journal-"));
const ok = (argv: string[]) => {
  const r = parseHeadlessCli(argv);
  if (!r || !r.ok) throw new Error(JSON.stringify(r));
  return r.options;
};

/** A study with geometry, an edits sidecar and a structural case, ready to export. */
async function makeExportable(root: string, geometry = "geometry-bytes"): Promise<{ service: WorkflowService; studyId: string }> {
  const service = serviceFor(root);
  await fs.writeFile(path.join(root, "beam.step"), geometry);
  await fs.writeFile(path.join(root, "beam.step.edits.json"), JSON.stringify({ version: 1, source: "beam.step", ops: [] }));
  const study = (await invoke(service, "study_create", { name: "Beam", source: path.join(root, "beam.step") })) as { id: string };
  await invoke(service, "study_set_settings", { studyId: study.id, caseSettings: { problemtypeId: "structural" } });
  return { service, studyId: study.id };
}

describe("study journal export", () => {
  it("records the chain with the baked sidecars and a regenerating plan shape", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeExportable(root);
      const journal = (await invoke(service, "study_journal_export", { studyId })) as StudyJournal;
      expect(journal.version).toBe(1);
      expect(journal.kind).toBe("study-journal");
      expect(journal.study.name).toBe("Beam");
      expect(journal.study.mesh).toBeNull();
      expect(journal.study.problemtypeId).toBe("structural");
      expect(journal.sidecars[".edits.json"]).toContain('"ops"');
      expect(journal.plan).toMatchObject({ kinds: ["mesh", "generate", "solve"], runCount: 1, reuseMesh: false, replayable: true });
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it("refuses a study with no case settings", async () => {
    const root = await temp();
    try {
      const service = serviceFor(root);
      await fs.writeFile(path.join(root, "beam.step"), "geometry");
      const study = (await invoke(service, "study_create", { name: "Beam", source: path.join(root, "beam.step") })) as { id: string };
      await expect(invoke(service, "study_journal_export", { studyId: study.id })).rejects.toThrow(/no case settings/);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it("records a sweep row and a continued study as not replayable", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeExportable(root);
      await service.store().update((p) => {
        p.studies.find((s) => s.id === studyId)!.geometry = {
          baseSource: { kind: "project", path: "base.step", revision: "a".repeat(64) }, variables: { L: "10" },
        };
      });
      const sweep = (await invoke(service, "study_journal_export", { studyId })) as StudyJournal;
      expect(sweep.plan.replayable).toBe(false);
      expect(sweep.plan.reason).toMatch(/sweep/);
      await service.store().update((p) => {
        const study = p.studies.find((s) => s.id === studyId)!;
        delete (study as { geometry?: unknown }).geometry;
        study.caseSettings = { problemtypeId: "structural", restart: { from: { runDirectory: "../../run-1/solve", label: 3 } } };
      });
      const continued = (await invoke(service, "study_journal_export", { studyId })) as StudyJournal;
      expect(continued.plan.replayable).toBe(false);
      expect(continued.plan.reason).toMatch(/restart/);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
});

describe("study replay preview", () => {
  it("walks every step and reports ready when the target holds the recorded files", async () => {
    const root = await temp(), target = await temp();
    try {
      const { service, studyId } = await makeExportable(root);
      const journal = (await invoke(service, "study_journal_export", { studyId })) as StudyJournal;
      await fs.writeFile(path.join(target, "beam.step"), "geometry-bytes");
      const preview = (await invoke(serviceFor(target), "study_replay_preview", { journal })) as {
        ready?: boolean; firstMismatch?: unknown; studyName: string; steps: { step: string; ok: boolean }[];
      };
      expect(preview.ready).toBe(true);
      expect(preview.firstMismatch).toBeUndefined();
      expect(preview.studyName).toBe("Beam");
      expect(preview.steps.map((s) => [s.step, s.ok])).toEqual([
        ["journal", true], ["project", true], ["study", true], ["source", true],
        ["mesh", true], ["meshing", true], ["case", true], ["plan", true],
      ]);
    } finally { await fs.rm(root, { recursive: true, force: true }); await fs.rm(target, { recursive: true, force: true }); }
  });

  it("refuses replay into the source project", async () => {
    const root = await temp();
    try {
      const { service, studyId } = await makeExportable(root);
      const journal = (await invoke(service, "study_journal_export", { studyId })) as StudyJournal;
      const preview = (await invoke(service, "study_replay_preview", { journal })) as {
        firstMismatch?: { step: string; finding: string };
      };
      expect(preview.firstMismatch?.step).toBe("project");
      expect(preview.firstMismatch?.finding).toMatch(/source project/);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it("names the missing geometry and an existing study name", async () => {
    const root = await temp(), target = await temp();
    try {
      const { service, studyId } = await makeExportable(root);
      const journal = (await invoke(service, "study_journal_export", { studyId })) as StudyJournal;
      const missing = (await invoke(serviceFor(target), "study_replay_preview", { journal })) as {
        firstMismatch?: { step: string; finding: string };
      };
      expect(missing.firstMismatch?.step).toBe("source");
      // A changed file is a different finding from a missing one.
      await fs.writeFile(path.join(target, "beam.step"), "other-bytes");
      const changed = (await invoke(serviceFor(target), "study_replay_preview", { journal })) as {
        firstMismatch?: { step: string; finding: string };
      };
      expect(changed.firstMismatch?.step).toBe("source");
      expect(changed.firstMismatch?.finding).toMatch(/differs from the recorded revision/);
      // The right bytes but an existing name stops at the study step.
      await fs.writeFile(path.join(target, "beam.step"), "geometry-bytes");
      const other = serviceFor(target);
      await fs.writeFile(path.join(target, "other.step"), "geometry-bytes");
      await invoke(other, "study_create", { name: "Beam", source: path.join(target, "other.step") });
      const named = (await invoke(other, "study_replay_preview", { journal })) as {
        firstMismatch?: { step: string; finding: string };
      };
      expect(named.firstMismatch?.step).toBe("study");
    } finally { await fs.rm(root, { recursive: true, force: true }); await fs.rm(target, { recursive: true, force: true }); }
  });

  it("stops a sweep journal at the plan step", async () => {
    const root = await temp(), target = await temp();
    try {
      const { service, studyId } = await makeExportable(root);
      await service.store().update((p) => {
        p.studies.find((s) => s.id === studyId)!.geometry = {
          baseSource: { kind: "project", path: "base.step", revision: "a".repeat(64) }, variables: { L: "10" },
        };
      });
      const journal = (await invoke(service, "study_journal_export", { studyId })) as StudyJournal;
      await fs.writeFile(path.join(target, "beam.step"), "geometry-bytes");
      const preview = (await invoke(serviceFor(target), "study_replay_preview", { journal })) as {
        firstMismatch?: { step: string; finding: string };
      };
      expect(preview.firstMismatch?.step).toBe("plan");
    } finally { await fs.rm(root, { recursive: true, force: true }); await fs.rm(target, { recursive: true, force: true }); }
  });
});

describe("headless replay", () => {
  it("copies the source beside the new study and enqueues the rebuilt plan paused", async () => {
    const root = await temp(), target = await temp();
    try {
      const { service, studyId } = await makeExportable(root);
      const journal = (await invoke(service, "study_journal_export", { studyId })) as StudyJournal;
      await fs.writeFile(path.join(target, "beam.step"), "geometry-bytes");
      const replay = serviceFor(target);
      const result = await replay.headlessReplayDocument(JSON.parse(JSON.stringify(journal)), "Beam replay");
      expect(result.studyName).toBe("Beam replay");
      expect(result.tasks.map((t) => t.kind)).toEqual(["mesh", "generate", "solve"]);
      const snapshot = (await replay.snapshot()) as { project: { studies: { id: string; name: string; source: { kind: string; path: string } }[]; queue: { paused: boolean; tasks: unknown[] } } };
      expect(snapshot.project.queue.paused).toBe(true);
      expect(snapshot.project.queue.tasks).toHaveLength(3);
      expect(result.queuePlanRevision).toBe(planRevision(snapshot.project.queue.tasks as never));
      const study = snapshot.project.studies.find((s) => s.id === result.studyId)!;
      expect(study.name).toBe("Beam replay");
      expect(study.source.kind).toBe("project");
      expect(study.source.path.startsWith(".kkss/sources/")).toBe(true);
      // The copy carries the recorded revision and the recorded sidecars.
      const copied = path.join(target, study.source.path);
      expect((await fs.readFile(copied, "utf8"))).toBe("geometry-bytes");
      expect(JSON.parse(await fs.readFile(`${copied}.edits.json`, "utf8")).ops).toEqual([]);
      // Nothing runs until study run resumes the persisted revision.
      expect(snapshot.project.queue.tasks.every((t) => (t as { state: string }).state === "waiting")).toBe(true);
      // The same name again is refused and persists nothing further.
      await expect(replay.headlessReplayDocument(journal, "Beam replay")).rejects.toThrow(/already exists/);
      expect(((await replay.snapshot()) as { project: { queue: { tasks: unknown[] } } }).project.queue.tasks).toHaveLength(3);
    } finally { await fs.rm(root, { recursive: true, force: true }); await fs.rm(target, { recursive: true, force: true }); }
  });

  it("replays an attached-mesh study by reusing the mesh", async () => {
    const root = await temp(), target = await temp();
    try {
      const service = serviceFor(root);
      await fs.writeFile(path.join(root, "beam.step"), "geometry-bytes");
      const study = (await invoke(service, "study_create", { name: "Beam", source: path.join(root, "beam.step") })) as { id: string };
      await fs.writeFile(path.join(root, "beam.mdpa"), "Begin ModelPart\nBegin SubModelPart Inlet\nEnd SubModelPart\n");
      await invoke(service, "study_attach_mesh", { studyId: study.id, meshPath: path.join(root, "beam.mdpa") });
      await invoke(service, "study_set_settings", { studyId: study.id, caseSettings: { problemtypeId: "structural" } });
      const journal = (await invoke(service, "study_journal_export", { studyId: study.id })) as StudyJournal;
      expect(journal.plan).toMatchObject({ kinds: ["generate", "solve"], reuseMesh: true });
      await fs.writeFile(path.join(target, "beam.step"), "geometry-bytes");
      await fs.writeFile(path.join(target, "beam.mdpa"), "Begin ModelPart\nBegin SubModelPart Inlet\nEnd SubModelPart\n");
      const result = await serviceFor(target).headlessReplayDocument(JSON.parse(JSON.stringify(journal)));
      expect(result.tasks.map((t) => t.kind)).toEqual(["generate", "solve"]);
    } finally { await fs.rm(root, { recursive: true, force: true }); await fs.rm(target, { recursive: true, force: true }); }
  });

  it("parses the replay command and rejects other commands' options", () => {
    expect(ok(["kkss", "--headless", "study", "replay", "/p", "journal.json"]))
      .toMatchObject({ command: "replay", project: "/p", journalFile: "journal.json" });
    expect(ok(["kkss", "--headless", "study", "replay", "/p", "journal.json", "--name", "Beam 2", "--output", "o.json"]))
      .toMatchObject({ command: "replay", name: "Beam 2", output: "o.json" });
    for (const argv of [
      ["--headless", "study", "replay", "/p"],
      ["--headless", "study", "replay", "/p", "journal.json", "--study", "s1"],
      ["--headless", "study", "replay", "/p", "journal.json", "--plan", "x"],
      ["--headless", "study", "replay", "/p", "journal.json", "--sweep", "s.json"],
      ["--headless", "study", "replay", "/p", "journal.json", "--on-not-converged", "hold"],
      ["--headless", "study", "replay", "/p", "journal.json", "--guards", '{"wallClockSeconds":60}'],
      ["--headless", "study", "replay", "/p", "journal.json", "--timeout", "5"],
      ["--headless", "study", "replay", "/p", "journal.json", "--python", "py"],
      ["--headless", "study", "plan", "/p", "--study", "s1", "--name", "x"],
      ["--headless", "study", "run", "/p", "--name", "x"],
      ["--headless", "study", "enqueue", "/p", "plan.json", "--plan", "x", "--name", "y"],
    ]) {
      const r = parseHeadlessCli(argv);
      expect(r && !r.ok, JSON.stringify(argv)).toBe(true);
    }
  });
});
