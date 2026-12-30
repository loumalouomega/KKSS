import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { compareCantilever, downloadTutorial, tutorials } from "../app/main/services/tutorialDownload";
import { previewSettings } from "../tools/tutorials/previewSettings.mjs";
import pin from "../app/main/services/tutorialCatalog.json";

const digest = (data: string) => createHash("sha256").update(data).digest("hex");
const id = "structural";
const files = {
  "verification.json": JSON.stringify({ case: id }),
  "mesh.mdpa": "mesh",
  "MainKratos.py": "never run",
};
const specs = Object.entries(files).map(([name, data]) => ({
  name,
  bytes: data.length,
  sha256: digest(data),
}));
const item = { id, title: "Cantilever", family: "Structural", bytes: specs.reduce((n, f) => n + f.bytes, 0) };
const index = JSON.stringify({
  version: 1,
  cases: [{ ...item, folder: "examples", mesh: "mesh.mdpa", files: specs }],
});
const lock = { ...pin, bytes: index.length, sha256: digest(index), cases: [item] };
const payload: Record<string, string> = { "tutorials-v1.json": index, ...files };
const request = async (url: string) => new Response(payload[path.basename(url)]);
let root: string;
afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
});

describe("live tutorials", () => {
  it("offers both industrial portal models as deformed previews", () => {
    for (const id of ["industrial_portal_2d", "industrial_hall_3d"]) {
      expect(tutorials.some(t => t.id === id)).toBe(true);
      expect(previewSettings[id].vector).toBe("DISPLACEMENT");
    }
  });
  it("offers the seven verified section tutorials and excludes the upstream-only case", () => {
    const beams = tutorials.filter(({id}) => id.startsWith("timoshenko_"));
    expect(beams).toHaveLength(7);
    expect(beams.some(({id}) => id === "timoshenko_large_rotation")).toBe(false);
  });
  it("deforms every contact preview with the solved displacement vector", () => {
    const contacts = tutorials.filter(({ family }) => family === "Contact mechanics");
    expect(contacts.length).toBeGreaterThan(0);
    for (const { id } of contacts) {
      expect(previewSettings[id], id).toMatchObject({
        vector: "DISPLACEMENT",
        modes: ["Deformed", "Contour"],
      });
      expect(previewSettings[id].scale, id).toBeGreaterThan(0);
    }
  });

  it("separates contour colours from the vector moving the mesh", () => {
    expect(previewSettings["plate-hole"]).toMatchObject({ field: "VON_MISES_STRESS", vector: "DISPLACEMENT" });
    const mode = previewSettings.beam_eigenvalue_analysis;
    expect(mode.vector).toBe(mode.field);
    expect(previewSettings["thermal-generation"].modes).toEqual(["Contour"]);
  });

  it("ships a distinct offline PNG preview for each catalog entry", async () => {
    const hashes = new Set<string>();
    for (const { id } of tutorials) {
      const file = ["fluid", "thermal"].includes(id)
        ? `project/previews/hub-${id}-dark.png`
        : `picker/previews/${id}.png`;
      const png = await fs.readFile(path.join("app/renderer", file));
      expect(png.subarray(0, 8).toString("hex"), file).toBe("89504e470d0a1a0a");
      hashes.add(createHash("sha256").update(png).digest("hex"));
    }
    expect(hashes.size).toBe(tutorials.length);
  });

  it.each([true, false])("distinguishes local problemtypes from built-in native projects (%s)", async (local) => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "live-"));
    const extra = local ? [{ name: ".kratos/problemtypes/example.js", bytes: 1, sha256: digest("x") }] : [];
    const project = { ...item, bytes: item.bytes + extra.length };
    const catalog = JSON.stringify({
      version: 1,
      cases: [{ ...project, folder: "native", mesh: "mesh.mdpa", files: [...specs, ...extra] }],
    });
    const result = await downloadTutorial(id, root, async url => {
      if (url.endsWith("tutorials-v1.json")) return new Response(catalog);
      if (url.endsWith("example.js")) return new Response("x");
      return request(url);
    }, { ...lock, bytes: catalog.length, sha256: digest(catalog), cases: [project] });
    expect(result.native).toBe(true);
    expect(result.localProblemtype).toBe(local);
  });

  it("lists projects offline and stages a complete case without running its driver", async () => {
    expect(tutorials.map((t) => t.id)).toEqual(expect.arrayContaining([id, "beam_roll_up"]));
    root = await fs.mkdtemp(path.join(os.tmpdir(), "live-"));
    const result = await downloadTutorial(id, root, request, lock);
    expect(await fs.readFile(result.mesh, "utf8")).toBe("mesh");
    expect(await fs.readdir(root)).toEqual([id]);
    const network = vi.fn(request);
    await expect(downloadTutorial(id, root, network, lock)).rejects.toThrow("Already exists");
    expect(network).not.toHaveBeenCalled();
    await expect(downloadTutorial("../", root, network, lock)).rejects.toThrow("Unknown");
    expect(network).not.toHaveBeenCalled();
  });

  it.each([
    ["tutorials-v1.json", "offline"],
    ["tutorials-v1.json", "tampered"],
    ["mesh.mdpa", "truncated"],
    ["MainKratos.py", "tampered"],
    ["mesh.mdpa", "oversize"],
  ])("rejects %s when %s and leaves the parent unchanged", async (name, reason) => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "live-"));
    await fs.writeFile(path.join(root, "other"), "existing");
    const result = downloadTutorial(
      id,
      root,
      async (url) => {
        if (!url.endsWith("/" + name)) return request(url);
        if (reason === "offline") throw Error("offline");
        const data = payload[name];
        return new Response(
          reason === "truncated" ? data.slice(1) : reason === "oversize" ? data + "x" : "x" + data.slice(1),
        );
      },
      lock,
    );
    await expect(result).rejects.toThrow(
      new RegExp(
        "Cantilever.*" +
          name +
          ".*" +
          { tampered: "SHA-256", truncated: "Truncated", oversize: "Oversized", offline: "offline" }[reason],
      ),
    );
    expect(await fs.readdir(root)).toEqual(["other"]);
    expect(await fs.readFile(path.join(root, "other"), "utf8")).toBe("existing");
  });

  it("reproduces the recorded beam check and rejects bad results", () => {
    const vtk = "ASCII POINT_DATA 2 FIELD FieldData 1 DISPLACEMENT 3 2 float 1 1 0 0 0 ";
    const check = compareCantilever(vtk + "-5.8914793e-7");
    expect(check.passed).toBe(true);
    expect(check.error).toBeCloseTo(pin.cantilever.beam_displacement_relative_error.measured, 8);
    expect(compareCantilever(vtk + "0").passed).toBe(false);
    expect(() => compareCantilever(vtk)).toThrow();
    expect(() => compareCantilever(vtk + "NaN")).toThrow();
  });
});
