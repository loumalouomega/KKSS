/**
 * Electron glue for `kkss --headless study enqueue`. It reads the plan
 * document `study plan` printed, validates it against the live study through
 * `WorkflowService.headlessEnqueueDocument` (self-consistency, `--plan`
 * approval, no drift since the preview), and persists it verbatim through the
 * same `queue.enqueue` the interactive path uses — paused, nothing started.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { app } from "electron";
import { EXIT, EXIT_NAMES, type CliOptions } from "./studyRunCore";
import { buildHeadlessPlanService } from "./headlessService";

export async function runHeadlessEnqueueCli(options: CliOptions, _outDir: string): Promise<number> {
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
  if (!fs.existsSync(path.join(root, ".kkss", "project.json"))) {
    return emit({ version: 1, outcome: "refused", exitCode: EXIT.refused, exitName: EXIT_NAMES[EXIT.refused], project: root, message: "The project folder holds no KKSS project (.kkss/project.json)." }, EXIT.refused);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.resolve(options.documentFile!), "utf8"));
  } catch (error) {
    return emit({ version: 1, outcome: "refused", exitCode: EXIT.refused, exitName: EXIT_NAMES[EXIT.refused], project: root, message: `The plan document could not be read: ${(error as Error).message}` }, EXIT.refused);
  }
  try {
    const workflows = buildHeadlessPlanService(root, {
      settingsFile: options.settings,
      python: options.python,
      userDataDir: app.getPath("userData"),
      outDir: _outDir,
    });
    const result = await workflows.headlessEnqueueDocument(raw, options.plan!);
    return emit({
      version: 1, outcome: "enqueued", exitCode: EXIT.ok, exitName: EXIT_NAMES[EXIT.ok],
      project: root, planRevision: result.planRevision, queuePlanRevision: result.queuePlanRevision,
      tasks: result.tasks.length,
      message: `Persisted ${result.tasks.length} tasks in the paused queue (revision ${result.queuePlanRevision}); nothing was started. Resume with study run --plan ${result.queuePlanRevision}.`,
    }, EXIT.ok);
  } catch (error) {
    return emit({ version: 1, outcome: "refused", exitCode: EXIT.refused, exitName: EXIT_NAMES[EXIT.refused], project: root, message: (error as Error).message }, EXIT.refused);
  }
}
