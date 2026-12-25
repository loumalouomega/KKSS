import { describe, expect, it, vi } from "vitest";
import { cadFieldMessage, parseFieldRequest, viewFieldTool } from "../app/main/services/viewFieldTool";

describe("app__view_field", () => {
  it("passes a well-formed request on and returns the viewer's answer", async () => {
    const show = vi.fn(async () => ({ ok: true, field: "DISPLACEMENT" }));
    const answer = await viewFieldTool(show).invoke({ field: "DISPLACEMENT", component: "x", range: [0, 1] });
    expect(show).toHaveBeenCalledWith({ field: "DISPLACEMENT", component: "x", range: [0, 1] });
    expect(answer).toEqual({ ok: true, field: "DISPLACEMENT" });
  });
  it("keeps a null range, which means automatic", () => {
    expect(parseFieldRequest({ range: null })).toEqual({ range: null });
    expect(parseFieldRequest({})).toEqual({});
  });
  it("accepts a field as the viewer lists it", () => {
    expect(parseFieldRequest({ field: "DISPLACEMENT (Nodal, 3 components)" })).toEqual({ field: "Nodal:DISPLACEMENT" });
    expect(parseFieldRequest({ field: "PRESSURE (Nodal, scalar)" })).toEqual({ field: "Nodal:PRESSURE" });
  });
  it("refuses bad arguments instead of dropping them", () => {
    for (const bad of [{ field: "" }, { component: "w" }, { component: 0 }, { range: [1, 1] }, { range: [0] }, { range: [0, "1"] }]) {
      expect(() => parseFieldRequest(bad as Record<string, unknown>)).toThrow();
    }
  });
});

describe("cadFieldMessage", () => {
  it("names the field and its location as the CAD viewer takes them", () => {
    expect(cadFieldMessage(parseFieldRequest({ field: "T (Nodal, scalar)" }), "r")).toEqual({ type: "setColorField", requestId: "r", field: "T", kind: "point" });
    expect(cadFieldMessage({ field: "Elemental:q" }, "r")).toMatchObject({ field: "q", kind: "cell" });
    expect(cadFieldMessage({ field: "T" }, "r")).not.toHaveProperty("kind");
  });
  it("refuses what a CAD view cannot do", () => {
    expect(() => cadFieldMessage({ field: "T", range: [0, 1] }, "r")).toThrow(/scalar field only/);
    expect(() => cadFieldMessage({}, "r")).toThrow(/field is required/);
  });
});
