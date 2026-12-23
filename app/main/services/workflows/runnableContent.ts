/**
 * What in a received project can run code (roadmap item *See what a received
 * project can run*). The pure half classifies names and reads just enough of a
 * script to say when it loads something else; it never executes anything, and
 * the list says what was found, never that the project is safe.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { readZip } from "./projectArchive";
import type { AppTool } from "../chat/appTools";

export type RunnableKind =
  | "assistant-hooks" | "assistant-mcp" | "problemtype" | "python" | "shell"
  | "notebook" | "build" | "git-config" | "git-hook";

export const STARTED_BY: Record<RunnableKind, string> = {
  "assistant-hooks": "runs around assistant tool calls, only after you choose Trust for the folder",
  "assistant-mcp": "starts a tool server, only after you choose Trust for the folder",
  problemtype: "loaded (sandboxed) as soon as the folder is opened as the project",
  python: "only if you run it, from the Terminal or Studio; a queued study writes its own MainKratos.py",
  shell: "only if you run it, from the Terminal or Studio",
  notebook: "only if you run it in a notebook program",
  build: "by Studio's Configure or Build, or a build you run yourself",
  "git-config": "by Git commands, including KKSS's Git panel once it is enabled for the project",
  "git-hook": "by Git commands, including KKSS's Git panel once it is enabled for the project",
};

export interface RunnableFile {
  path: string;
  kind: RunnableKind;
  startedBy: string;
  /** Loads or launches something else, which this list cannot follow. */
  indirect?: boolean;
}

export interface RunnableReport {
  source: string;
  files: RunnableFile[];
  scanned: number;
  truncated: boolean;
  summary: string;
}

export interface ScanInput {
  /** Relative path with forward slashes. */
  path: string;
  /** Text of the file, only asked for scripts and configuration. */
  text?: () => Promise<string | undefined>;
}

const MAX_FILES = 20_000;
const MAX_READ = 1024 * 1024;

export function classifyRunnable(relative: string): RunnableKind | null {
  const p = relative.replace(/\\/g, "/");
  const name = p.slice(p.lastIndexOf("/") + 1);
  if (/(^|\/)\.kkss\/assistant\/hooks\.json$/.test(p)) return "assistant-hooks";
  if (/(^|\/)\.kkss\/assistant\/mcp\.json$/.test(p)) return "assistant-mcp";
  if (/(^|\/)\.kratos\/problemtypes\/[^/]+\.(js|py)$/.test(p)) return "problemtype";
  if (/(^|\/)\.git\/config$/.test(p)) return "git-config";
  if (/(^|\/)\.git\/hooks\/[^/]+$/.test(p)) return name.endsWith(".sample") ? null : "git-hook";
  if (/\.(py|pyw)$/i.test(name)) return "python";
  if (/\.(sh|bash|bat|cmd|ps1)$/i.test(name)) return "shell";
  if (/\.ipynb$/i.test(name)) return "notebook";
  if (/^(CMakeLists\.txt|Makefile|makefile|GNUmakefile|build\.ninja)$/.test(name) || /\.cmake$/i.test(name)) return "build";
  return null;
}

