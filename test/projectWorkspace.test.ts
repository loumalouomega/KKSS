import { afterEach, beforeEach, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectGit } from "../app/main/services/projectGit";
import { generateMesh, hubTools } from "../app/main/services/projectHub";
import { ProjectActions } from "../app/main/services/projectActions";

let dir: string, root: string, room: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "kkss-project-"));
  root = join(dir, "project");
  room = join(dir, "room");
  await mkdir(root);
  await mkdir(room);
});
afterEach(() => rm(dir, { recursive: true, force: true }));

it("installs deterministic versioned meshes with oriented connectivity, never overwriting", async () => {
  expect(generateMesh("block", 1)).toMatchObject({ nodes: 8, elements: 1, content: expect.stringContaining("1 1 1 2 4 3 5 6 8 7") });
  expect(generateMesh("plate", 4)).toMatchObject({ nodes: 25, elements: 32 });
  expect(generateMesh("panel", 2)).toMatchObject({ nodes: 9, elements: 4 });
  for (const n of [0, -1, 25, NaN, 1.5, "2"]) expect(() => generateMesh("block", n)).toThrow();
  expect(() => generateMesh("../bad", 1)).toThrow();
  const [, install] = hubTools(() => root);
  const args = { id: "plate", divisions: 4 };
  const expected = generateMesh("plate", 4);
  expect(await install.invoke(args)).toMatchObject({ sha256: expected.sha256 });
  expect(await readFile(join(root, expected.file), "utf8")).toEqual(expected.content);
  await expect(install.invoke(args)).rejects.toThrow(/EEXIST/);
});

it("keeps literal Git paths, the index and history scoped to the explicit root", async () => {
  execFileSync("git", ["init", "-q"], { cwd: dir });
  expect(await projectGit(root, "status")).toBeNull();
  await projectGit(root, "init");
  for (const [key, val] of [["user.name", "Pat"], ["user.email", "pat@example.org"], ["commit.gpgsign", "false"]])
    execFileSync("git", ["config", key, val], { cwd: root });
  const file = "-input [1].mdpa";
  await writeFile(join(root, file), "old");
  await writeFile(join(root, "private.txt"), "never stage");
  expect((await projectGit(root, "stage", file))?.changes).toContainEqual({ code: "A ", file });
  expect((await projectGit(root, "unstage", file))?.changes).toContainEqual({ code: "??", file });
  await projectGit(root, "stage", file);
  const result = await projectGit(root, "commit", "first mesh");
  expect(result?.history).toContain("first mesh");
  expect(result?.changes).toEqual([{ code: "??", file: "private.txt" }]);
  expect((await projectGit(root, "branch", "review/mesh"))?.branch).toBe("review/mesh");
  await writeFile(join(root, file), "new");
  expect((await projectGit(root, "diff", file))?.diff).toContain("+new");
  await projectGit(root, "stage", file);
  await writeFile(join(root, file), "newer");
  const mixed = await projectGit(root, "diff", file);
  expect(mixed?.stagedDiff).toContain("+new");
  expect(mixed?.diff).toContain("+newer");
  execFileSync("git", ["branch", "--set-upstream-to", result!.branch], { cwd: root });
  const second = await projectGit(root, "commit", "review change");
  expect(second?.upstream).toEqual({ name: result!.branch, ahead: 1, behind: 0 });
  expect(second?.revision).not.toBe(result?.revision);
  await expect(projectGit(root, "stage", "../bad")).rejects.toThrow();
  await expect(projectGit(root, "branch", "--help")).rejects.toThrow();
});

it("exchanges concurrent partner messages, refuses in-project rooms and drops stale access", async () => {
  let active = root;
  const a = new ProjectActions(() => active, async () => room);
  const b = new ProjectActions(() => root, async () => room);
  const invalid = new ProjectActions(() => root, async () => root);
  await expect(invalid.run(root, { kind: "join" })).rejects.toThrow(/outside/);
  for (const client of [a, b]) await client.run(root, { kind: "join" });
  await Promise.all([a, b].map((client, i) => client.run(root, { kind: "send", author: String(i), body: "<markup>" })));
  const read = () => a.run(root, { kind: "read" });
  expect((await read()).messages).toHaveLength(2);
  expect((await b.run(root, { kind: "read" })).messages).toEqual((await read()).messages);
  await b.run(root, { kind: "leave" });
  await expect(b.run(root, { kind: "send", author: "B", body: "test" })).rejects.toThrow();
  active = dir;
  await expect(read()).rejects.toThrow(/changed/);
  expect(await a.run(active, { kind: "read" })).toEqual({});
});

it("shares data packages with an exact checksum and rejects replacement, traversal and tampering", async () => {
  const source = join(root, "Team plate.mdpa");
  const content = generateMesh("plate", 3).content;
  await writeFile(source, content);
  const api = new ProjectActions(() => root, async () => room, async () => source);
  await api.run(root, { kind: "join" });
  await expect(api.run(root, { kind: "publish", version: "../../bad" })).rejects.toThrow();
  const result = await api.run(root, { kind: "publish", version: "2.0.0" });
  const { file } = result.assets![0];
  expect(file).toMatch(/^hub-Team_plate-v2\.0\.0-[a-f0-9]{64}\.mdpa$/);
  await expect(api.run(root, { kind: "download", file: "../" + file })).rejects.toThrow();
  const install = () => api.run(root, { kind: "download", file });
  await install();
  await expect(install()).rejects.toThrow(/EEXIST/);
  await writeFile(join(room, file), "changed");
  await expect(install()).rejects.toThrow(/Checksum/);
  expect(await readFile(join(root, file), "utf8")).toBe(content);
});

it("generates closed, consistently wound part surfaces with finite normals", async () => {
  const { partIds, partGeometry, normal } = await import("../app/shared/hubParts");
  const [, install] = hubTools(() => root);
  for (const id of partIds) {
    const edges = new Map<string, number>();
    for (const triangle of partGeometry(id)) {
      if (!normal(triangle).every(Number.isFinite)) throw new Error("degenerate " + id);
      for (let i = 0; i < 3; i++) {
        const a = triangle[i].join(","), b = triangle[(i + 1) % 3].join(",");
        const edge = [a,b].sort().join(";");
        edges.set(edge, (edges.get(edge) ?? 0) + (a < b ? 1 : -1));
      }
    }
    expect([...edges.values()].every(value => value === 0)).toBe(true);
    await install.invoke({ id });
    expect(await readFile(join(root, id + "-v1.0.0.stl"), "utf8")).toContain("endsolid " + id);
  }
});
