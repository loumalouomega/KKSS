import { describe, expect, it } from "vitest";
import { cadToMesh, meshToCad, parseLink, relayCameras, type Viewer } from "../app/main/services/linkedViews";

const manifest = JSON.stringify({ source: { path: "beam.stp", sha256: "ab" }, unit: { unit: "m", scaleFactor: 0.001 } });

function viewer() {
  const listeners = new Set<(e: unknown, m: unknown) => void>();
  const sent: Array<{ type: string; camera: { position: number[] } }> = [];
  const v: Viewer = {
    ipc: { on: (_c, l) => listeners.add(l), removeListener: (_c, l) => listeners.delete(l) },
    send: (_c, m) => sent.push(m as never),
  };
  return { v, sent, say: (message: unknown) => listeners.forEach((l) => l(undefined, message)) };
}

describe("CAD beside its mesh", () => {
  it("reads the source and scale from the export manifest, beside the mesh", () => {
    expect(parseLink(manifest, "/w/mesh.mdpa")).toEqual({ source: "/w/beam.stp", sha256: "ab", scale: 0.001 });
    expect(parseLink("{}", "/w/mesh.mdpa")).toBeUndefined();
    expect(parseLink("not json", "/w/mesh.mdpa")).toBeUndefined();
  });

  it("maps a millimetre camera to the metre mesh and back", () => {
    const cad = { position: [0, 0, 1000] as [number, number, number], target: [10, 0, 0] as [number, number, number], up: [0, 1, 0] as [number, number, number], orthographic: false };
    const mesh = cadToMesh(cad, 0.001);
    expect(mesh.focalPoint).toEqual([0.01, 0, 0]);
    // Same height of model in view through the narrower lens.
    const distance = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    expect(distance(mesh.position, mesh.focalPoint) * Math.tan(Math.PI / 12)).toBeCloseTo(distance(cad.position, cad.target) * 0.001 * Math.tan(Math.PI / 8), 12);
    const back = meshToCad(mesh, 0.001, false);
    back.position.forEach((v, i) => expect(v).toBeCloseTo(cad.position[i], 9));
  });

  it("relays a move once, ignores the echo, and stops when unlinked", () => {
    const cad = viewer(), mesh = viewer();
    const stop = relayCameras(cad.v, mesh.v, 0.5);
    cad.say({ type: "cameraChanged", camera: { position: [0, 0, 8], target: [0, 0, 0], up: [0, 1, 0], orthographic: false } });
    expect(mesh.sent[0].camera.position[2]).toBeCloseTo(4 * (Math.tan(Math.PI / 8) / Math.tan(Math.PI / 12)), 3);
    mesh.say({ type: "cameraChanged", camera: mesh.sent[0].camera });
    expect(cad.sent).toEqual([]);
    mesh.say({ type: "cameraChanged", camera: { ...mesh.sent[0].camera, viewUp: [1, 0, 0] } });
    expect(cad.sent.pop()).toMatchObject({ camera: { up: [1, 0, 0] } });
    mesh.say({ type: "cameraChanged", camera: { position: [2, 0, 0], focalPoint: [0, 0, 0], viewUp: [0, 1, 0], parallelScale: 1 } });
    expect(cad.sent[0].camera.position[0]).toBeCloseTo(4 / (Math.tan(Math.PI / 8) / Math.tan(Math.PI / 12)), 3);
    stop();
    cad.say({ type: "cameraChanged", camera: { position: [9, 9, 9], target: [0, 0, 0], up: [0, 1, 0], orthographic: false } });
    expect(mesh.sent).toHaveLength(1);
  });

  it("ends the link when a tab has opened another file", () => {
    const cad = viewer(), mesh = viewer();
    let same = true, ended = 0;
    relayCameras(cad.v, mesh.v, 1, () => same, () => { ended++; });
    same = false;
    cad.say({ type: "cameraChanged", camera: { position: [0, 0, 8], target: [0, 0, 0], up: [0, 1, 0], orthographic: false } });
    expect(ended).toBe(1);
    expect(mesh.sent).toEqual([]);
  });
});

it("maps CAD world vectors into Z-up solver coordinates in both directions", () => {
  const source = { position: [10, 20, 40] as [number,number,number], target: [10,20,30] as [number,number,number],
    up: [0,1,0] as [number,number,number], orthographic: true };
  const mesh = cadToMesh(source, 0.001, "z");
  expect(mesh.focalPoint).toEqual([.01, -.03, .02]);
  expect(mesh.viewUp[2]).toBe(1);
  const back = meshToCad(mesh, .001, true, "z");
  expect(back.target).toEqual(source.target);
  back.position.forEach((v,i) => expect(v).toBeCloseTo(source.position[i]));
});
