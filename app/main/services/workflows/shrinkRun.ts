/** Runs the variants of shrinkCase on copies under .kkss/shrink, never on the study's own files. */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execFile } from "node:child_process";
import type { Json } from "./contracts";
import { cutMesh } from "./shrinkMesh";
import { failureSignature, shrinkCase, type Attempt, type Removal, type ShrinkOutcome } from "./shrinkCase";

export interface ShrinkRunDeps {
  call(tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  python: string; env: NodeJS.ProcessEnv;
  stopped?(): boolean; progress?(text: string): void;
}

export async function shrinkStudy(deps: ShrinkRunDeps, input: { directory: string; meshPath: string; caseSettings: Json; maxRuns: number; secondsPerRun: number }): Promise<ShrinkOutcome & { directory: string; files: string[] }> {
  const { directory } = input;
  const mesh = await fs.readFile(input.meshPath, "utf8");
  const cut = (dropped: Removal[]) => dropped.reduce<{ text: string; emptied: string[] }>((at, removal) => {
    if ("outputs" in removal) return at;
    const next = cutMesh(at.text, removal);
    return { text: next.text, emptied: [...at.emptied, ...next.emptied] };
  }, { text: mesh, emptied: [] });
  const write = async (name: string, settings: Json, dropped: Removal[]): Promise<{ folder: string; error?: string }> => {
    const folder = path.join(directory, name);
    await fs.rm(folder, { recursive: true, force: true });
    await fs.mkdir(folder, { recursive: true });
    const meshPath = path.join(folder, "mesh.mdpa");
    await fs.writeFile(meshPath, cut(dropped).text);
    try {
      const problemtype = (settings as { problemtypeId?: string }).problemtypeId;
      await deps.call("mesh__case_write_state", { meshPath, state: settings });
      await deps.call("mesh__case_generate", { meshPath, problemtype, state: settings, casePath: path.join(folder, "mesh.kratoscase.json") });
      if (dropped.some(d => "outputs" in d)) {
        const file = path.join(folder, "ProjectParameters.json");
        const parameters = JSON.parse(await fs.readFile(file, "utf8"));
        await fs.writeFile(file, JSON.stringify({ ...parameters, output_processes: {} }, null, 2));
      }
      return { folder };
    } catch (error) { return { folder, error: error instanceof Error ? error.message : String(error) }; }
  };
  const attempt = async (settings: Json, run: number, dropped: Removal[]): Promise<Attempt> => {
    deps.progress?.(`Run ${run} of at most ${input.maxRuns}`);
    const made = await write("trial", settings, dropped);
    // A case the generator refuses is a failure too: its message is what must remain.
    if (made.error) return { failed: true, ...failureSignature(`Error: ${made.error}`) };
    return new Promise(resolve => {
      execFile(deps.python, ["MainKratos.py"], { cwd: made.folder, env: deps.env, timeout: input.secondsPerRun * 1000, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (!error) return resolve({ failed: false, signature: "", message: "" });
        if (error.killed) return resolve({ failed: true, timedOut: true, signature: "timed out", message: "timed out" });
        resolve({ failed: true, ...failureSignature(`${stdout}\n${stderr || error.message}`) });
      });
    });
  };
  const outcome = await shrinkCase(input.caseSettings, attempt, { maxRuns: input.maxRuns, stopped: deps.stopped,
    cut: dropped => { try { return cut(dropped).emptied; } catch { return null; } } });
  const failed = outcome.status !== "does not fail";
  await fs.rm(path.join(directory, "trial"), { recursive: true, force: true });
  if (!failed) return { ...outcome, directory, files: [] };
  const smallest = await write("smallest", outcome.settings, outcome.dropped);
  return { ...outcome, directory: smallest.folder, files: (await fs.readdir(smallest.folder)).sort() };
}

/** The outcome as a person reads it. */
export function describeShrink(outcome: ShrinkOutcome & { directory: string; files: string[] }): string {
  const lines = [outcome.status === "reduced" ? `A smaller case still fails the same way (${outcome.runs} runs).` : outcome.status === "no smaller case" ? `Nothing could be removed (${outcome.runs} runs).` : outcome.reason ?? outcome.status];
  if (outcome.status === "stopped" && outcome.removed.length) lines.push(`Removed so far: ${outcome.removed.length}.`);
  if (outcome.failure) lines.push(`Failure: ${outcome.failure}`);
  if (outcome.removed.length) lines.push("Removed:", ...outcome.removed.map(change => `· ${change}`));
  if (outcome.files.length) lines.push(`Files to share, in ${outcome.directory}: ${outcome.files.join(", ")}. Look through them first.`);
  return lines.join("\n");
}
