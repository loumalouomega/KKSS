import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { CATALOG } from "../tools/tutorials/shots.mjs";
import {
  EXTRA_SCREENSHOTS,
  exportExamples,
  rewriteLinks,
  verifyPayloadHashes,
} from "../tools/tutorials/exportExamples.mjs";

const root = path.resolve(__dirname, "..");
const publishedDir = path.join(root, "doc/public/examples/tutorials");
const shotsDir = path.join(root, "doc/public/screenshots");
const guideDir = path.join(root, "doc/guide");
const kratosDir = path.join(root, "doc/public/examples/kratos");
const fitCadDir = path.join(root, "doc/public/examples/fit-cad");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-examples-test-"));
const out = path.join(tmp, "repo");

const sha256 = (data: Buffer | string) => crypto.createHash("sha256").update(data).digest("hex");
const sha256File = (file: string) => sha256(fs.readFileSync(file));

function walkFiles(dir: string, prefix = ""): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(abs, rel));
    else if (entry.isFile()) files.push(rel);
  }
  return files;
}

function treeDigest(dir: string): string {
  const lines = walkFiles(dir).map((rel) => `${rel} ${sha256File(path.join(dir, ...rel.split("/")))}`);
  return sha256(lines.join("\n"));
}

const caseIds = fs.readdirSync(publishedDir, { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(publishedDir, e.name, "recipe.json")))
  .map((e) => e.name)
  .sort();
const reports = new Map(caseIds.map((id) => [id, JSON.parse(fs.readFileSync(path.join(publishedDir, id, "verification.json"), "utf8"))]));
const shotsByCase = new Map(caseIds.map((id) => [id, CATALOG.filter((shot) => shot.case === id)]));
const resultProducers = new Set(["gallery", "eigen", "plot", "animation", "legacy"]);
const resultCases = caseIds.filter((id) => (shotsByCase.get(id) ?? []).some((shot) => resultProducers.has(shot.producer)));
const preOnlyCases = caseIds.filter((id) => !resultCases.includes(id) && (shotsByCase.get(id) ?? []).length > 0);
const companionCases = caseIds.filter((id) => !resultCases.includes(id) && !preOnlyCases.includes(id));

