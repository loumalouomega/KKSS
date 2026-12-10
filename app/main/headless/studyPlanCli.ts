/**
 * Electron glue for `kkss --headless study plan`. It builds the lean,
 * MCP-free `WorkflowService` from `headlessService.ts`, asks it for the same
 * preview Home shows, and prints the portable plan document
 * (`studyPlanCore.ts`) without persisting anything. Exit 0 prints the
 * document; exit 4 is a refusal with the reason; exit 3 is bad usage.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { app } from "electron";
import { EXIT, EXIT_NAMES, type CliOptions } from "./studyRunCore";
import { buildHeadlessPlanService } from "./headlessService";
import { parseSweepFile, type PlanDocument } from "./studyPlanCore";

export async function runHeadlessPlanCli(options: CliOptions, _outDir: string): Promise<number> {
  const root = path.resolve(options.project);
  const emit = (document: PlanDocument): number => {
    const text = JSON.stringify(document, null, 2) + "\n";
    process.stdout.write(text);
    if (options.output) {
      try { fs.writeFileSync(options.output, text); }
      catch (error) { console.error(`Could not write ${options.output}: ${(error as Error).message}`); }
    }
    return EXIT.ok;
  };
  const refuse = (message: string): number => {
    const document = { version: 1, outcome: "refused", exitCode: EXIT.refused, exitName: EXIT_NAMES[EXIT.refused], project: root, message } as const;
    const text = JSON.stringify(document, null, 2) + "\n";
    process.stdout.write(text);
    if (options.output) {
      try { fs.writeFileSync(options.output, text); }
      catch (error) { console.error(`Could not write ${options.output}: ${(error as Error).message}`); }
    }
    return EXIT.refused;
  };
  if (!fs.existsSync(path.join(root, ".kkss", "project.json"))) {
    return refuse("The project folder holds no KKSS project (.kkss/project.json).");
  }
  let sweep: ReturnType<typeof parseSweepFile> | undefined;
  if (options.sweepFile) {
    try {
      sweep = parseSweepFile(JSON.parse(fs.readFileSync(path.resolve(options.sweepFile), "utf8")));
    } catch (error) {
      return refuse(`The sweep file could not be read: ${(error as Error).message}`);
    }
  }
  try {
    const workflows = buildHeadlessPlanService(root, {
      settingsFile: options.settings,
      python: options.python,
      userDataDir: app.getPath("userData"),
      outDir: _outDir,
    });
    const document = await workflows.headlessPlanDocument(options.study!, {
      ...(options.staleOnly ? { staleOnly: true as const } : {}),
      ...(options.freshMesh ? { reuseMesh: false } : {}),
      ...(options.onNotConverged ? { onNotConverged: options.onNotConverged } : {}),
      ...(options.guards ? { guards: options.guards } : {}),
      ...(sweep ? { sweep } : {}),
    });
    return emit(document);
  } catch (error) {
    return refuse((error as Error).message);
  }
}
