import { describe, expect, it } from "vitest";
import { biasNote, mean, normals, parseReadings, spreadOf, startingMembers, update, windows } from "../app/main/services/workflows/assimilate";

describe("correction with measurements", () => {
  it("pulls the members towards the readings, also where there is no sensor", () => {
    const random = normals(1);
    // Nodes along a bar; the truth is 340 everywhere, the guess 300.
    const coords = Array.from({ length: 11 }, (_, i) => [i / 10, 0, 0]).flat();
    const members = startingMembers(coords, 40, 300, 30, random);
    const out = update(members, members.map(m => [m[2]!, m[8]!]), [340, 340], 0.5, random);
    const error = (e: number[][]) => Math.max(...mean(e).map(v => Math.abs(v - 340)));
    expect(error(out)).toBeLessThan(0.3 * error(members));
    expect(spreadOf(out)[5]!).toBeLessThan(spreadOf(members)[5]!);
  });

  it("is repeatable and groups readings by time", () => {
    expect(normals(7)()).toBe(normals(7)());
    const readings = parseReadings("20,0,0,0,1\n10,0,0,0,2\n20,1,0,0,3");
    expect(windows(readings, 0).map(w => [w.time, w.readings.length])).toEqual([[10, 1], [20, 2]]);
    expect(() => windows(readings, 10)).toThrow("later than the start");
    expect(() => parseReadings("1,2")).toThrow("time,x,y,z,value");
  });

  it("says the model is biased only when every later push goes the same way", () => {
    expect(biasNote([-9, 3, 4, 5], 0.5)).toContain("biased");
    expect(biasNote([-9, 3, -4, 5], 0.5)).toBe("");
    expect(biasNote([-9, 0.2, 0.3, 0.4], 0.5)).toBe("");
  });
});