describe("examples exporter", () => {
  let firstDigest = "";

  beforeAll(() => {
    const result = exportExamples({ rootDir: root, outDir: out });
    expect(result.ok).toBe(true);
    firstDigest = treeDigest(out);
  });

  afterAll(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("rewrites KKSS screenshot and guide links for standalone Markdown", () => {
    const text = rewriteLinks(
      "See [thermal](tutorial-thermal#run), [eigen](tutorial-eigen.md), [guide](/guide/cad-mode.md#x), ![shot](/screenshots/a.png \"t\") and [ext](https://example.test/doc).",
      { screenshotsPrefix: "../../screenshots" },
    );
    expect(text).toContain("](https://loumalouomega.github.io/KKSS/guide/tutorial-thermal#run)");
    expect(text).toContain("](https://loumalouomega.github.io/KKSS/guide/tutorial-eigen)");
    expect(text).toContain("](https://loumalouomega.github.io/KKSS/guide/cad-mode#x)");
    expect(text).toContain("](../../screenshots/a.png \"t\")");
    expect(text).toContain("](https://example.test/doc)");
  });

  it("verifies hashed payload files and reports mismatches", () => {
    const dir = fs.mkdtempSync(path.join(tmp, "hash-"));
    fs.writeFileSync(path.join(dir, "payload.txt"), "payload");
    const good = sha256("payload");
    expect(verifyPayloadHashes(dir, { case: "demo", files: { "payload.txt": good } })).toBe(1);
    expect(() => verifyPayloadHashes(dir, { case: "demo", files: { "payload.txt": "0".repeat(64) } })).toThrow(/demo: payload file payload.txt/);
    expect(() => verifyPayloadHashes(dir, { case: "demo", files: { "missing.txt": good } })).toThrow(/missing/);
    expect(() => verifyPayloadHashes(dir, { case: "demo", files: { "../escape.txt": good } })).toThrow(/unsafe path/);
  });

  it("publishes byte counts and hashes for every downloadable tutorial file", () => {
    const index = JSON.parse(fs.readFileSync(path.join(out, "tutorials-v1.json"), "utf8"));
    expect(index.version).toBe(1);
    expect(index.cases).toHaveLength(24);
    for (const entry of index.cases) {
      const dir = path.join(out, entry.folder, entry.id);
      expect(entry.title && entry.family).toBeTruthy();
      const names = entry.files.map((file: {name: string}) => file.name).sort();
      expect(names).toEqual(walkFiles(dir).sort());
      expect(names).toEqual(expect.arrayContaining([entry.mesh, "verification.json"]));
      let total = 0;
      for (const file of entry.files) {
        const data = fs.readFileSync(path.join(dir, file.name));
        expect(file.sha256).toBe(sha256(data));
        expect(file.bytes).toBe(data.length);
        total += data.length;
      }
      expect(entry.bytes).toBe(total);
    }
  });

  it("exports the root README with the collection index and built-in-example caveats", () => {
    const readme = fs.readFileSync(path.join(out, "README.md"), "utf8");
    expect(readme).toContain('src="logo.png"');
    expect(sha256File(path.join(out, "logo.png"))).toBe(sha256File(path.join(root, "icons/examples.png")));
    expect(readme).toContain(`**${caseIds.length} solver-verified tutorial cases**`);
    expect(readme).toContain(`${resultCases.length} include result images captured from recorded solves`);
    expect(readme).toContain(`${preOnlyCases.length} newer cases have pre-run captures only`);
    expect(readme).toContain(`${companionCases.length} eigen companions share the base case’s screenshots`);
    expect(readme).toContain("No tutorial case ships solver output files");
    expect(readme).toContain("Help ▸ Examples");
    expect(readme).toContain("`kkss --example <id>");
    expect(readme).toContain("`kkss://open?example=<id>`");
    expect(readme).toContain("only unpack the tutorial ids bundled inside the app");
    expect(readme).toContain("OMP_NUM_THREADS=2");
    expect(readme).toContain("Kratos Multiphysics 10.4.3");
    expect(readme).toContain("AGPL-3.0-or-later");
    expect(readme).toContain("**MIT License**");
    expect(readme).toContain(`All ${CATALOG.length + EXTRA_SCREENSHOTS.length} images`);
    expect(readme).toContain("npm run examples:export -- --out ../KKSS-Examples");
    expect(readme).toContain("--out ../KKSS-Examples --check");
    for (const id of caseIds) {
      expect(readme, `root index misses ${id}`).toContain(`(examples/${id}/README.md)`);
      expect(readme, `root index misses manifest for ${id}`).toContain(`(examples/${id}/`);
    }
    for (const family of ["Structural mechanics", "Thermal stress and thermo-elasticity", "Heat transfer and convection", "Fluid dynamics", "Potential flow and shallow water", "Coupled and free-surface multiphysics"]) {
      expect(readme).toContain(`### ${family}`);
    }
    expect(readme).toContain("### Pre-run captures of the newer tutorial cases");
    for (const id of preOnlyCases) {
      expect(readme, `root README misses the gallery capture for ${id}`).toContain(`](screenshots/tutorial-${id}-geometry.png)`);
    }
  });

  it("exports VERIFICATION.md with the full table and convergence evidence", () => {
    const page = fs.readFileSync(path.join(out, "VERIFICATION.md"), "utf8");
    expect(page).toContain("| Case | Check | Status | Measured | Limit | Reason | Kratos | Mesh |");
    expect(page).toContain("| end-loaded-fine | `end_deflection_relative_error` |");
    expect(page).toContain("| heated-slab | `fixed_face_heat_balance_relative` |");
    expect(page).toContain("| structural | `beam_displacement_relative_error` |");
    expect(page).toContain("| eigen-coarse | `first_lateral_frequency_relative_error` |");
    expect(page).toContain("| eigen-fine | `first_lateral_frequency_relative_error` |");
    expect(page).toContain("| eigen-free-free | `rigid_modes_reported_count` |");
    expect(page).toContain("## Mesh-convergence evidence");
    expect(page).toContain("Observed order **1.66**");
    expect(page).toContain("not formal solver certification");
    expect(page).not.toContain("](/guide/");
  });

  it("exports the upstream Kratos Examples cases with BSD-4-Clause license and notice", () => {
    const dir = path.join(out, "examples/kratos-upstream");
    expect(fs.readFileSync(path.join(dir, "LICENSE"), "utf8")).toContain("All advertising materials mentioning features");
    expect(fs.readFileSync(path.join(dir, "NOTICE.md"), "utf8")).toContain("BSD-4-Clause");
    const readme = fs.readFileSync(path.join(dir, "README.md"), "utf8");
    expect(readme).toContain("inputs only");
    for (const id of ["beam_eigenvalue_analysis", "press_fit", "solitary_wave"]) {
      expect(fs.existsSync(path.join(dir, id, "README.md"))).toBe(true);
      expect(fs.existsSync(path.join(dir, id, "source", "ProjectParameters.json")) || fs.existsSync(path.join(dir, id, "source", "2D", "ProjectParameters.json"))).toBe(true);
    }
  });

  it("exports the AGPL repository license and the MIT kratos/ license + notice", () => {
    const license = fs.readFileSync(path.join(out, "LICENSE"), "utf8");
    expect(license).toContain("GNU AFFERO GENERAL PUBLIC LICENSE");
    expect(license).not.toContain("MIT License");
    expect(license).toBe(fs.readFileSync(path.join(publishedDir, "LICENSE"), "utf8"));
    const mit = fs.readFileSync(path.join(out, "examples/kratos/LICENSE"), "utf8");
    expect(mit).toContain("MIT License");
    expect(mit).toBe(fs.readFileSync(path.join(kratosDir, "LICENSE"), "utf8"));
    expect(fs.readFileSync(path.join(out, "examples/kratos/NOTICE.md"), "utf8")).toBe(
      fs.readFileSync(path.join(kratosDir, "NOTICE.md"), "utf8"),
    );
    const readme = fs.readFileSync(path.join(out, "examples/kratos/README.md"), "utf8");
    expect(readme).toContain("**MIT License**");
    expect(readme).toContain("`NOTICE.md`");
    expect(readme).toContain("Solver-produced VTK output");
    expect(readme).toContain("Kratos Multiphysics 10.4.3");
  });

  it("exports the CAD-side examples with screenshots and AGPL licensing", () => {
    const fitReadme = fs.readFileSync(path.join(out, "examples/fit-cad/README.md"), "utf8");
    expect(fitReadme).toContain("AGPL-3.0-or-later");
    expect(fitReadme).not.toContain("KKSS's GPL-3.0 applies");
    expect(fitReadme).toContain("](../../screenshots/fit-cad-source.png)");
    expect(fitReadme).toContain("](../../screenshots/fit-cad-fitted.png)");
    expect(fitReadme).toContain("tutorial-mesh-to-cad");
    expect(sha256File(path.join(out, "examples/fit-cad/large-sphere.stl"))).toBe(
      sha256File(path.join(fitCadDir, "large-sphere.stl")),
    );

    const openscadReadme = fs.readFileSync(path.join(out, "examples/openscad/README.md"), "utf8");
    expect(openscadReadme).toContain("AGPL-3.0-or-later");
    expect(openscadReadme).toContain("](../../screenshots/openscad-source.png)");
    expect(openscadReadme).toContain("](../../screenshots/openscad-customizer.png)");
    expect(openscadReadme).toContain("tutorial-openscad");
    expect(fs.readFileSync(path.join(out, "examples/openscad/LICENSE"), "utf8")).toContain(
      "GNU AFFERO GENERAL PUBLIC LICENSE",
    );
    expect(sha256File(path.join(out, "examples/openscad/bracket.scad"))).toBe(
      sha256File(path.join(root, "doc/public/examples/openscad/bracket.scad")),
    );
  });

  it("keeps every hashed case payload intact, drops README.txt/zips and embeds its screenshots", () => {
    for (const id of caseIds) {
      const report = reports.get(id)!;
      const caseOut = path.join(out, "examples", id);
      expect(fs.existsSync(path.join(caseOut, "README.md")), `${id}: README.md`).toBe(true);
      expect(fs.existsSync(path.join(caseOut, "README.txt")), `${id}: README.txt must not be copied`).toBe(false);
      expect(fs.existsSync(path.join(caseOut, `${id}.zip`)), `${id}: zip must not be copied`).toBe(false);
      expect(fs.readFileSync(path.join(caseOut, "verification.json"), "utf8")).toBe(
        fs.readFileSync(path.join(publishedDir, id, "verification.json"), "utf8"),
      );
      for (const [name, expected] of Object.entries(report.files as Record<string, string>)) {
        const target = path.join(caseOut, ...name.split("/"));
        expect(fs.existsSync(target), `${id}: missing payload ${name}`).toBe(true);
        expect(sha256File(target), `${id}: hash ${name}`).toBe(expected);
      }
      const readme = fs.readFileSync(path.join(caseOut, "README.md"), "utf8");
      const recipe = JSON.parse(fs.readFileSync(path.join(publishedDir, id, "recipe.json"), "utf8"));
      expect(readme.split("\n")[0]).toBe(`# ${recipe.title}`);
      const runner = id === "cosim" ? "MainKratosCoSim.py" : "MainKratos.py";
      expect(readme).toContain(`python ${runner}`);
      expect(readme).toContain("OMP_NUM_THREADS=2");
      expect(readme).toContain("[Full verification table](../../VERIFICATION.md)");
      expect(readme).toContain("[All examples](../../README.md)");
      expect(readme).toContain("verification.json");
      expect(readme).not.toContain("](/guide/");
      expect(readme).not.toContain("](/screenshots/");
      for (const shot of shotsByCase.get(id) ?? []) {
        expect(fs.existsSync(path.join(out, "screenshots", shot.file)), `${shot.file}`).toBe(true);
        expect(readme, `${id}: README misses ${shot.file}`).toContain(`../../screenshots/${shot.file}`);
      }
      if (preOnlyCases.includes(id)) expect(readme).toContain("No result screenshot or solver output is included in this repository");
      if (resultCases.includes(id)) expect(readme).toContain("Captured from the recorded Kratos solve.");
    }
    for (const file of [...CATALOG.map((shot) => shot.file), ...EXTRA_SCREENSHOTS]) {
      expect(fs.existsSync(path.join(out, "screenshots", file)), file).toBe(true);
      expect(sha256File(path.join(out, "screenshots", file)), file).toBe(sha256File(path.join(shotsDir, file)));
    }
    const outputImages = fs.readdirSync(path.join(out, "screenshots"));
    expect(outputImages.length).toBe(CATALOG.length + EXTRA_SCREENSHOTS.length);
  });

  it("prints short READMEs for the eigen companions that link the base case", () => {
    for (const id of companionCases) {
      const readme = fs.readFileSync(path.join(out, "examples", id, "README.md"), "utf8");
      expect(readme).toContain("[Cantilever eigenmodes — screenshots](../eigen/README.md#screenshots)");
      expect(readme).toContain("https://loumalouomega.github.io/KKSS/guide/tutorial-eigen");
      expect(readme).toContain("](verification.json)");
      expect(readme).not.toContain("](../../screenshots/");
    }
  });

  it("rewrites overview paragraph links to the documentation site and keeps all paths relative", () => {
    const convective = fs.readFileSync(path.join(out, "examples/thermal-convective/README.md"), "utf8");
    expect(convective).toContain("https://loumalouomega.github.io/KKSS/guide/tutorial-thermal");
    expect(convective).not.toContain("](tutorial-thermal)");
    const free = fs.readFileSync(path.join(out, "examples/thermal-stress-free/README.md"), "utf8");
    expect(free).toContain("https://loumalouomega.github.io/KKSS/guide/tutorial-thermal-stress-clamped");
    expect(free).not.toContain("](tutorial-thermal-stress-clamped)");
    // Every relative Markdown link in generated docs resolves inside the export.
    const docs = [
      path.join(out, "README.md"),
      path.join(out, "VERIFICATION.md"),
      ...caseIds.map((id) => path.join(out, "examples", id, "README.md")),
      path.join(out, "examples/kratos/README.md"),
      path.join(out, "examples/fit-cad/README.md"),
      path.join(out, "examples/openscad/README.md"),
    ];
    for (const file of docs) {
      const markdown = fs.readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
      for (const match of markdown.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
        const target = match[1];
        if (/^(https?:|mailto:|kkss:|#)/.test(target) || target.startsWith("<")) continue;
        const clean = target.split("#")[0];
        if (!clean) continue;
        expect(fs.existsSync(path.resolve(path.dirname(file), clean)), `${path.relative(out, file)}: ${target}`).toBe(true);
      }
    }
  });

  it("is deterministic and passes --check after writing", () => {
    const again = exportExamples({ rootDir: root, outDir: out });
    expect(again.ok).toBe(true);
    expect(treeDigest(out)).toBe(firstDigest);
    const check = exportExamples({ rootDir: root, outDir: out, check: true });
    expect(check.ok).toBe(true);
    expect(check.missing).toEqual([]);
    expect(check.changed).toEqual([]);
    expect(check.stale).toEqual([]);
    expect(check.files).toBeGreaterThan(500);
  });

  it("prunes stale generated files, restores changed ones and leaves unrelated files alone", () => {
    fs.writeFileSync(path.join(out, "examples/structural/README.txt"), "old generated readme\n");
    fs.mkdirSync(path.join(out, "examples/stale-case"), { recursive: true });
    fs.writeFileSync(path.join(out, "examples/stale-case/README.md"), "stale\n");
    fs.writeFileSync(path.join(out, "screenshots/stale.png"), "stale\n");
    const originalReadme = fs.readFileSync(path.join(out, "examples/structural/README.md"), "utf8");
    fs.appendFileSync(path.join(out, "examples/structural/README.md"), "\nmanual edit\n");
    fs.rmSync(path.join(out, "LICENSE"));
    fs.writeFileSync(path.join(out, "CUSTOM.md"), "keep me\n");
    fs.mkdirSync(path.join(out, ".git"), { recursive: true });
    fs.writeFileSync(path.join(out, ".git/KEEP"), "git metadata\n");

    const broken = exportExamples({ rootDir: root, outDir: out, check: true });
    expect(broken.ok).toBe(false);
    expect(broken.stale).toEqual(
      expect.arrayContaining(["examples/structural/README.txt", "examples/stale-case/README.md", "screenshots/stale.png"]),
    );
    expect(broken.changed).toEqual(["examples/structural/README.md"]);
    expect(broken.missing).toEqual(["LICENSE"]);
    // --check never writes: the broken files are still there.
    expect(fs.existsSync(path.join(out, "screenshots/stale.png"))).toBe(true);
    expect(fs.existsSync(path.join(out, "LICENSE"))).toBe(false);

    const repaired = exportExamples({ rootDir: root, outDir: out });
    expect(repaired.ok).toBe(true);
    expect(fs.existsSync(path.join(out, "examples/structural/README.txt"))).toBe(false);
    expect(fs.existsSync(path.join(out, "examples/stale-case"))).toBe(false);
    expect(fs.existsSync(path.join(out, "screenshots/stale.png"))).toBe(false);
    expect(fs.readFileSync(path.join(out, "examples/structural/README.md"), "utf8")).toBe(originalReadme);
    expect(fs.existsSync(path.join(out, "LICENSE"))).toBe(true);
    expect(fs.readFileSync(path.join(out, "CUSTOM.md"), "utf8")).toBe("keep me\n");
    expect(fs.readFileSync(path.join(out, ".git/KEEP"), "utf8")).toBe("git metadata\n");
    const fixed = exportExamples({ rootDir: root, outDir: out, check: true });
    // CUSTOM.md and .git are outside the generated owned roots and do not make --check fail.
    expect(fixed.ok).toBe(true);
  });

  it("keeps benchmark payloads external and rejects stale companion records", () => {
    const readme = fs.readFileSync(path.join(out, "README.md"), "utf8");
    expect(readme).toContain("KKSS-Examples/raw/master/benchmarks/end-loaded.zip");
    expect(fs.existsSync(path.join(out, "examples/end-loaded"))).toBe(false);
    const companion = path.join(tmp, "stale-companion");
    const dir = path.join(companion, "benchmarks/end-loaded-coarse");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "verification.json"), "{}");
    expect(() => exportExamples({ rootDir: root, outDir: companion })).toThrow(/record differs/);
    expect(fs.readFileSync(path.join(dir, "verification.json"), "utf8")).toBe("{}");
  });

  it("refuses unsafe targets and missing output directories", () => {
    expect(() => exportExamples({ rootDir: root, outDir: root })).toThrow(/refusing to export into the KKSS checkout/);
    expect(() => exportExamples({ rootDir: root, outDir: path.join(root, "examples/nested-export") })).toThrow(/refusing/);
    expect(() => exportExamples({ rootDir: root })).toThrow(/requires an output directory/);
  });
});
