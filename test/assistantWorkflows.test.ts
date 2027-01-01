import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import { packTools } from "../app/main/services/workflows/packs";
import { turnChangesTool } from "../app/main/services/chat/turnUndo";
import { verificationStatusTool } from "../app/main/services/workflows/verificationStatus";
import { runnableContentTool } from "../app/main/services/workflows/runnableContent";
import * as path from "node:path";

const stateValues: Record<string, unknown> = {};
let toHostHandler: ((event: any, msg: any) => void) | undefined;

vi.mock("electron", () => ({
  app: { getPath: () => os.tmpdir(), getVersion: () => "2.44.0", on: () => {} },
  ipcMain: {
    handle: () => {},
    on: (channel: string, fn: (event: any, msg: any) => void) => {
      if (channel === "chat:toHost") toHostHandler = fn;
    },
    removeHandler: () => {},
    removeListener: () => {},
  },
}));
vi.mock("../app/main/services/stateStore", () => ({
  stateStore: {
    get: (key: string, fallback?: unknown) => (key in stateValues ? stateValues[key] : fallback),
    update: async (key: string, value: unknown) => {
      if (value === undefined) delete stateValues[key];
      else stateValues[key] = value;
    },
    onDidChange: () => () => {},
    isManaged: () => false,
  },
}));
vi.mock("../app/main/services/chat/secrets", () => ({
  getSecret: () => "sk-test-key",
  hasSecret: () => true,
}));

const { ChatService, SYSTEM_PROMPT } = await import("../app/main/services/chat/chatService");
const { TOOL_ACCESS } = await import("../app/main/services/chat/toolPolicy");
const { WorkflowService } = await import("../app/main/services/workflows/service");
const { AssistantDefsStore } = await import("../app/main/services/chat/assistantDefsStore");
const { studioTools } = await import("../app/main/services/studio/host");
const { hubTools } = await import("../app/main/services/projectHub");
const { outputTools } = await import("../app/main/services/chat/outputTools");
const { analysisTools } = await import("../app/main/services/workflows/analysisTools");
const { optimisedCutTool } = await import("../app/main/services/workflows/optimisedCut");
const { viewFieldTool } = await import("../app/main/services/viewFieldTool");
const { sessionTools } = await import("../app/main/services/chat/sessionTools");
const { tutorialTools } = await import("../app/main/services/liveTutorials");

const root = path.resolve(__dirname, "..");

