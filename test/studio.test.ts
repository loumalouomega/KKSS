import { afterEach, describe, it, expect } from "vitest";
import { mkdtemp, readFile, rm, writeFile, mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { defaults, links, lookup, retarget } from "../app/shared/studio";
import { document, safe, scan, save } from "../app/main/services/studio/files";
import { commands, TaskRunner } from "../app/main/services/studio/tasks";
import { Frames } from "../app/main/services/studio/protocol";

const dirs: string[] = [];
async function folder() {
  const r = await mkdtemp(join(tmpdir(), "studio test "));
  dirs.push(r);
  return r;
}
afterEach(async () => {
  for (const r of dirs.splice(0)) await rm(r, { force: true, recursive: true });
});
describe("Studio", () => {
  it("keeps Markdown and citations portable and handles ambiguous aliases", async () => {
    const r = await folder();
    await writeFile(join(r, "Paper.md"), "[[Wake#Plot|Fig 1]] #fluids\nStudy");
    await writeFile(join(r, "References.bib"), "@article{key, title={Study}}");
    await writeFile(join(r, ".private.md"), "Study");
    expect(links("[[Wake#Plot|Fig 1]]")).toEqual(["Wake"]);
    expect(lookup(["a/A.md", "b/A.md"], "A")).toBeUndefined();
    expect(lookup(["a/A.md", "b/A.md"], "b/A")).toBe("b/A.md");
    expect(retarget("[[Wake#Plot|Fig 1]]", ["Wake.md"], "Wake.md", "Methods/Wake.md")).toEqual(
      "[[Methods/Wake#Plot|Fig 1]]",
    );
    const result = await scan(r, "", true);
    expect(result.index.flatMap((n) => n.keys)).toEqual(["key"]);
    expect(result.index.flatMap((n) => n.tags)).toEqual(["fluids"]);
    expect((await scan(r, "study", false, true)).hits.map((h) => h.file)).toEqual(["Paper.md"]);
  });
  it("refuses escapes, metadata and stale writes", async () => {
    const r = await folder();
    for (const name of ["../file", "dir/../x", ".git/config", ".obsidian/plugins", "/etc/passwd", "C:\\file"])
      await expect(safe(r, name, true)).rejects.toThrow();
    if (process.platform !== "win32") {
      const other = await folder();
      await symlink(other, join(r, "link"));
      await expect(safe(r, "link/file", true)).rejects.toThrow();
    }
    await writeFile(join(r, "a.py"), "v1");
    const d = await document(r, "a.py");
    await save(r, "a.py", "v2", d.hash);
    await expect(save(r, "a.py", "v3", d.hash)).rejects.toThrow(/changed/);
    expect(await readFile(join(r, "a.py"), "utf8")).toBe("v2");
  });
  it("parses partial and combined multibyte protocol messages", () => {
    const parser = new Frames(),
      seen: string[] = [];
    const payload = JSON.stringify({ name: "η" });
    const data = Buffer.from(("Content-Length: " + Buffer.byteLength(payload) + "\r\n\r\n" + payload).repeat(2));
    parser.push(data.subarray(0, 5), (s) => seen.push(s));
    parser.push(data.subarray(5), (s) => seen.push(s));
    expect(seen).toEqual([payload, payload]);
    expect(() => parser.push(Buffer.from("Content-Length: 999999999\r\n\r\n"), () => {})).toThrow();
  });
  it("assembles Kratos builds as arguments without a command shell", async () => {
    const root = await folder();
    const p = {
      ...defaults,
      applications: "FluidDynamicsApplication;StructuralMechanicsApplication",
      options: '["-DA=a b"]',
    };
    const [configure] = commands(root, p, "Configure", "");
    expect(configure.args).toContain("-DA=a b");
    expect(configure.env.KRATOS_APPLICATIONS).toContain(join(root, "applications", "FluidDynamicsApplication"));
    const steps = commands(root, p, "Build and run", join(root, "case", "run.py"));
    expect(steps[0].args).toContain("install");
    expect(steps[1].args[1]).toContain("Wrong installation");
    expect(steps[2].cwd).toBe(join(root, "case"));
    expect(() => commands(root, { ...p, build: "." }, "Build", "")).toThrow();
  });
  it.runIf(process.env.STUDIO_NATIVE === "1")("builds, tests, verifies and executes a CMake fixture", async () => {
    const r = await folder(),
      runner = new TaskRunner();
    let log = "";
    await writeFile(
      join(r, "CMakeLists.txt"),
      "cmake_minimum_required(VERSION 3.16)\nproject(example LANGUAGES CXX)\nadd_executable(sample sample.cpp)\nenable_testing()\nadd_test(NAME example COMMAND sample)\ninstall(FILES __init__.py DESTINATION KratosMultiphysics)\n",
    );
    await writeFile(join(r, "__init__.py"), "__version__='fixture'");
    await writeFile(join(r, "sample.cpp"), "int main(){return 0;}");
    const file = join(r, "run.py");
    await writeFile(file, "import KratosMultiphysics as K\nprint('loaded', K.__version__)");
    for (const task of ["Configure", "Build and run", "Test"] as const)
      await runner.run(commands(r, defaults, task, file), (s) => (log += s));
    expect(log).toContain("loaded fixture");
    expect(log).toContain("100% tests passed");
    await mkdir(join(r, "KratosMultiphysics"));
    await writeFile(join(r, "KratosMultiphysics", "__init__.py"), "");
    await expect(runner.run(commands(r, defaults, "Verify", ""), (s) => (log += s))).rejects.toThrow();
  });
  it.runIf(process.env.STUDIO_NATIVE === "1")(
    "resolves LaTeX bibliography and cross references",
    async () => {
      const r = await folder(),
        runner = new TaskRunner(),
        file = join(r, "paper.tex");
      await writeFile(
        file,
        String.raw`\documentclass{article}
\begin{document}
\section{Result}\label{result}See section \ref{result} and \cite{flow}.
\bibliographystyle{plain}\bibliography{refs}
\end{document}`,
      );
      await writeFile(
        join(r, "refs.bib"),
        "@article{flow,author={Alex Doe},year={2025},title={Flow},journal={Example}}",
      );
      await runner.run(commands(r, defaults, "LaTeX", file), () => {});
      expect(await readFile(join(r, "paper.bbl"), "utf8")).toContain("Flow");
      expect(await readFile(join(r, "paper.log"), "utf8")).not.toMatch(/undefined (references|citations)/);
    },
    30000,
  );
});

it.runIf(!!process.env.STUDIO_KRATOS)(
  "verifies a real installation and runs the shipped cantilever",
  async () => {
    const { planExample } = await import("../app/main/services/examplesCore");
    const { restoreSimulation } = await import("../app/main/services/simulationLibrary");
    const plan = planExample("structural", await readFile("doc/public/examples/tutorials/structural.zip"));
    const r = await restoreSimulation(
      await folder(),
      "cantilever",
      plan.files.map((f) => ({ path: f.rel.slice("structural/".length), data: f.data })),
    );
    const runner = new TaskRunner(),
      profile = {
        ...defaults,
        install: process.env.STUDIO_KRATOS!,
        applications: "StructuralMechanicsApplication",
        env: '{"OMP_NUM_THREADS":"2"}',
      };
    let log = "";
    for (const t of ["Verify", "Run Python"] as const) {
      try {
        await runner.run(commands(r, profile, t, join(r, "MainKratos.py")), (s) => (log += s));
      } catch (e) {
        throw Error(String(e) + "\n" + log.slice(-1500));
      }
    }
    expect(log).toContain("StructuralMechanicsApplication");
    expect(log).toMatch(/END|Finished|Elapsed|Analysis End/i);
  },
  90000,
);
