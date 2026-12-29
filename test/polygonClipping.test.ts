import { expect, test } from "vitest";
import { prepareClips, polygonIntersectionArea, polygonSignedArea2 } from "../app/main/services/workflows/polygonClipping";
import { signedDoubleAreas } from "kkss-common/node";

test("large target batches preserve inputs, winding and per-ring fallback", () => {
  const cw: [number, number][] = [[0,0],[0,2],[4,0]];
  const ccw = [...cw].reverse();
  const rings = Array.from({length: 10000}, (_,i) => i%2 ? cw : ccw);
  expect(signedDoubleAreas(new Float64Array(cw.flat()), new Uint32Array([0,3]))[0]).toBe(polygonSignedArea2(cw));
  const clips = prepareClips(rings);
  expect(clips.every(r => polygonSignedArea2(r) === 8)).toBe(true);
  expect(polygonIntersectionArea(cw, clips[1])).toBe(4);
  expect(polygonSignedArea2(cw)).toBe(-8);
  rings[0] = [[NaN,0],[0,0],[1,1]];
  expect(prepareClips(rings)[1]).toEqual(ccw);
  expect(prepareClips([[], cw])).toEqual([[], ccw]);
});
