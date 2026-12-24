import { describe, expect, it } from "vitest";
import { compareRecords } from "../tools/tutorials/reverify.mjs";

const published = { checks: { error: { measured: 0.01, maximum: 0.05 }, moved: { measured: 2, minimum: 1 }, note: 3 } };

describe("re-verification against the published records", () => {
  it("accepts new values inside the same limits", () => {
    expect(compareRecords("case", published, { checks: { error: { measured: 0.02, maximum: 0.05 }, moved: { measured: 1.5, minimum: 1 }, note: 4 } })).toEqual([]);
  });
  it("names the case and check for every way a record can get worse", () => {
    expect(compareRecords("case", published, undefined)).toEqual(["case: missing verification.json"]);
    expect(compareRecords("case", published, { checks: { error: { measured: 0.07, maximum: 0.05 }, note: 3 } }))
      .toEqual(["case: error measured 0.07, outside its limit", "case: moved is no longer checked"]);
    expect(compareRecords("case", published, { checks: { error: { measured: 0.07, maximum: 0.1 }, moved: { measured: 0.5, minimum: 1 }, note: 3 } }))
      .toEqual(["case: error limit loosened from maximum 0.05 to 0.1", "case: moved measured 0.5, outside its limit"]);
  });
});
