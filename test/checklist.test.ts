import { describe, expect, it } from "vitest";
import { buildChecklist, nextStepContext, parseFixTarget } from "../app/main/services/workflows/checklist";

const r = (o: Record<string, string>) => ({ geometry: "ready", mesh: "ready", case: "ready", run: "missing", results: "missing", ...o });

describe("study checklist", () => {
  it("starts at the first missing stage and blocks the rest", () => {
    const c = buildChecklist(r({ geometry: "missing", mesh: "missing", case: "missing" }));
    expect(c.next?.id).toBe("geometry");
    expect(c.next?.fix).toEqual({ kind: "homeForm", form: "createStudy" });
    expect(c.steps.map((s) => s.state)).toEqual(["todo", "blocked", "blocked", "blocked", "blocked"]);
  });
  it("marks a stale mesh as redo and the case after it blocked", () => {
    const c = buildChecklist(r({ mesh: "stale", case: "stale" }));
    expect(c.next).toMatchObject({ id: "mesh", state: "redo", tool: "app__study_attach_mesh", fix: { kind: "homeForm", form: "attachMesh" } });
    expect(c.steps[2].state).toBe("blocked");
  });
  it("points at the run when setup is ready, and an uncertain run is redo with an inspect hint", () => {
    expect(buildChecklist(r({})).next?.id).toBe("run");
    const u = buildChecklist(r({ run: "uncertain" }));
    expect(u.next).toMatchObject({ id: "run", state: "redo" });
    expect(u.next?.action).toMatch(/uncertain/);
  });
  it("ends at review once a run succeeded with results and includes fix in nextStepContext", () => {
    const c = buildChecklist(r({ run: "succeeded", results: "ready" }));
    expect(c.next?.id).toBe("review");
    expect(nextStepContext({ studyId: "s1", name: "Bracket", next: c.next })?.fix).toEqual({ kind: "homeForm", form: "runReview" });
  });
  it("inserts the intent step between mesh and case only when intent is present, without gating the case", () => {
    const pending = buildChecklist(r({}), { present: true, pending: 2 });
    expect(pending.steps.map(s => s.id)).toEqual(["geometry", "mesh", "intent", "case", "run", "review"]);
    expect(pending.steps[2]).toMatchObject({ state: "todo", fix: { kind: "studyStage", stage: "case" } });
    expect(pending.steps[2].action).toContain("2 Parts");
    expect(pending.next?.id).toBe("intent");
    expect(pending.steps[3].state).toBe("done"); // case is sequenced after intent (it is the earlier todo), not blocked by it
    const applied = buildChecklist(r({}), { present: true, pending: 0 });
    expect(applied.steps[2].state).toBe("done");
    expect(applied.next?.id).toBe("run");
  });
  it("names conditions of the CAD file the case lacks, and lets a finished run reach its review", () => {
    const intent = { present: true, pending: 1, conditions: ["Pin (contact)"] };
    const before = buildChecklist(r({}), intent);
    expect(before.next).toMatchObject({ id: "intent", why: expect.stringContaining("Pin (contact)") });
    const after = buildChecklist(r({ run: "succeeded", results: "ready" }), intent);
    expect(after.steps[2].state).toBe("todo");
    expect(after.next?.id).toBe("review");
  });
  it("names drifted Parts on the intent and case steps", () => {
    const c = buildChecklist(r({ case: "stale", run: "succeeded", results: "ready" }),
      { present: true, pending: 1, driftReasons: ["Part Inlet: role changed (inlet → outlet)"] });
    const intent = c.steps.find(s => s.id === "intent")!;
    expect(intent.state).toBe("redo");
    expect(intent.why).toContain("Part Inlet");
    const caseStep = c.steps.find(s => s.id === "case")!;
    expect(caseStep.why).toContain("Part Inlet");
    expect(caseStep.action).toContain("stale");
  });
  it("validates untrusted fix targets", () => {
    expect(parseFixTarget({ kind: "studyStage", stage: "case" })).toEqual({ kind: "studyStage", stage: "case" });
    expect(parseFixTarget({ kind: "homeForm", form: "bogus" })).toBeUndefined();
    expect(parseFixTarget({ kind: "settings", category: "" })).toBeUndefined();
  });
});
