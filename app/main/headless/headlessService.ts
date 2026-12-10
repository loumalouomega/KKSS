/**
 * The lean `WorkflowService` a headless command runs over: no window, no chat,
 * no stored settings of its own. Plan and enqueue need no MCP servers at all
 * (`buildQueueTasks` makes no MCP calls); `study run` adds the cad/mesh
 * servers in `studyRunCli.ts`. The Kratos runtime settings and the remote host
 * both come from `--settings <state.json>`, read-only.
 */
import { KratosRuntime } from "../services/chat/kratosRuntime";
import { WorkflowService } from "../services/workflows/service";
import { spawnSsh } from "../services/cloud/providers/ssh";
import { environmentFromSettings, loadSettings, remoteFromSettings } from "./studyRunSettings";

export interface HeadlessServiceOptions {
  settingsFile?: string;
  python?: string;
  userDataDir: string;
  outDir: string;
}

export function headlessEnvironment(options: HeadlessServiceOptions) {
  const settings = loadSettings(options.settingsFile);
  return {
    settings,
    environment: environmentFromSettings(settings, { python: options.python }),
    remoteHost: remoteFromSettings(settings),
  };
}

/** A `WorkflowService` over `root` with no MCP servers: enough to plan and enqueue. */
export function buildHeadlessPlanService(root: string, options: HeadlessServiceOptions): WorkflowService {
  const { environment, remoteHost } = headlessEnvironment(options);
  return new WorkflowService({
    root: () => root,
    activeMesh: () => undefined,
    runtime: new KratosRuntime(options.userDataDir),
    environment: () => environment,
    open: async () => undefined,
    changed: () => undefined,
    callMcpTool: async () => { throw new Error("MCP servers do not run for study plan/enqueue."); },
    toolReady: () => false,
    remote: () => (remoteHost ? { host: remoteHost, ssh: spawnSsh } : undefined),
  });
}
