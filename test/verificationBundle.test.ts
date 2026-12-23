import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { buildBundle } from "../app/main/services/workflows/verificationBundle";
import { readZip } from "../app/main/services/workflows/projectArchive";
import type { Run } from "../app/main/services/workflows/contracts";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

async function project() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "bundle-"));
  await fs.writeFile(path.join(root, "a.step"), "geometry");
  await fs.writeFile(path.join(root, "out.vtk"), "result");
  await fs.writeFile(path.join(root, "notes.md"), "private");
  const run = { id: "abcd1234-run", artifacts: [{ role: "result", ownerId: "abcd1234-run", reference: { kind: "project", path: "out.vtk", revision: sha("result") } }] } as unknown as Run;
  return { root, input: [{ run, source: { kind: "project" as const, path: "a.step", revision: sha("geometry") }, review: { directory: `${root}/x` }, html: `<p>${root}/x</p>` }] };
}

describe("verification bundle", () => {
  it("packs report, inputs and results with matching checksums and no local paths", async () => {
    const { root, input } = await project();
    const { zip, files } = await buildBundle(root, os.homedir(), input);
    const members = [...readZip(zip).members].map(([name, data]) => ({ name, data }));
    const names = members.map(m => m.name);
    expect(names).toEqual(expect.arrayContaining(["run-abcd1234/source/a.step", "run-abcd1234/result/out.vtk", "run-abcd1234/report.html", "manifest.json"]));
    expect(names.some(n => n.includes("notes"))).toBe(false);
    for (const file of files) expect(createHash("sha256").update(members.find(m => m.name === file.path)!.data).digest("hex")).toBe(file.sha256);
    for (const member of members) expect(Buffer.from(member.data).toString()).not.toContain(root);
  });
  it("refuses, naming the file, when a result changed or is gone", async () => {
    const { root, input } = await project();
    await fs.writeFile(path.join(root, "out.vtk"), "edited");
    await expect(buildBundle(root, os.homedir(), input)).rejects.toThrow(/out\.vtk .*changed/);
    await fs.rm(path.join(root, "out.vtk"));
    await expect(buildBundle(root, os.homedir(), input)).rejects.toThrow(/out\.vtk .*missing/);
  });
});
