import { spawn, type ChildProcess } from "node:child_process";
import { basename, dirname, resolve, join, extname } from "node:path";
import { computeKratosEnv } from "../../../../mesh-host/src/problemtype/kratosEnv";
import { externalProcessEnv } from "../childEnv";
import { tasks, type Profile, type Task } from "../../../shared/studio";
import { terminate } from "./protocol";

export function strings(raw: string): string[] {
  const values = JSON.parse(raw);
  if (!Array.isArray(values) || values.some((v) => typeof v !== "string"))
    throw Error("Expected a JSON array of strings");
  return values;
}
export function settings(root: string, p: Profile) {
  const python = p.python || (process.platform === "win32" ? "python" : "python3");
  const build = resolve(root, p.build),
    install = resolve(root, p.install);
  if (
    !p.build ||
    !p.install ||
    build === root ||
    install === root ||
    !p.name.trim() ||
    !Number.isInteger(p.jobs) ||
    p.jobs < 1 ||
    p.jobs > 512
  )
    throw Error("Check profile, directories and parallel jobs");
  const extra = JSON.parse(p.env);
  if (
    !extra ||
    Array.isArray(extra) ||
    typeof extra !== "object" ||
    Object.values(extra).some((v) => typeof v !== "string")
  )
    throw Error("Expected an environment object with string values");
  const env: NodeJS.ProcessEnv = externalProcessEnv({ ...process.env, ...extra });
  const apps = p.applications
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => resolve(root, s.includes("/") || s.includes("\\") ? s : "applications/" + s));
  Object.assign(env, { KRATOS_APPLICATIONS: apps.join(";"), PYTHON_EXECUTABLE: python, KRATOS_BUILD_TYPE: p.config });
  if (p.compiler) env.CXX = p.compiler;
  const runtime = { ...env, ...computeKratosEnv({ platform: process.platform, installPath: install, base: env }) };
  return { python, build, install, apps, env, runtime };
}
export function commands(root: string, p: Profile, task: Task, file: string, filter = "") {
  if (!tasks.includes(task)) throw Error("Unknown task");
  const { python, build, install, apps, env, runtime } = settings(root, p);
  const steps: { cmd: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }[] = [];
  const add = (cmd: string, args: string[], cwd = root, vars = env) => steps.push({ cmd, args, cwd, env: vars });
  if (task === "Check tools") {
    for (const cmd of ["cmake", "ctest", python, "clangd", "pyright-langserver", "lldb-dap", "latexmk", "pandoc"])
      add(cmd, [cmd === "latexmk" ? "-v" : "--version"]);
    add(python, ["-c", "import debugpy; print(debugpy.__version__)"]);
  }
  if (task === "Configure")
    add("cmake", [
      ...(p.preset ? ["--preset", p.preset] : []),
      "-S",
      root,
      "-B",
      build,
      ...(p.generator ? ["-G", p.generator] : []),
      "-DCMAKE_BUILD_TYPE=" + p.config,
      "-DCMAKE_EXPORT_COMPILE_COMMANDS=ON",
      "-DCMAKE_INSTALL_PREFIX=" + install,
      ...strings(p.options),
    ]);
  if (["Build", "Install", "Build and run"].includes(task))
    add("cmake", [
      "--build",
      build,
      "--config",
      p.config,
      "--parallel",
      String(p.jobs),
      ...(task === "Build" ? [] : ["--target", "install"]),
    ]);
  if (["Verify", "Use build", "Build and run"].includes(task)) {
    const probe = [
      "import importlib, pathlib, sys",
      "root = pathlib.Path(sys.argv[1]).resolve()",
      "for name in ['KratosMultiphysics'] + ['KratosMultiphysics.' + s for s in sys.argv[2:]]:",
      " m = importlib.import_module(name)",
      " path = pathlib.Path(m.__file__).resolve()",
      " print(name, getattr(m, '__version__', ''), path)",
      " if root not in path.parents: raise SystemExit('Wrong installation: ' + str(path))",
    ].join("\n");
    add(python, ["-c", probe, install, ...apps.map((a) => basename(a))], root, runtime);
  }
  if (task === "Run Python" || task === "Build and run") {
    if (!/\.py$/i.test(file)) throw Error("Open a Python driver first");
    add(python, [file, ...strings(p.args)], dirname(file), runtime);
  }
  if (["List tests", "Test", "Retry failed"].includes(task))
    add(
      "ctest",
      [
        "--test-dir",
        build,
        "-C",
        p.config,
        "--output-on-failure",
        ...(task === "List tests"
          ? ["-N"]
          : task === "Retry failed"
            ? ["--rerun-failed"]
            : filter
              ? ["-R", filter]
              : []),
      ],
      root,
      runtime,
    );
  if (task === "LaTeX") {
    if (!/\.tex$/i.test(file)) throw Error("Open the main .tex file first");
    add(
      "latexmk",
      [
        "-norc",
        "-pdf",
        "-interaction=nonstopmode",
        "-file-line-error",
        "-halt-on-error",
        "-no-shell-escape",
        "./" + basename(file),
      ],
      dirname(file),
    );
  }
  if (["PDF", "TeX", "DOCX", "HTML"].includes(task)) {
    if (!/\.md$/i.test(file)) throw Error("Open a Markdown manuscript");
    add(
      "pandoc",
      [file, "--standalone", "--citeproc", "-o", file.slice(0, -extname(file).length) + "." + task.toLowerCase()],
      dirname(file),
    );
  }
  return steps;
}
export class TaskRunner {
  child?: ChildProcess;
  private cancelled = false;
  stop() {
    this.cancelled = true;
    if (this.child) terminate(this.child);
  }
  async run(steps: ReturnType<typeof commands>, log: (s: string) => void, check = false) {
    if (this.child) throw Error("A task is running");
    this.cancelled = false;
    for (const step of steps) {
      if (this.cancelled) throw Error("Cancelled");
      log("\n$ " + step.cmd + " " + step.args.join(" ") + "\n");
      const code = await new Promise<number | null>((done) => {
        const child = (this.child = spawn(step.cmd, step.args, {
          cwd: step.cwd,
          env: step.env,
          detached: process.platform !== "win32",
          windowsHide: true,
        }));
        child.stdin.end();
        child.stdout.setEncoding("utf8").on("data", log);
        child.stderr.setEncoding("utf8").on("data", log);
        child.on("error", (err) => log(err.message + "\n"));
        child.on("close", done);
      });
      this.child = undefined;
      if (this.cancelled) throw Error("Cancelled");
      if (code !== 0 && !check) throw Error(step.cmd + " exited " + code);
    }
  }
}
