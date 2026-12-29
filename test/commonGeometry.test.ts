import { expect, test } from "vitest";
import { hypot3, max, min, round, signedDoubleAreas } from "kkss-common/node";
import { pointInPolygon, signedArea2d } from "../cad/src/loopNesting";
import { signed, type Point } from "../mesh-host/src/sections/profile";

test("Common preserves JavaScript signed zeros and non-finite arithmetic", () => {
  const values = [-Infinity, -1.5, -0.5, -Number.MIN_VALUE, -0, 0, 0.5, Infinity, NaN];
  for (const x of values) {
    expect(round(x)).toBe(Math.round(x));
    for (const y of values) {
      expect(min(x, y)).toBe(Math.min(x, y));
      expect(max(x, y)).toBe(Math.max(x, y));
      expect(hypot3(x, y, 0)).toBe(Math.hypot(x, y, 0));
    }
  }
  expect(hypot3(3e200, 4e200, 0)).toBe(Math.hypot(3e200, 4e200));
});

const square: Point[] = [[-0, 0], [2, 0], [2, 2], [0, 2]];

test("Common, CAD and Mesh agree on winding for valid loops", () => {
  const rings = [square, [...square].reverse()];
  const areas = signedDoubleAreas(Float64Array.from(rings.flat(2)), Uint32Array.of(0, 4, 8));
  for (const [i, ring] of rings.entries()) {
    expect(areas[i] / 2).toBe(signedArea2d(ring));
    expect(areas[i] / 2).toBe(signed(ring));
  }
});

test("Common rejects malformed rings before computing a batch", () => {
  const area = (xy: number[]) => signedDoubleAreas(Float64Array.from(xy), Uint32Array.of(0, xy.length / 2));
  expect(() => area([0, 0, 1, 1])).toThrow(/SHORT_RING/);
  for (const x of [NaN, Infinity, -Infinity]) {
    expect(() => area([0, 0, x, 1, 1, 0])).toThrow(/COORDINATES/);
  }
});

test("record current CAD half-open edge behavior before sharing containment", () => {
  for (const loop of [square, [...square].reverse()]) {
    expect(pointInPolygon([1, 1], loop)).toBe(true);
    expect(pointInPolygon([-Number.EPSILON, 1], loop)).toBe(false);
    expect(pointInPolygon([-0, 1], loop)).toBe(true);
    expect(pointInPolygon([1, 0], loop)).toBe(true);
    expect(pointInPolygon([2, 1], loop)).toBe(false);
    expect(pointInPolygon([1, 2], loop)).toBe(false);
  }
});
