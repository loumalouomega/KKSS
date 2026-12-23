import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { tutorialProgress } from "../app/main/services/workflows/tutorialProgress";
import type { Study } from "../app/main/services/workflows/contracts";

const published = () => JSON.parse(fs.readFileSync(path.join(__dirname, "../doc/public/examples/tutorials/structural/mesh.kratoscase.json"), "utf8"));
const study = (caseSettings: unknown, extra: Partial<Study> = {}): Study => ({ id: "s", name: "S", source: { kind: "project", path: "a", revision: "r" }, meshing: {}, caseSettings: caseSettings as never, runs: [], ...extra });
const statuses = (s: Study, regions: string[] | undefined) => Object.fromEntries(tutorialProgress("structural", s, regions, true).map(x => [x.id, x.status]));

describe("tutorial progress", () => {
  it("ticks the published cantilever except the run and the check by eye", () => {
    expect(statuses(study(published()), ["Solid", "Support", "Load"])).toEqual({ geometry: "done", parts: "done", material: "done", displacement: "done", surfacePressure: "done", run: "todo", review: "check-yourself" });
  });
  it("names a load on the wrong face and a wrong value", () => {
    const moved = published(); moved.assignments[2].smpPath = "Support";
    expect(tutorialProgress("structural", study(moved), ["Solid"], true).find(s => s.id === "surfacePressure")).toMatchObject({ status: "wrong", detail: expect.stringContaining('"Support"') });
    const weak = published(); weak.assignments[2].values.value = 5;
    expect(statuses(study(weak), []).surfacePressure).toBe("wrong");
  });
  it("never ticks what it cannot read and refuses other tutorials", () => {
    expect(statuses(study({}, { mesh: { kind: "project", path: "m.med", revision: "r" } }), undefined).parts).toBe("check-yourself");
    expect(statuses(study(null), undefined).parts).toBe("todo");
    expect(() => tutorialProgress("fluid", study(null), [], true)).toThrow(/structural/);
  });
});