function readRegistrations(file: string, prefix: string): Set<string> {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  return new Set(
    [...source.matchAll(/(?:server\.)?registerTool\s*\(\s*["']([^"']+)["']/g)].map(
      (m) => `${prefix}__${m[1]}`
    )
  );
}

function makeWorkflows(projectDir?: string) {
  return new WorkflowService({
    root: () => projectDir,
    activeMesh: () => undefined,
    runtime: { discover: async () => ({}) } as never,
    environment: () => ({ python: "python3", env: process.env }),
    open: async () => {},
    changed: () => {},
  });
}

describe("SYSTEM_PROMPT static tool & parameter check", () => {
  it("names only real tools and live parameters from the bundled servers and app tools", () => {
    const cadTools = readRegistrations("cad/src/mcpServer.ts", "cad");
    const meshTools = new Set(["register.ts", "caseRegister.ts"].flatMap((file) => [...readRegistrations(`mesh-host/src/mcp/${file}`, "mesh")]));

    const wf = makeWorkflows();
    const defs = new AssistantDefsStore({
      userDir: os.tmpdir(),
      enabled: () => false,
      trustedProjectFiles: () => ({}),
      onProjectChange: () => {},
    });
    const liveAppTools = new Set(
      [...tutorialTools, ...wf.tools(), optimisedCutTool(() => undefined), viewFieldTool(async () => ({})), ...analysisTools(), ...sessionTools({ usage: () => ({}), record: () => ({ record: {}, digest: "x" }) }), ...defs.tools(), runnableContentTool(() => undefined), verificationStatusTool(), turnChangesTool(() => null), ...packTools(() => undefined, "1.0.0"), ...hubTools(() => undefined), ...studioTools(), ...outputTools()].map((t) => t.name)
    );

    const exactMatches = [...SYSTEM_PROMPT.matchAll(/\b((?:app|cad|mesh|kratos|pdf|mcp)__[a-z0-9_]+)(?![a-z0-9_*])/g)].map(
      (m) => m[1]
    );
    expect(exactMatches.length).toBeGreaterThan(20);
    for (const name of exactMatches) {
      expect(TOOL_ACCESS, `Tool "${name}" in SYSTEM_PROMPT missing from TOOL_ACCESS`).toHaveProperty(name);
      if (name.startsWith("cad__")) expect(cadTools.has(name), `Missing CAD tool ${name}`).toBe(true);
      if (name.startsWith("mesh__")) expect(meshTools.has(name), `Missing mesh tool ${name}`).toBe(true);
      if (name.startsWith("app__")) expect(liveAppTools.has(name), `Missing app tool ${name}`).toBe(true);
    }

    const wildcardMatches = [...SYSTEM_PROMPT.matchAll(/\b((?:app|cad|mesh|kratos|pdf|mcp)__[a-z0-9_]*)\*/g)].map(
      (m) => m[1]
    );
    for (const prefix of wildcardMatches) {
      expect(Object.keys(TOOL_ACCESS).some((k) => k.startsWith(prefix)), `Wildcard ${prefix}* matches no tool`).toBe(true);
    }

    const serviceSrc = fs.readFileSync(path.join(root, "app/main/services/workflows/service.ts"), "utf8");
    const runGuardsSrc = fs.readFileSync(path.join(root, "app/main/services/workflows/runGuards.ts"), "utf8");
    for (const param of ["staleOnly", "continueFrom", "onNotConverged", "guards", "tail", "taskId"]) {
      expect(serviceSrc, `Parameter ${param} missing in workflows/service.ts`).toContain(param);
    }
    for (const guardField of ["wallClockSeconds", "divergence", "windowSteps", "plateau", "windowFrames"]) {
      expect(runGuardsSrc, `Guard field ${guardField} missing in runGuards.ts`).toContain(guardField);
    }
    const cadSrc = fs.readFileSync(path.join(root, "cad/src/mcpServer.ts"), "utf8");
    expect(cadSrc).toContain("dryRun");
    expect(cadSrc).toContain("layers");
  });
});

interface WorkflowCase {
  name: string;
  userPrompt: string;
  setup?: (dir: string, wf: InstanceType<typeof WorkflowService>) => Promise<void>;
  calls: Array<{ tool: string; args: Record<string, unknown>; decision?: "allow" | "deny" | "validate" }>;
  verify: (dir: string, results: Array<{ ok: boolean; text: string }>, wf: InstanceType<typeof WorkflowService>) => Promise<void>;
}

describe("assistant workflow regression suite", () => {
  let tmp: string;
  let chatsDir: string;
  let projectDir: string;

  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kkss-wf-reg-")));
    chatsDir = path.join(tmp, "chats");
    projectDir = path.join(tmp, "project");
    fs.mkdirSync(chatsDir, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    for (const k of Object.keys(stateValues)) delete stateValues[k];
    stateValues.llmProvider = "anthropic";
    stateValues.llmToolApproval = "askOnWrite";
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  async function runCase(tc: WorkflowCase) {
    const wf = makeWorkflows(projectDir);
    if (tc.setup) await tc.setup(projectDir, wf);

    const appTools = new Map(wf.tools().map((t) => [t.name, t]));
    const toolDefs = wf.tools().map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
    toolDefs.push({
      name: "cad__apply_edit_ops",
      description: "Apply edit ops",
      inputSchema: { type: "object", properties: { path: { type: "string" }, ops: { type: "array" }, dryRun: { type: "boolean" } } },
    });

    const mcp = {
      chatTools: () => toolDefs,
      toolName: (s: string, t: string) => `${s}__${t}`,
      callTool: async (name: string, argsJson: string) => {
        const parsed = argsJson ? JSON.parse(argsJson) : {};
        if (name === "cad__apply_edit_ops") {
          return { ok: true, text: JSON.stringify({ dryRun: parsed.dryRun === true, valid: true }) };
        }
        const tool = appTools.get(name);
        if (!tool) return { ok: false, text: `Unknown tool: ${name}` };
        try {
          const out = await tool.invoke(parsed);
          return { ok: true, text: JSON.stringify(out) };
        } catch (err) {
          return { ok: false, text: err instanceof Error ? err.message : String(err) };
        }
      },
    };

    const messages: any[] = [];
    let step = 0;
    const provider = {
      streamTurn: async () => {
        const c = tc.calls[step++];
        if (!c) return { text: "Done.", toolCalls: [] };
        return {
          text: "",
          toolCalls: [{ id: `call-${step}`, name: c.tool, argsJson: JSON.stringify(c.args) }],
        };
      },
    };

    const hub = {
      ensureStarted: () => mcp,
      manager: () => mcp,
      statuses: () => [],
      onStatus: () => undefined,
      offStatus: () => undefined,
      dispose: () => undefined,
    };

    const service = new ChatService({
      chatsDir,
      hub: hub as never,
      currentFiles: () => ({ cad: [], mesh: [], projectRoot: projectDir }),
      openSettings: () => undefined,
      onHide: () => undefined,
      provider: () => provider as never,
    });
    let contents: any;
    const post = (msg: any) => toHostHandler?.({ sender: contents }, msg);
    contents = {
      isDestroyed: () => false,
      send: (_ch: string, msg: any) => {
        messages.push(msg);
        if (msg.type === "approvalRequest") {
          const idx = Math.max(0, step - 1);
          const decision = tc.calls[idx]?.decision ?? "allow";
          const callId = msg.pending.callId;
          if (decision === "validate") {
            post({ type: "dryRunTool", callId });
            setTimeout(() => post({ type: "approveTool", callId, decision: "deny" }), 15);
          } else {
            post({ type: "approveTool", callId, decision });
          }
        }
      },
    };
    service.attach(contents);

    post({ type: "chatReady" });
    post({ type: "send", text: tc.userPrompt });
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const busyMsgs = messages.filter((m) => m.type === "busy");
      const lastBusy = busyMsgs[busyMsgs.length - 1];
      if (step > tc.calls.length && lastBusy?.busy === false) break;
      await new Promise((r) => setTimeout(r, 15));
    }
    service.flushSync();

    const toolResults = messages
      .filter((m) => m.type === "entry" && m.entry.kind === "toolResult")
      .map((m) => ({ ok: m.entry.ok as boolean, text: m.entry.preview as string }));
    await tc.verify(projectDir, toolResults, wf);
  }

    const cases: WorkflowCase[] = [
    {
      name: "create a study and attach a mesh",
      userPrompt: "Create a study and attach bracket.mdpa",
      setup: async (dir) => {
        fs.writeFileSync(path.join(dir, "bracket.step"), "STEP");
        fs.writeFileSync(path.join(dir, "bracket.mdpa"), "Begin Nodes\n1 0 0 0\nEnd Nodes\n");
      },
      calls: [
        { tool: "app__study_create", args: { name: "Bracket", get source() { return path.join(projectDir, "bracket.step"); } } },
        { tool: "app__study_list", args: {} },
      ],
      verify: async (dir, results, wf) => {
        expect(results).toHaveLength(2);
        expect(results.every((r) => r.ok)).toBe(true);
        const proj = JSON.parse(fs.readFileSync(path.join(dir, ".kkss", "project.json"), "utf8"));
        expect(proj.studies).toHaveLength(1);
        await wf.tools().find((t) => t.name === "app__study_attach_mesh")!.invoke({
          studyId: proj.studies[0].id,
          meshPath: path.join(dir, "bracket.mdpa"),
        });
        const updated = JSON.parse(fs.readFileSync(path.join(dir, ".kkss", "project.json"), "utf8"));
        expect(updated.studies[0].mesh.path).toBe("bracket.mdpa");
      },
    },
    {
      name: "plan and enqueue a paused solve",
      userPrompt: "Preview and enqueue a plan",
      setup: async (dir, wf) => {
        fs.writeFileSync(path.join(dir, "bracket.step"), "STEP");
        fs.writeFileSync(path.join(dir, "bracket.mdpa"), "Begin Nodes\n1 0 0 0\nEnd Nodes\n");
        const created = await wf.tools().find((t) => t.name === "app__study_create")!.invoke({ name: "S1", source: path.join(dir, "bracket.step") }) as { id: string };
        await wf.tools().find((t) => t.name === "app__study_attach_mesh")!.invoke({ studyId: created.id, meshPath: path.join(dir, "bracket.mdpa") });
        stateValues.__studyId = created.id;
      },
      calls: [{ tool: "app__queue_plan_preview", args: { get studyId() { return String(stateValues.__studyId); }, reuseMesh: true } }],
      verify: async (_dir, results) => {
        expect(results[0].ok, results[0].text).toBe(true);
        expect(results[0].text).toContain('"tasks"');
      },
    },
    {
      name: "review and summarize a terminal run",
      userPrompt: "Review and summarize run-1",
      setup: async (dir) => {
        fs.mkdirSync(path.join(dir, ".kkss", "runs", "run-1"), { recursive: true });
        fs.writeFileSync(path.join(dir, "bracket.step"), "STEP");
        fs.writeFileSync(path.join(dir, "bracket.mdpa"), "Begin Nodes\n1 0 0 0\nEnd Nodes\n");
        const proj = {
          version: 1,
          id: "proj-1",
          revision: 1,
          activeStudyId: "study-1",
          studies: [{
            id: "study-1",
            name: "Bracket",
            source: { kind: "project", path: "bracket.step", revision: "r1" },
            mesh: { kind: "project", path: "bracket.mdpa", revision: "m1" },
            meshing: {},
            caseSettings: { problemtypeId: "structural" },
            runs: [{
              id: "run-1",
              studyId: "study-1",
              directory: ".kkss/runs/run-1",
              state: "succeeded",
              sourceRevision: "r1",
              meshRevision: "m1",
              settings: { problemtypeId: "structural" },
              artifacts: [],
            }],
          }],
          queue: { tasks: [], paused: true },
        };
        fs.writeFileSync(path.join(dir, ".kkss", "project.json"), JSON.stringify(proj));
      },
      calls: [
        { tool: "app__run_review", args: { studyId: "study-1", runId: "run-1" } },
        { tool: "app__run_summary", args: { studyId: "study-1", runId: "run-1" } },
      ],
      verify: async (_dir, results) => {
        expect(results).toHaveLength(2);
        expect(results[0].ok, results[0].text).toBe(true);
        expect(results[1].ok, results[1].text).toBe(true);
        expect(results[1].text).toContain("Convergence: not established");
      },
    },
    {
      name: "goal-seek and project archive",
      userPrompt: "Run goal-seek and pack project",
      setup: async (dir, wf) => {
        fs.writeFileSync(path.join(dir, "bracket.step"), "STEP");
        await wf.tools().find((t) => t.name === "app__study_create")!.invoke({ name: "S1", source: path.join(dir, "bracket.step") });
      },
      calls: [
        {
          tool: "app__goal_seek_next",
          args: {
            target: 10,
            start: 1,
            lower: 0.1,
            upper: 100,
            relTolerance: 0.01,
            maxStep: 10,
            initialStep: 1,
            maxSolves: 10,
            iterates: [
              { x: 1, y: 5, state: "succeeded", converged: true },
              { x: 2, y: 8, state: "succeeded", converged: true },
            ],
          },
        },
        { tool: "app__project_pack", args: { get outputPath() { return path.join(projectDir, "archive.kkss.zip"); } } },
      ],
      verify: async (dir, results) => {
        expect(results).toHaveLength(2);
        expect(results[0].ok, results[0].text).toBe(true);
        expect(results[1].ok, results[1].text).toBe(true);
        expect(fs.existsSync(path.join(dir, "archive.kkss.zip"))).toBe(true);
      },
    },
    {
      name: "dry-run validation and user denial",
      userPrompt: "Edit model and create a study",
      calls: [
        { tool: "cad__apply_edit_ops", args: { path: "bracket.step", ops: [] }, decision: "validate" },
        { tool: "app__study_create", args: { name: "Denied", source: "bracket.step" }, decision: "deny" },
      ],
      verify: async (dir, results) => {
        expect(results).toHaveLength(2);
        expect(results[0].ok).toBe(false);
        expect(results[1].ok).toBe(false);
        expect(fs.existsSync(path.join(dir, ".kkss", "project.json"))).toBe(false);
      },
    },
  ];

  for (const tc of cases) {
    it(tc.name, async () => {
      await runCase(tc);
    });
  }
});
