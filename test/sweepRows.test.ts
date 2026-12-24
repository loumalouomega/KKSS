import { describe, expect, it } from "vitest";
import { withoutRows } from "../app/main/services/workflows/sweepRows";
import type { Study, Task } from "../app/main/services/workflows/contracts";

const study = (id: string) => ({ id, name: `row ${id}` }) as unknown as Study;
const task = (id: string, studyId: string, dependencies: string[] = []) => ({ id, studyId, dependencies }) as unknown as Task;
const studies = ["a", "b", "c"].map(study);

describe("leaving sweep rows out", () => {
  it("drops the row's study and tasks only", () => {
    const out = withoutRows([task("1", "a"), task("2", "b"), task("3", "c")], studies, ["b"]);
    expect(out.tasks.map(t => t.id)).toEqual(["1", "3"]);
    expect(out.studies.map(s => s.id)).toEqual(["a", "c"]);
    expect(out.skipped).toEqual(["row b"]);
  });
  it("refuses a broken chain, an unknown row and an empty sweep", () => {
    expect(() => withoutRows([task("1", "a"), task("2", "b", ["1"])], studies, ["a"])).toThrow(/warm start/);
    expect(() => withoutRows([task("1", "a")], studies, ["z"])).toThrow(/not part/);
    expect(() => withoutRows([task("1", "a")], studies, ["a"])).toThrow(/nothing to queue/);
  });
});

describe("rows left out", () => {
  it("are named in the comparison", async () => {
    const { noteLeftOut } = await import("../app/main/services/workflows/sweepRows");
    const comparison = { findings: [] as string[] } as never as Parameters<typeof noteLeftOut>[0];
    noteLeftOut(comparison, { leftOutRows: ["row b"] } as unknown as Study);
    expect(comparison.leftOutByUser).toEqual(["row b"]);
    expect(comparison.findings[0]).toContain("row b");
  });
});
