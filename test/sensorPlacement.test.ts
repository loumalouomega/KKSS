import { describe, expect, it } from "vitest";
import { placeSensors } from "../app/main/services/workflows/sensorPlacement";

const xs = Array.from({ length: 21 }, (_, i) => i / 20);
const shapes = (a: number, b: number) => xs.map(x => a * Math.sin(Math.PI * x) + b * x * x);
const runs = [shapes(1, 0), shapes(0, 1), shapes(2, -1), shapes(0.5, 3)];

describe("sensor placement", () => {
  it("needs two sensors for runs that combine two shapes, with nothing left over", () => {
    const sensors = placeSensors(runs, 2);
    expect(sensors).toHaveLength(2);
    expect(sensors[0]!.remaining).toBeGreaterThan(0.01);
    expect(sensors[1]!.remaining).toBeLessThan(1e-9);
    expect(placeSensors(runs, 3)).toHaveLength(2);
  });
  it("keeps out of excluded places", () => {
    const sensors = placeSensors(runs, 2, n => n < 10);
    expect(sensors.every(s => s.index < 10)).toBe(true);
  });
  it("refuses too few runs, different meshes and more sensors than runs", () => {
    expect(() => placeSensors([runs[0]!], 1)).toThrow(/two runs/);
    expect(() => placeSensors([runs[0]!, [1, 2]], 1)).toThrow(/same nodes/);
    expect(() => placeSensors(runs, 5)).toThrow(/1 to 4/);
  });
});
