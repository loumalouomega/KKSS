/**
 * Electron glue for `kkss --headless study replay`. It reads the journal
 * `app__study_journal_export` printed, validates every step against the
 * target project through `WorkflowService.headlessReplayDocument` (a missing
 * or changed source or mesh, an existing study name, a sweep or restart plan
 * and replay into the source project all stop the replay with the step
 * named), copies the source and its sidecars into `.kkss/sources/`, and
 * persists the rebuilt plan in the paused queue — nothing is started.
 * Exit 0 is an enqueued plan; exit 4 names the refused step; exit 3 is bad usage.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { app } from "electron";
import { EXIT, EXIT_NAMES, type CliOptions } from "./studyRunCore";
import { buildHeadlessPlanService } from "./headlessService";

export async function runHeadlessReplayCli(options: CliOptions, _outDir: string): Promise<number> {
  const root = path.resolve(options.project);
  const emit = (report: Record<string, unknown>, code: number): number => {
    const text = JSON.stringify(report, null, 2) + "\n";
    process.stdout.write(text);
    if (options.output) {
      try { fs.writeFileSync(options.output, text); }
      catch (error) { console.error(`Could not write ${options.output}: ${(error as Error).message}`); }
    }
    return code;
  };
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.resolve(options.journalFile!), "utf8"));
  } catch (error) {
    return emit({ version: 1, outcome: "refused", exitCode: EXIT.refused, exitName: EXIT_NAMES[EXIT.refused], project: root, message: `The journal file could not be read: ${(error as Error).message}` }, EXIT.refused);
  }
  try {
    const workflows = buildHeadlessPlanService(root, {
      settingsFile: options.settings,
      python: options.python,
      userDataDir: app.getPath("userData"),
      outDir: _outDir,
    });
    const result = await workflows.headlessReplayDocument(raw, options.name);
    return emit({
      version: 1, outcome: "enqueued", exitCode: EXIT.ok, exitName: EXIT_NAMES[EXIT.ok],
      project: root, studyId: result.studyId, studyName: result.studyName,
      tasks: result.tasks.length, queuePlanRevision: result.queuePlanRevision,
      message: `Replayed "${result.studyName}" with ${result.tasks.length} tasks in the paused queue (revision ${result.queuePlanRevision}); nothing was started. Resume with study run --plan ${result.queuePlanRevision}.`,
    }, EXIT.ok);
  } catch (error) {
    return emit({ version: 1, outcome: "refused", exitCode: EXIT.refused, exitName: EXIT_NAMES[EXIT.refused], project: root, message: (error as Error).message }, EXIT.refused);
  }
}
