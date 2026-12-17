import { it, expect, afterEach, beforeEach } from "vitest";
import { tmpdir } from "node:os";
import { join, basename, resolve } from "node:path";
import { mkdir, mkdtemp, readdir, readFile, writeFile, rm, symlink } from "node:fs/promises";
import { ProjectActions } from "../app/main/services/projectActions";
import { ProjectStore, readiness } from "../app/main/services/workflows/project";
import { restoreSimulation, starterProject, inspectSimulation } from "../app/main/services/simulationLibrary";
import { starters } from "../app/shared/simulationStarters";

const examples = resolve("doc/public/examples/tutorials");
let dir: string, room: string, root: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "kkss-hub-"));
  room = join(dir, "team");
  await mkdir(room);
  root = await restoreSimulation(dir, "beam", await starterProject(examples, "structural"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

function client(project: string, parent = dir) {
  return new ProjectActions(() => project, async () => room, undefined, undefined, {
    examples, parent: async () => parent, materials: () => [".kratos/materials"],
    extraFiles: async () => [join(project, "loads.csv")],
  });
}
const joinRoom = { kind: "join" } as const;
const preview = { kind: "prepare", runs: false, extras: false, version: "2.1.0" } as const;

it("creates independently editable cases with matching source, mesh and settings revisions", async () => {
  for (const { id } of starters) {
    const { destination } = await client(root).run(root, { kind: "starter", id });
    const study = (await new ProjectStore(destination!).read())!.studies[0];
    expect(await readiness(destination!, study)).toMatchObject({ geometry: "ready", mesh: "ready", case: "ready" });
    expect(study.caseSettings).toHaveProperty("problemtypeId");
    expect(await readdir(destination!)).toContain("ProjectParameters.json");
  }
  await expect(client(root, root).run(root, { kind: "starter", id: "fluid" })).rejects.toThrow(/outside/);
});

it("shares an exact reviewed project between two workspaces and never imports over existing files", async () => {
  const author = client(root);
  await author.run(root, joinRoom);
  await writeFile(join(root, "loads.csv"), "time,load");
  await writeFile(join(root, ".env"), "private");
  await mkdir(join(root, ".kkss/runs/demo"), { recursive: true });
  await writeFile(join(root, ".kkss/runs/demo/result.vtk"), "sample");
  await new ProjectStore(root).update(p => {
    const s = p.studies[0];
    s.runs.push({ id: "demo", studyId: s.id, sourceRevision: s.source.revision, meshRevision: s.mesh!.revision,
      state: "succeeded", artifacts: [], directory: ".kkss/runs/demo", settings: {} });
    p.queue.paused = false;
  });
  const first = (await author.run(root, preview)).preview!;
  expect(first.runs).toBe(0);
  expect(first.files).not.toContain(".kkss/runs/demo/result.vtk");
  const plan = (await author.run(root, { ...preview, runs: true, extras: true })).preview!;
  expect(plan.files).toEqual(expect.arrayContaining(["loads.csv", "mesh.kratoscase.json", "cantilever.stp.parts.json", "MainKratos.py", "StructuralMaterials.json", ".kkss/runs/demo/result.vtk"]));
  expect(plan.files).not.toContain(".env");
  expect(await readdir(room)).toEqual([]);
  const { published } = await author.run(root, { kind: "share", digest: plan.digest });
  const other = join(dir, "other");
  await mkdir(other);
  const partner = client(other);
  await partner.run(other, joinRoom);
  const [pkg] = (await partner.run(other, { kind: "hub" })).simulations!;
  expect(pkg.file).toBe(published);
  expect((await partner.run(other, { kind: "inspect", file: pkg.file })).preview).toEqual(plan);
  const restore = () => partner.run(other, { kind: "restore", file: pkg.file });
  const { destination } = await restore();
  expect((await restore()).destination).not.toEqual(destination);
  const copy = await new ProjectStore(destination!).read();
  expect(copy!.queue).toEqual({ paused: true, tasks: [] });
  expect(copy!.studies[0].runs).toHaveLength(1);
  expect(await readFile(join(destination!, "loads.csv"), "utf8")).toBe("time,load");
  expect(await readdir(other)).toEqual([]);
  await writeFile(join(room, pkg.file), "broken");
  await expect(restore()).rejects.toThrow(/Checksum/);
  await expect(inspectSimulation(room, "../" + basename(pkg.file))).rejects.toThrow();
});

it("rejects stale approvals, tampered references and stale rooms", async () => {
  const api = client(root);
  await api.run(root, joinRoom);
  const plan = (await api.run(root, preview)).preview!;
  await writeFile(join(root, "MainKratos.py"), "changed");
  await expect(api.run(root, { kind: "share", digest: plan.digest })).rejects.toThrow(/changed/);
  await writeFile(join(root, "mesh.mdpa"), "changed");
  await expect(api.run(root, preview)).rejects.toThrow(/stale/);
  await api.run(root, { kind: "leave" });
  await expect(api.run(root, { kind: "share", digest: plan.digest })).rejects.toThrow(/room/);
  expect(await readdir(room)).toEqual([]);
});

it.skipIf(process.platform === "win32")("refuses symlinked extras before staging any bytes", async () => {
  const api = client(root);
  await api.run(root, joinRoom);
  await symlink(join(root, "mesh.mdpa"), join(root, "loads.csv"));
  await expect(api.run(root, { ...preview, extras: true })).rejects.toThrow(/Linked/);
});

it("lists and creates the same starters through the assistant without changing the open study", async () => {
  const { hubTools } = await import("../app/main/services/projectHub");
  const [list, install] = hubTools(() => root, examples);
  expect(await list.invoke({})).toContainEqual(expect.objectContaining({ id: "fluid", element: "simulation" }));
  const { destination } = await install.invoke({ id: "fluid" }) as { destination: string };
  expect((await new ProjectStore(destination).read())?.studies[0].name).toContain("Laminar");
  expect((await new ProjectStore(root).read())?.studies[0].name).toContain("cantilever");
});
