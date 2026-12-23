/**
 * Runs the heavy analyses off the main process. Bundled to
 * out/workflowAnalysis.worker.js, beside kkss_core.wasm. Only pure analyses
 * belong here: a worker shares no state with the main process.
 */
import { parentPort } from "node:worker_threads";
import type { AnalysisReply, AnalysisRequest } from "./analysisPool";
import { experimentalAlignmentTool } from "./experimentalAlignment";
import { fatigueTool } from "./fatigue";
import { fieldDifferencesTool } from "./fieldDifferences";
import { scalarProfileKernel } from "./kkssCore";
import { loadResultantsTool } from "./loadResultants";
import { manufacturedSolutionTool } from "./manufacturedSolution";
import { modeTrackingTool } from "./modeTracking";
import { nonmatchingInterfaceTool } from "./nonmatchingInterface";
import { runPreflight, type PreflightInput } from "./preflight";
import { restraintAuditTool } from "./restraintAudit";
import { scalarTransportTool } from "./scalarTransport";
import { uncertaintySensitivityTool } from "./uncertaintySensitivity";
import { wakeStatisticsTool } from "./wakeStatistics";

const tools = [
  uncertaintySensitivityTool(), manufacturedSolutionTool(), fatigueTool(), wakeStatisticsTool(), experimentalAlignmentTool(),
  scalarTransportTool(), loadResultantsTool(), modeTrackingTool(), nonmatchingInterfaceTool(), fieldDifferencesTool(), restraintAuditTool(),
];
const analyses = new Map<string, (args: Record<string, unknown>) => unknown>(tools.map(tool => [tool.name, tool.invoke]));
analyses.set("preflight", args => runPreflight(args as unknown as PreflightInput));

const port = parentPort!;
const send = (reply: AnalysisReply) => port.postMessage(reply);

port.on("message", async ({ name, args }: AnalysisRequest) => {
  try {
    const run = analyses.get(name);
    if (!run) throw new Error(`Unknown analysis: ${name}`);
    send({ text: JSON.stringify(await run(args) ?? null) });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : String(error) });
  }
});

// Loading the kernels here also shows whether they are staged: without them
// every analysis would quietly use its slower TypeScript version.
send({ ready: true, kernels: scalarProfileKernel([0, 1, 0], 1, 3, 0.1, 0.9) !== undefined });
