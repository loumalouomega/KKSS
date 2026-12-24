import { describe, expect, it } from "vitest";
import { RepeatGuard, TextLoopGuard, repeatMessage } from "../app/main/services/chat/repetition";

describe("repeated tool calls", () => {
  it("stops at the third identical call and result, ignoring argument order", () => {
    const guard = new RepeatGuard();
    expect(guard.record("mesh__mesh_info", '{"a":1,"b":2}', true, "x")).toBeNull();
    expect(guard.record("mesh__mesh_info", '{"b":2,"a":1}', true, "x")).toBeNull();
    expect(guard.record("mesh__mesh_info", '{"a":1,"b":2}', true, "x")).toEqual({ tool: "mesh__mesh_info", count: 3 });
    expect(repeatMessage({ tool: "mesh__mesh_info", count: 3 })).toContain("mesh__mesh_info");
  });
  it("lets the same tool read different files, or return new results", () => {
    const guard = new RepeatGuard();
    for (const file of ["a", "b", "c", "d"]) expect(guard.record("mesh__mesh_info", JSON.stringify({ file }), true, "x")).toBeNull();
    for (const result of ["1", "2", "3", "4"]) expect(guard.record("cad__inspect", "{}", true, result)).toBeNull();
  });
  it("never counts waiting on a job", () => {
    const guard = new RepeatGuard();
    for (let i = 0; i < 5; i++) {
      expect(guard.record("kratos__job_status", "{}", true, "running")).toBeNull();
      expect(guard.record("app__call_status", "{}", true, "running")).toBeNull();
    }
  });
});

describe("text loop guard", () => {
  const stream = (text: string) => { const guard = new TextLoopGuard(); return text.split(/(?<= )/).some(piece => guard.push(piece)); };
  it("stops a reply that says the same sentence over and over", () => {
    expect(stream("The mesh looks fine and I will now check the boundary conditions once more. ".repeat(80))).toBe(true);
  });
  it("lets a long table of different numbers and a long plain answer through", () => {
    expect(stream(Array.from({ length: 200 }, (_, i) => `| node ${i} | ${i * 3} | ${i * 7} |\n `).join(""))).toBe(false);
    expect(stream(Array.from({ length: 900 }, (_, i) => `word${i}`).join(" ") + " ")).toBe(false);
  });
});