const INDIRECT = /\b(exec|eval|execfile|__import__|compile)\s*\(|\bimportlib\b|\brunpy\b|\bsubprocess\b|\bos\.(system|popen|exec\w*|spawn\w*)\b|(^|\n)\s*(source|\.)\s+\S|(^|\n)\s*(bash|sh|python3?)\s+\S+\.(sh|py)|\$\(|`/;

/** A .git/config only counts when it names a program. */
const GIT_PROGRAMS = /^\s*(hookspath|fsmonitor|sshcommand|pager|editor|clean|smudge|process|command|external|textconv|helper)\s*=/im;

export async function scanRunnable(inputs: readonly ScanInput[], source: string, truncated = false): Promise<RunnableReport> {
  const files: RunnableFile[] = [];
  const scripts = new Map<string, ScanInput>(inputs.map((i) => [i.path, i]));
  for (const input of inputs) {
    const kind = classifyRunnable(input.path);
    if (!kind) continue;
    const text = input.text ? await input.text() : undefined;
    if (kind === "git-config" && (text === undefined || !GIT_PROGRAMS.test(text))) continue;
    let indirect = false;
    if (kind === "python" || kind === "problemtype" || kind === "shell") {
      indirect = text === undefined || INDIRECT.test(text) || importsSibling(input.path, text, scripts);
    }
    files.push({ path: input.path, kind, startedBy: STARTED_BY[kind], ...(indirect ? { indirect: true } : {}) });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  const summary = files.length
    ? `Found ${files.length} file(s) that can run code among ${inputs.length}. This lists what was found; it does not mean the project is safe.`
    : `Nothing in it runs code (${inputs.length} file(s) looked at). This lists what was found; it does not mean the project is safe.`;
  return { source, files, scanned: inputs.length, truncated, summary };
}

/** `import helper` or `from helper import x` beside a `helper.py` in the project. */
function importsSibling(file: string, text: string, all: Map<string, ScanInput>): boolean {
  if (!/\.pyw?$/i.test(file)) return false;
  const dir = file.includes("/") ? file.slice(0, file.lastIndexOf("/") + 1) : "";
  for (const match of text.matchAll(/^\s*(?:from\s+([A-Za-z_]\w*)|import\s+([A-Za-z_]\w*))/gm)) {
    const module = match[1] ?? match[2];
    if (all.has(`${dir}${module}.py`) || all.has(`${dir}${module}/__init__.py`)) return true;
  }
  return false;
}

export function renderRunnable(report: RunnableReport, limit = 30): string {
  const lines = report.files.slice(0, limit).map((f) => `• ${f.path}: ${f.startedBy}${f.indirect ? " (loads something else, which is not listed)" : ""}`);
  if (report.files.length > limit) lines.push(`… and ${report.files.length - limit} more.`);
  if (report.truncated) lines.push("The folder is too large to list completely.");
  return [report.summary, ...lines].join("\n");
}

async function walk(root: string): Promise<{ inputs: ScanInput[]; truncated: boolean }> {
  const inputs: ScanInput[] = [];
  let truncated = false;
  const read = (full: string) => async (): Promise<string | undefined> => {
    const stat = await fs.stat(full).catch(() => undefined);
    return stat?.isFile() && stat.size <= MAX_READ ? fs.readFile(full, "utf8") : undefined;
  };
  const visit = async (dir: string, rel: string, depth: number): Promise<void> => {
    if (truncated || depth > 12) { truncated = true; return; }
    for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const full = path.join(dir, entry.name);
      const name = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.name === "node_modules") continue;
      if (entry.name === ".git") {
        // Only what Git would act on; never the object store.
        inputs.push({ path: `${name}/config`, text: read(path.join(full, "config")) });
        for (const hook of await fs.readdir(path.join(full, "hooks")).catch(() => [] as string[])) inputs.push({ path: `${name}/hooks/${hook}` });
        continue;
      }
      if (inputs.length >= MAX_FILES) { truncated = true; return; }
      // Symlinks are listed by name and never followed.
      if (entry.isSymbolicLink()) inputs.push({ path: name });
      else if (entry.isDirectory()) await visit(full, name, depth + 1);
      else inputs.push({ path: name, text: read(full) });
    }
  };
  await visit(root, "", 0);
  return { inputs, truncated };
}

/** A project folder, or a project archive made by Export Project Archive. */
export async function scanProjectSource(source: string): Promise<RunnableReport> {
  const stat = await fs.stat(source);
  if (stat.isDirectory()) {
    const { inputs, truncated } = await walk(source);
    return scanRunnable(inputs, source, truncated);
  }
  const zip = readZip(new Uint8Array(await fs.readFile(source)));
  const inputs: ScanInput[] = [...zip.members].filter(([name]) => name.startsWith("files/")).map(([name, data]) => ({
    path: name.slice("files/".length),
    text: async () => (data.byteLength <= MAX_READ ? new TextDecoder().decode(data) : undefined),
  }));
  return scanRunnable(inputs, source);
}

export function runnableContentTool(projectRoot: () => string | undefined): AppTool {
  return {
    name: "app__project_runnable_content",
    description:
      "Read-only list of what in a project folder or exported project archive can run code: assistant hooks and tool servers, project problemtypes, scripts, notebooks, build files and Git settings, each with what starts it. Defaults to the project root. It lists what was found, never that the project is safe, and it cannot trust a folder; only the user can.",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string", minLength: 1, description: "Project folder or .zip archive; defaults to the project root" } },
      additionalProperties: false,
    },
    async invoke(args) {
      const source = typeof args.path === "string" && args.path ? args.path : projectRoot();
      if (!source) throw new Error("Give a folder or archive path, or choose a project folder first.");
      return scanProjectSource(path.resolve(source));
    },
  };
}
