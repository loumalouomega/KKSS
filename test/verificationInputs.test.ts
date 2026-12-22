import { afterEach, describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { changedVerificationInputs } from "../tools/tutorials/verificationInputs.mjs";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
let directory = "";
afterEach(async () => {
  if (directory) await fs.rm(directory, { recursive: true, force: true });
  directory = "";
});

describe("tutorial verification input revisions", () => {
  it("keeps unchanged references current and marks changed or missing input evidence stale", async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "kkss-verification-inputs-"));
    await fs.writeFile(path.join(directory, "case.json"), "original");
    const changed = await changedVerificationInputs(directory, {
      "case.json": digest("original"),
      "mesh.mdpa": digest("expected"),
    });
    expect(changed).toEqual(["mesh.mdpa (missing)"]);
    await fs.writeFile(path.join(directory, "case.json"), "edited");
    expect(await changedVerificationInputs(directory, { "case.json": digest("original") }))
      .toEqual(["case.json (revision changed)"]);
  });

  it("refuses paths that escape the case directory", async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "kkss-verification-inputs-"));
    expect(await changedVerificationInputs(directory, { "../external": digest("x") }))
      .toEqual(["../external (unsafe path)"]);
  });
});

it("invalidates the original displacement evidence after a material, recipe or raw frame edit", async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "kkss-beam-"));
  const material = "StructuralMaterials.json";
  const recipe = "recipe.json";
  const frame = "vtk_output/Structure_0_1.vtk";
  const source = path.resolve("doc/public/examples/tutorials/end-loaded");
  const report = JSON.parse(await fs.readFile(path.join(source, "verification.json"), "utf8"));
  const original = JSON.stringify({ YOUNG_MODULUS: 210000000000 });
  await fs.mkdir(path.join(directory, "vtk_output"));
  await fs.writeFile(path.join(directory, material), original.replace("210000000000", "105000000000"));
  await fs.writeFile(path.join(directory, recipe), "{}");
  await fs.writeFile(path.join(directory, frame), "changed");
  const changes = await changedVerificationInputs(directory, {
    [material]: digest(original), [recipe]: report.files[recipe], [frame]: report.results[frame],
  });
  expect(changes).toEqual([material, recipe, frame].map(name => name + " (revision changed)"));
});
