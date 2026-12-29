import { describe, expect, it } from "vitest";
import { MODEL_FORM_CHOICES, modelFormChoices, valueAtPath } from "../app/main/services/workflows/modelForm";
import { BUILTIN_PROBLEMTYPES } from "../mesh-host/src/problemtype/builtins/index";
import { defaultCaseState } from "../mesh-host/src/problemtype/api";

describe("model-form choices", () => {
  it("declares only paths and values the shipped problemtypes actually have", () => {
    for (const [problemtypeId, choices] of Object.entries(MODEL_FORM_CHOICES)) {
      const runtime = BUILTIN_PROBLEMTYPES.find((p) => p.decl.id === problemtypeId);
      expect(runtime, problemtypeId).toBeDefined();
      const state = defaultCaseState(runtime!.decl) as never;
      for (const choice of choices) {
        const current = valueAtPath(state, choice.path);
        expect(current, `${problemtypeId} ${choice.path}`).not.toBeUndefined();
        expect(choice.options.map((o) => o.value)).toContain(current);
        expect(choice.options.map((o) => o.value).length).toBeGreaterThan(1);
      }
    }
  });

  it("returns an empty list for problemtypes without declared choices", () => {
    expect(modelFormChoices("structural").length).toBeGreaterThan(0);
    expect(modelFormChoices("dem")).toEqual([]);
    expect(modelFormChoices("nope")).toEqual([]);
  });

  it("reads dotted paths without inventing missing leaves", () => {
    const settings = { values: { problem: { strategy: "stokes" } } };
    expect(valueAtPath(settings, "values.problem.strategy")).toBe("stokes");
    expect(valueAtPath(settings, "values.problem.elementType")).toBeUndefined();
    expect(valueAtPath(null, "values.problem.strategy")).toBeUndefined();
    expect(valueAtPath({ values: [1, 2] }, "values.problem.strategy")).toBeUndefined();
  });
});
