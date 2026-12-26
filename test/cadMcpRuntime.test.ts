import { rangeWarnings } from "../app/main/services/workflows/geometrySweep";
import { describe, expect, it } from "vitest";
import { TOOL_ACCESS } from "../app/main/services/chat/toolPolicy";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const root = path.resolve(__dirname, "..");
const runtime = path.join(root, "out", "cad-runtime");
const server = path.join(runtime, "dist", "mcp-server.js");

// CI builds first. Exercise the shipped worker: importing source would find
// cad/node_modules and hide the missing-runtime-package regression.
describe.skipIf(!fs.existsSync(server))("bundled CAD MCP runtime", () => {
  it("executes OCCT and meshio calls through its forked worker", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-cad-mcp-"));
    const client = new Client({ name: "runtime-test", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [server],
      env: { ...process.env, CAD_PREVIEW_ROOT: runtime } as Record<string, string>,
      stderr: "pipe",
    });
    try {
      await client.connect(transport);
      const model = path.join(dir, "block.stp");
      fs.copyFileSync(path.join(root, "cad/examples/STP/block.stp"), model);
      const mass = await client.callTool({ name: "get_mass_properties", arguments: { path: model } });
      expect(mass.isError, JSON.stringify(mass.content)).not.toBe(true);
      const text = (mass.content as Array<{ type: string; text?: string }>).find(c => c.type === "text")!.text!;
      expect(JSON.parse(text).volume).toBeCloseTo(60, 5);

      // cad 3.28.0's Draft panel/tool seam: the real kernel path through the
      // forked MCP worker, not a stub. The block's vertical walls have no draft.
      const draft = await client.callTool({ name: "check_draft", arguments: { path: model, pull: "+Z", minDraftDeg: 1 } });
      expect(draft.isError, JSON.stringify(draft.content)).not.toBe(true);
      const draftText = (draft.content as Array<{ type: string; text?: string }>).find(c => c.type === "text")!.text!;
      const draftFacts = JSON.parse(draftText);
      expect(draftFacts.supported).toBe(true);
      expect(draftFacts.pull).toEqual([0, 0, 1]);
      expect(draftFacts.faceCount).toBeGreaterThan(0);
      expect(draftFacts.counts.zeroDraft).toBeGreaterThan(0);

      // cad 3.47.0: the opt-in sampled self-intersection check through the
      // staged kernel worker (OCCT tessellation + the staged meshio++ tree's
      // findIntersections): the self-torus fixture has exactly one crossing
      // pair; the block (a single clean solid) has none, and the default is off.
      const torus = path.join(dir, "self-torus.stp");
      fs.copyFileSync(path.join(root, "cad/examples/STP/self-torus.stp"), torus);
      const brepText = (r: unknown) => ((r as { content: unknown }).content as Array<{ type: string; text?: string }>).find(c => c.type === "text")!.text!;
      const crossing = await client.callTool({ name: "check_brep_health", arguments: { path: torus, selfIntersection: true } });
      expect(crossing.isError, JSON.stringify(crossing.content)).not.toBe(true);
      expect(JSON.parse(brepText(crossing)).report.selfIntersection?.facePairCount).toBe(1);
      const clean = await client.callTool({ name: "check_brep_health", arguments: { path: model, selfIntersection: true } });
      expect(JSON.parse(brepText(clean)).report.selfIntersection?.facePairCount).toBe(0);
      const off = await client.callTool({ name: "check_brep_health", arguments: { path: torus } });
      expect(JSON.parse(brepText(off)).report.selfIntersection ?? null).toBeNull();

      // cad 3.45.0: grow from one face of the block at 0 degrees (the seed only)
      // and across every edge (all six faces).
      const seed = await client.callTool({ name: "select_entities", arguments: { path: model, growFrom: "face-0", maxAngleDeg: 0 } });
      expect(seed.isError, JSON.stringify(seed.content)).not.toBe(true);
      expect(JSON.parse((seed.content as Array<{ type: string; text?: string }>).find(c => c.type === "text")!.text!).entityIds).toEqual(["face-0"]);
      const grown = await client.callTool({ name: "select_entities", arguments: { path: model, growFrom: "face-0", maxAngleDeg: 180 } });
      expect(JSON.parse((grown.content as Array<{ type: string; text?: string }>).find(c => c.type === "text")!.text!).count).toBe(6);

      // cad 3.30.0's kernel-free B-rep -> surface mesh, through the staged
      // full meshio++ artifact: block.stp closes with no open edges.
      const surface = path.join(dir, "block-surface.stl");
      const cadSurface = await client.callTool({
        name: "mesh_cad_surface",
        arguments: { path: model, outputPath: surface, targetSize: 0.5 },
      });
      expect(cadSurface.isError, JSON.stringify(cadSurface.content)).not.toBe(true);
      expect(fs.existsSync(surface)).toBe(true);

      // cad 3.32.0 (meshio++ 17.23): the three new tools through the staged
      // kernel worker. A .vtu surface keeps the cad:face data project_to_cad
      // needs; an unperturbed mesh_cad_surface output barely moves.
      const faceMesh = path.join(dir, "block-faces.vtu");
      const faces = await client.callTool({ name: "mesh_cad_surface", arguments: { path: model, outputPath: faceMesh, targetSize: 0.5 } });
      expect(faces.isError, JSON.stringify(faces.content)).not.toBe(true);
      const projectedPath = path.join(dir, "block-projected.vtu");
      const projected = await client.callTool({ name: "project_to_cad", arguments: { path: faceMesh, cadPath: model, outputPath: projectedPath } });
      expect(projected.isError, JSON.stringify(projected.content)).not.toBe(true);
      const projectedFacts = JSON.parse((projected.content as Array<{ text?: string }>).find(c => c.text)!.text!);
      expect(projectedFacts.numProjected).toBeGreaterThan(0);
      expect(fs.existsSync(projectedPath)).toBe(true);
      const layersPath = path.join(dir, "block-layers.vtu");
      const layers = await client.callTool({
        name: "grow_prism_layers",
        arguments: { path: model, outputPath: layersPath, targetSize: 1, firstHeight: 0.05, numLayers: 3 },
      });
      expect(layers.isError, JSON.stringify(layers.content)).not.toBe(true);
      expect(fs.existsSync(layersPath)).toBe(true);
      const conformity = await client.callTool({ name: "check_mesh_conformity", arguments: { path: faceMesh } });
      expect(conformity.isError, JSON.stringify(conformity.content)).not.toBe(true);

      // cad 3.34.0 (meshio++ 18): the three surface analyses through the same
      // staged kernel worker, over block.stp's own skin. Facts only.
      const facts = (r: unknown) => JSON.parse(((r as { content: unknown }).content as Array<{ text?: string }>).find(c => c.text)!.text!);
      const inter = await client.callTool({ name: "find_mesh_intersections", arguments: { path: surface } });
      expect(inter.isError, JSON.stringify(inter.content)).not.toBe(true);
      expect(facts(inter).intersections.clean).toBe(true);
      const thick = await client.callTool({ name: "measure_mesh_thickness", arguments: { path: surface, direction: "inward" } });
      expect(thick.isError, JSON.stringify(thick.content)).not.toBe(true);
      const thickness = facts(thick).thickness;
      expect(thickness.numHit + thickness.numMissed).toBe(facts(inter).numTriangles);
      // A hit has a positive distance; with no hit the statistics are null, never 0.
      if (thickness.numHit > 0) expect(thickness.min).toBeGreaterThan(0);
      else expect(thickness.min).toBeNull();
      const region = await client.callTool({ name: "select_mesh_region", arguments: { path: surface, box: [-1e6, -1e6, -1e6, 1e6, 1e6, 1e6] } });
      expect(region.isError, JSON.stringify(region.content)).not.toBe(true);
      // A box around everything selects every triangle of the skin.
      expect(facts(region).selection.numSelected).toBe(facts(inter).numTriangles);

      // cad 3.37.0 (meshio++ 18.3): the history and issue-draft tools exist, and
      // the iga_* tools take the STEP/IGES `cadRead` controls.
      const listed = (await client.listTools()).tools;
      expect(listed.map((t) => `cad__${t.name}`).sort()).toEqual(Object.keys(TOOL_ACCESS).filter((n) => n.startsWith("cad__")).sort());
      expect(listed.find((t) => t.name === "set_edit_op_state")?.inputSchema.properties).toHaveProperty("suppressed");
      // cad 3.39.0: history folders and drag reorder.
      expect(listed.find((t) => t.name === "set_edit_op_state")?.inputSchema.properties).toHaveProperty("folder");
      expect(listed.find((t) => t.name === "move_edit_op")?.inputSchema.properties).toHaveProperty("from");
      expect(listed.find((t) => t.name === "diagnostics_report")?.inputSchema.properties).toHaveProperty("opIndex");
      expect(listed.find((t) => t.name === "iga_refine")?.inputSchema.properties).toHaveProperty("cadRead");

      const hole = path.join(dir, "holed-cube.stl");
      const repaired = path.join(dir, "closed.stl");
      fs.copyFileSync(path.join(root, "cad/examples/STL/holed-cube.stl"), hole);
      const original = fs.readFileSync(hole);
      const diagnose = (file: string) => client.callTool({ name: "diagnose_mesh", arguments: { path: file } });
      expect(facts(await diagnose(hole)).watertight).toBe(false);
      const repair = await client.callTool({
        name: "repair_mesh_surface", arguments: { path: hole, outputPath: repaired, options: { closeLargeHoles: true } },
      });
      expect(repair.isError, JSON.stringify(repair.content)).not.toBe(true);
      expect(facts(await diagnose(repaired)).watertight).toBe(true);
      expect(fs.readFileSync(hole)).toEqual(original);

      // cad 3.36.0 (meshio++ 18.1): graph facts over the same skin, the ICP
      // registration of a mesh onto itself (identity, RMS ~0) and a design-table
      // configuration through the revision-guarded edit path.
      const adjacency = await client.callTool({ name: "mesh_adjacency", arguments: { path: faceMesh } });
      expect(adjacency.isError, JSON.stringify(adjacency.content)).not.toBe(true);
      expect(facts(adjacency).supported).not.toBe(false);
      const registered = await client.callTool({ name: "register_meshes", arguments: { path: surface, targetPath: surface } });
      expect(registered.isError, JSON.stringify(registered.content)).not.toBe(true);
      expect(facts(registered).rms).toBeLessThan(1e-6);
      const geodesic = await client.callTool({ name: "analyze_surface_geometry", arguments: { path: surface, kind: "eigenmodes", numModes: 2 } });
      expect(geodesic.isError, JSON.stringify(geodesic.content)).not.toBe(true);

      // cad 4.0.0: the B-rep fact tools through the staged kernel worker —
      // curvature over the block's planar faces (every minimum radius null),
      // exact symmetry ratios on the box, and the STEP PMI inventory.
      const curvature = await client.callTool({ name: "check_curvature", arguments: { path: model } });
      expect(curvature.isError, JSON.stringify(curvature.content)).not.toBe(true);
      const curvatureFacts = facts(curvature);
      expect(curvatureFacts.supported).toBe(true);
      expect(curvatureFacts.faceCount).toBe(6);
      expect(curvatureFacts.faces.every((f: { minRadiusMm: number | null }) => f.minRadiusMm === null)).toBe(true);
      const symmetry = await client.callTool({ name: "find_symmetry", arguments: { path: model } });
      expect(symmetry.isError, JSON.stringify(symmetry.content)).not.toBe(true);
      const symmetryFacts = facts(symmetry);
      expect(symmetryFacts.supported).toBe(true);
      expect(symmetryFacts.planes.length).toBeGreaterThan(0);
      for (const p of symmetryFacts.planes) expect(p.commonRatio).toBeCloseTo(1, 6);
      const pmi = await client.callTool({ name: "inspect_step_pmi", arguments: { path: model } });
      expect(pmi.isError, JSON.stringify(pmi.content)).not.toBe(true);
      expect(facts(pmi).supported).toBe(true);

      // The geometry-sweep preview reads this tool's shape: a fillet radius
      // that the block cannot take past some size.
      const driven = path.join(dir, "driven.stp");
      fs.copyFileSync(model, driven);
      for (const [name, args] of [
        ["set_variables", { path: driven, variables: [{ name: "r", expr: "0.5" }] }],
        ["apply_edit_ops", { path: driven, ops: [{ op: "fillet", edges: ["edge-0"], radius: 0.5, exprs: { radius: "r" } }] }],
      ] as const) {
        const applied = await client.callTool({ name, arguments: args });
        expect(applied.isError, JSON.stringify(applied.content)).not.toBe(true);
      }
      const found = await client.callTool({ name: "find_variable_range", arguments: { path: driven, variable: "r" } });
      expect(found.isError, JSON.stringify(found.content)).not.toBe(true);
      expect(rangeWarnings("r", ["0.5", "50"], facts(found))[0]).toContain("Warning: r = 50 at or above");

      // cad 4.0.0's sketch solve: PlaneGCS now stages beside the worker
      // (out/planegcs via kernel-worker too). A 3-long line, fixed at its
      // start, driven to length 5 — the solved end lands in the sidecar.
      const sketchModel = path.join(dir, "sketch.stp");
      fs.copyFileSync(model, sketchModel);
      fs.writeFileSync(
        `${sketchModel}.edits.json`,
        JSON.stringify({
          version: 1,
          source: "sketch.stp",
          ops: [{ op: "addLine", start: [0, 0, 0], end: [3, 0, 0] }],
        })
      );
      const solved = await client.callTool({
        name: "solve_sketch",
        arguments: {
          path: sketchModel,
          constraints: [
            { kind: "fixed", at: { op: 0, at: "start" } },
            { kind: "horizontal", line: { op: 0 } },
            { kind: "distance", a: { op: 0, at: "start" }, b: { op: 0, at: "end" }, value: 5 },
          ],
        },
      });
      expect(solved.isError, JSON.stringify(solved.content)).not.toBe(true);
      const solveFacts = JSON.parse(brepText(solved));
      expect(solveFacts.supported).toBe(true);
      expect(solveFacts.applied).toBe(true);
      expect(solveFacts.report.conflicts).toEqual([]);
      const persisted = JSON.parse(fs.readFileSync(`${sketchModel}.edits.json`, "utf8"));
      expect(persisted.ops[0].start).toEqual([0, 0, 0]);
      expect(persisted.ops[0].end[0]).toBeCloseTo(5, 6);
      expect(persisted.ops[0].end[1]).toBeCloseTo(0, 6);

      // Drawing-sheet sections (roadmap item 37a): a named section view cut
      // from the front view, hatched on the SECTION layer/group.
      const sheetPath = path.join(dir, "block-sheet.svg");
      const sheet = await client.callTool({
        name: "export_drawing_sheet",
        arguments: {
          path: model,
          outputPath: sheetPath,
          format: "svg",
          views: ["front", "top"],
          sections: [{ id: "A", label: "Section A", view: "front", origin: [0, 0, 1.5], normal: [0, 0, 1] }],
        },
      });
      expect(sheet.isError, JSON.stringify(sheet.content)).not.toBe(true);
      expect(fs.existsSync(sheetPath)).toBe(true);
      expect(fs.readFileSync(sheetPath, "utf8")).toContain("SECTION");

      const mesh = path.join(dir, "model.mdpa");      fs.writeFileSync(mesh, "Begin Nodes\n1 0 0 0\n2 1 0 0\n3 0 1 0\n4 0 0 1\nEnd Nodes\nBegin Elements Element3D4N\n1 0 1 2 3 4\nEnd Elements\n");
      const loaded = await client.callTool({ name: "load_model", arguments: { path: mesh } });
      expect(loaded.isError, JSON.stringify(loaded.content)).not.toBe(true);
      const generated = await client.callTool({ name: "generate_mesh", arguments: { path: mesh, options: { sizeMax: 0.5 } } });
      expect(generated.isError, JSON.stringify(generated.content)).not.toBe(true);
      const payload = JSON.parse((generated.content as Array<{ text?: string }>).find(c => c.text)!.text!);
      expect(payload.nodeCount).toBeGreaterThanOrEqual(4);
      expect(payload.elementCount).toBeGreaterThan(0);
    } finally {
      await client.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
