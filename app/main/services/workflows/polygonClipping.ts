import { createRequire } from "node:module";
import { join } from "node:path";

declare const __KKSS_BUNDLED__: boolean;
type Vec2 = [number, number];
const sub2 = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const cross2 = (a: Vec2, b: Vec2): number => a[0] * b[1] - a[1] * b[0];

export function polygonSignedArea2(polygon: Vec2[]): number {
  let area2 = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    area2 += a[0] * b[1] - a[1] * b[0];
  }
  return area2;
}
function clipPolygonEdge(polygon: Vec2[], a: Vec2, b: Vec2): Vec2[] {
  if (polygon.length === 0) return [];
  const output: Vec2[] = [];
  const eps = 1e-14;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length];
    const dp = cross2(sub2(b, a), sub2(p, a));
    const dq = cross2(sub2(b, a), sub2(q, a));
    const insideP = dp >= -eps, insideQ = dq >= -eps;
    if (insideP) output.push(p);
    if (insideP !== insideQ) {
      const denominator = dp - dq;
      if (Math.abs(denominator) > 1e-30) {
        const t = dp / denominator;
        output.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
  }
  return output;
}
/** Orient each target once, outside the pairwise clipping sweep. */
export function prepareClips(targets: Vec2[][]): Vec2[][] {
  const areas = targets.length >= 10000 ? commonAreas(targets) : undefined;
  return targets.map((ring, i) => (areas?.[i] ?? polygonSignedArea2(ring)) < 0 ? [...ring].reverse() : ring);
}

type Areas = typeof import("kkss-common/node").signedDoubleAreas;
let kernel: Areas | null | undefined;

// The primary kkss-core kernel already performs the entire sweep in Rust.
// Only pack large triangle batches on the fallback path.
function commonAreas(targets: Vec2[][]): Float64Array | undefined {
  if (kernel === null || targets.some(t => t.length !== 3)) return;
  try {
    if (!kernel) {
      const load = createRequire(join(__dirname, "polygonClipping.js"));
      const api: typeof import("kkss-common/node") = load(
        typeof __KKSS_BUNDLED__ === "undefined" ? "kkss-common/node" : "./kkss-common/node.js",
      );
      kernel = api.signedDoubleAreas;
    }
    const xy = new Float64Array(6 * targets.length);
    const offsets = new Uint32Array(targets.length + 1);
    let cursor = 0;
    for (let i = 0; i < targets.length; i++) {
      for (const p of targets[i]) {
        xy[cursor++] = p[0];
        xy[cursor++] = p[1];
      }
      offsets[i + 1] = cursor / 2;
    }
    return kernel(xy, offsets);
  } catch (error) {
    if (!(error instanceof RangeError)) kernel = null;
    return undefined;
  }
}

/** Clip must have been oriented by prepareClips. */
export function polygonIntersectionArea(subject: Vec2[], clip: Vec2[]): number {
  let output = subject;
  for (let i = 0; i < clip.length && output.length > 0; i++) {
    output = clipPolygonEdge(output, clip[i], clip[(i + 1) % clip.length]);
  }
  if (output.length < 3) return 0;
  return Math.abs(polygonSignedArea2(output)) / 2;
}
