import { afterAll, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { checkExamples } from "../tools/checkExamples.mjs";

const doc = path.resolve(__dirname, "..", "doc");
const temps: string[] = [];
function copy(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-examples-"));
  temps.push(dir);
  fs.cpSync(path.join(doc, "public"), path.join(dir, "public"), { recursive: true });
  fs.cpSync(path.join(doc, "guide"), path.join(dir, "guide"), { recursive: true });
  return dir;
}
afterAll(() => temps.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

describe("downloadable examples", () => {
  it("are complete and attributed in the committed tree", () => {
    expect(checkExamples(doc)).toEqual([]);
  });
  it("names a removed mesh and its case, a changed upstream README and a broken link", () => {
    const dir = copy();
    const examples = path.join(dir, "public", "examples");
    fs.rmSync(path.join(examples, "tutorials", "structural", "mesh.mdpa"));
    fs.appendFileSync(path.join(examples, "kratos-upstream", "beam_roll_up", "README.md"), "edited\n");
    fs.writeFileSync(path.join(dir, "guide", "broken.md"), "[x](/examples/tutorials/nope.zip)\n");
    fs.rmSync(path.join(examples, "kratos", "NOTICE.md"));
    const problems = checkExamples(dir).join("\n");
    expect(problems).toContain("tutorials/structural: missing file mesh.mdpa");
    expect(problems).toContain("kratos-upstream/beam_roll_up: the upstream README.md was modified");
    expect(problems).toContain("broken download link /examples/tutorials/nope.zip");
    expect(problems).toContain("NOTICE.md");
  });
});
