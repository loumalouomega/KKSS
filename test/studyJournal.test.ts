/**
 * services/workflows/studyJournal.ts — versioned study journals.
 *
 * Pure: build/parse round-trips and every refusal, without a project.
 */
import { describe, expect, it } from "vitest";
import {
  buildStudyJournal,
  expectedPlanKinds,
  JOURNAL_STEPS,
  parseStudyJournal,
  type StudyJournal,
} from "../app/main/services/workflows/studyJournal";

const REV = "a".repeat(64);
const REV2 = "b".repeat(64);

const study = () => ({
  name: "Beam",
  source: { kind: "project" as const, path: "beam.step", revision: REV },
  meshing: { sizeMax: 2 },
  mesh: null,
  caseSettings: { problemtypeId: "structural" },
  problemtypeId: "structural",
});
const plan = () => ({ kinds: ["mesh", "generate", "solve"], runCount: 1 as const, reuseMesh: false, replayable: true });

const journal = (overrides: Partial<StudyJournal> = {}): StudyJournal =>
  buildStudyJournal({
    sourceProjectId: "project-1",
    study: study(),
    sidecars: { ".edits.json": JSON.stringify({ version: 1, source: "beam.step", ops: [] }) },
    plan: plan(),
    ...overrides,
  });

describe("study journals", () => {
  it("round-trips through parse", () => {
    const doc = journal();
    expect(parseStudyJournal(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
    expect(doc.kind).toBe("study-journal");
  });

  it("names the replay steps in validation order", () => {
    expect([...JOURNAL_STEPS]).toEqual(["journal", "project", "study", "source", "mesh", "meshing", "case", "plan"]);
  });

  it("derives the single-study plan kinds from mesh reuse", () => {
    expect(expectedPlanKinds(false)).toEqual(["mesh", "generate", "solve"]);
    expect(expectedPlanKinds(true)).toEqual(["generate", "solve"]);
  });

  it("refuses a journal that is not a version-1 study journal", () => {
    for (const bad of [{}, { version: 2, kind: "study-journal" }, { version: 1, kind: "queue-plan" }, "nope", []]) {
      expect(() => parseStudyJournal(bad), JSON.stringify(bad)).toThrow();
    }
  });

  it("refuses a journal with no study, sidecars or plan shape", () => {
    const base = journal();
    expect(() => parseStudyJournal({ ...base, study: undefined })).toThrow(/no study/);
    expect(() => parseStudyJournal({ ...base, study: { ...study(), name: "" } })).toThrow(/no name/);
    expect(() => parseStudyJournal({ ...base, study: { ...study(), problemtypeId: "" } })).toThrow(/problemtype/);
    expect(() => parseStudyJournal({ ...base, plan: undefined })).toThrow(/no plan shape/);
    expect(() => parseStudyJournal({ ...base, sidecars: { ".edits.json": 3 } })).toThrow(/suffix/);
  });

  it("refuses references without a path and a content revision", () => {
    const base = journal();
    for (const source of [
      { kind: "project", path: "beam.step", revision: "short" },
      { kind: "project", path: "", revision: REV },
      { kind: "external", path: "relative/path.step", revision: REV },
      { kind: "other", path: "beam.step", revision: REV },
    ]) {
      expect(() => parseStudyJournal({ ...base, study: { ...study(), source } }), JSON.stringify(source)).toThrow(/reference/);
    }
    expect(() => parseStudyJournal({ ...base, study: { ...study(), mesh: { kind: "project", path: "b.mdpa", revision: "x" } } })).toThrow(/reference/);
  });

  it("refuses a plan shape that does not end in generation and a solve", () => {
    const base = journal();
    for (const kinds of [[], ["solve"], ["mesh", "generate"], ["mesh", "generate", "solve", "fly"]]) {
      expect(() => parseStudyJournal({ ...base, plan: { ...plan(), kinds } }), JSON.stringify(kinds)).toThrow(/kinds|shape/);
    }
    expect(() => parseStudyJournal({ ...base, plan: { ...plan(), runCount: 2 } })).toThrow(/one study/);
    expect(() => parseStudyJournal({ ...base, plan: { kinds: ["generate", "solve"], runCount: 1, reuseMesh: true, replayable: false } })).toThrow(/names the step/);
  });

  it("records sweep and restart plans with the step replay stops at", () => {
    const doc = journal({
      plan: { kinds: ["mesh", "generate", "solve"], runCount: 1, reuseMesh: false, replayable: false, reason: "A geometry-sweep row replays its swept variables." },
    });
    expect(parseStudyJournal(JSON.parse(JSON.stringify(doc))).plan.replayable).toBe(false);
  });

  it("refuses an oversized sidecar", () => {
    expect(() => journal({ sidecars: { ".edits.json": "x".repeat(1_000_001) } })).toThrow(/1 MB/);
  });

  it("keeps the mesh revision beside an attached mesh", () => {
    const doc = journal({
      study: { ...study(), mesh: { kind: "project", path: "beam.mdpa", revision: REV2 } },
      plan: { kinds: ["generate", "solve"], runCount: 1, reuseMesh: true, replayable: true },
    });
    expect(parseStudyJournal(JSON.parse(JSON.stringify(doc))).study.mesh).toEqual({ kind: "project", path: "beam.mdpa", revision: REV2 });
  });
});
