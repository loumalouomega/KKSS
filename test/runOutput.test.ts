import { describe, it, expect, afterEach } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import {
  appendBoundedTail,
  capUtf8Tail,
  formatCpuSeconds,
  formatRssBytes,
  MAX_RUN_OUTPUT_BYTES,
  parseLatestConvergence,
  parsePsDuration,
  parsePsTree,
  syncQueueProgress,
} from "../app/main/services/workflows/runOutputCore";
import { parseRemoteTailOutput, remoteTailCommand } from "../app/main/services/cloud/providerCore/sshCore";
import { runLocalSh } from "../app/main/services/workflows/mpiRunner";
import { ProgressRegistry } from "../app/main/services/outputCore";
import { ProjectStore } from "../app/main/services/workflows/project";
import { WorkflowService } from "../app/main/services/workflows/service";
import type { Project } from "../app/main/services/workflows/contracts";

const dirs: string[] = [];
async function tmpDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "kkss-run-output-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (dirs.length) {
    await fs.rm(dirs.pop()!, { recursive: true, force: true });
  }
});

describe("runOutputCore", () => {
  it("caps UTF-8 tails at maxBytes without splitting multi-byte characters", () => {
    const emoji = "🔥".repeat(40); // 4 bytes each = 160 bytes
    const buf = Buffer.from(emoji, "utf8");
    const capped = capUtf8Tail(buf, 17); // lands inside a 4-byte character
    expect(capped.truncated).toBe(true);
    expect(capped.text.includes("\uFFFD")).toBe(false);
    expect(Buffer.byteLength(capped.text, "utf8")).toBeLessThanOrEqual(17);

    const merged = appendBoundedTail("abcdef", "ghijkl", 8);
    expect(merged.truncated).toBe(true);
    expect(merged.text).toBe("efghijkl");
  });

  it("parses the latest valid convergence step and tolerates a partial trailing write", () => {
    const jsonl = [
      JSON.stringify({ version: 2, adapter: "kkss.structural-convergence", event: "step", iteration: 1, time: 0.25, converged: true, residual: 0.0042 }),
      JSON.stringify({ version: 2, adapter: "kkss.structural-convergence", event: "step", iteration: 2, time: 0.5, converged: true, residual: 1.25e-7 }),
      JSON.stringify({ version: 2, adapter: "kkss.structural-convergence", event: "end", completed: true }),
      '{"version":2,"adapter":"kkss.structural-convergence","event":"step","iterat',
    ].join("\n");
    const latest = parseLatestConvergence(jsonl);
    expect(latest).toMatchObject({
      step: 2,
      time: 0.5,
      residual: 1.25e-7,
      converged: true,
      label: "step 2, residual 1.25e-7",
    });

    const linear = JSON.stringify({
      version: 2,
      adapter: "kkss.fluid-convergence",
      event: "step",
      iteration: 3,
      time: 0.3,
      converged: null,
    });
    expect(parseLatestConvergence(linear)?.label).toBe("step 3");
    expect(parseLatestConvergence('{"version":2,"adapter":"unknown","event":"step","iteration":1,"time":1,"converged":true}')).toBeUndefined();
  });

  it("parses POSIX ps durations and sums process-tree CPU/RSS only when start time matches", () => {
    expect(parsePsDuration("01:05")).toBe(65);
    expect(parsePsDuration("02:01:05")).toBe(7265);
    expect(parsePsDuration("1-00:00:10")).toBe(86410);
    expect(parsePsDuration("bad")).toBeUndefined();

    const nowMs = 1_700_000_100_000;
    const expectedStartMs = nowMs - 100_000; // started 100s ago
    const psOut = [
      " 1000     1  20480  01:40  00:00:12",
      " 1001  1000 102400  01:38  00:01:30",
      " 1002  1001  51200  01:35  00:00:08",
      " 2000     1  99999  05:00  00:10:00",
    ].join("\n");

    const sampled = parsePsTree(psOut, 1000, expectedStartMs, nowMs);
    expect(sampled).toEqual({
      pid: 1000,
      processCount: 3,
      cpuSeconds: 110,
      rssBytes: (20480 + 102400 + 51200) * 1024,
    });

    // Missing start time or PID reuse (start time differs by >15s) must not be trusted.
    expect(parsePsTree(psOut, 1000, undefined, nowMs)).toBeUndefined();
    expect(parsePsTree(psOut, 1000, expectedStartMs - 60_000, nowMs)).toBeUndefined();
    expect(formatCpuSeconds(110)).toBe("1m 50s");
    expect(formatRssBytes(174080 * 1024)).toBe("170.0 MB");
  });

  it("reads remote stdout.log incrementally by byte offset and caps initial transfers at 100 kB", async () => {
    const dir = await tmpDir();
    const logPath = path.join(dir, "stdout.log");
    const initial = "A".repeat(MAX_RUN_OUTPUT_BYTES + 500) + "END1\n";
    await fs.writeFile(logPath, initial, "utf8");

    const first = await runLocalSh("", remoteTailCommand(logPath, 0, MAX_RUN_OUTPUT_BYTES));
    expect(first.code).toBe(0);
    const parsed1 = parseRemoteTailOutput(first.stdout);
    expect(parsed1).toBeDefined();
    expect(parsed1!.totalBytes).toBe(Buffer.byteLength(initial, "utf8"));
    expect(parsed1!.startOffset).toBe(parsed1!.totalBytes - MAX_RUN_OUTPUT_BYTES);
    expect(parsed1!.chunk.endsWith("END1\n")).toBe(true);

    // Append a small delta and verify only the delta is transferred.
    await fs.appendFile(logPath, "DELTA2\n", "utf8");
    const second = await runLocalSh("", remoteTailCommand(logPath, parsed1!.totalBytes, MAX_RUN_OUTPUT_BYTES));
    expect(second.code).toBe(0);
    const parsed2 = parseRemoteTailOutput(second.stdout);
    expect(parsed2).toBeDefined();
    expect(parsed2!.startOffset).toBe(parsed1!.totalBytes);
    expect(parsed2!.chunk).toBe("DELTA2\n");
  });

  it("mirrors active queue tasks to ProgressRegistry with cancel handler and finishes on every path", () => {
    const registry = new ProgressRegistry();
    const tracked = new Set<string>();
    const cancelled: string[] = [];
    const messages: string[] = [];

    const snap = (tasks: Array<{ id: string; studyId: string; kind: string; state: string; error?: string }>) => ({
      project: {
        studies: [{ id: "s1", name: "Beam" }],
        queue: { tasks },
      },
    });

    syncQueueProgress(registry, tracked, snap([{ id: "t1", studyId: "s1", kind: "solve", state: "running" }]), id => cancelled.push(id), (_l, _s, m) => messages.push(m));
    const running = registry.snapshot();
    expect(running).toHaveLength(1);
    expect(running[0]).toMatchObject({ source: "queue", label: "solve · Beam", state: "running", cancellable: true });

    expect(registry.cancel(running[0].id)).toBe(true);
    expect(cancelled).toEqual(["t1"]);

    // Transition to terminal state finishes the progress item.
    syncQueueProgress(registry, tracked, snap([{ id: "t1", studyId: "s1", kind: "solve", state: "cancelled" }]), id => cancelled.push(id), (_l, _s, m) => messages.push(m));
    expect(registry.snapshot()[0].state).toBe("cancelled");
    expect(tracked.size).toBe(0);

    // Disappeared task (e.g. project switched) also reaches finish.
    syncQueueProgress(registry, tracked, snap([{ id: "t2", studyId: "s1", kind: "solve", state: "running" }]), id => cancelled.push(id));
    expect(registry.activeCount).toBe(1);
    syncQueueProgress(registry, tracked, { project: null }, id => cancelled.push(id));
    expect(registry.activeCount).toBe(0);
    expect(tracked.size).toBe(0);
  });

  it("exposes bounded stdout tail and convergence via app__queue_inspect(tail=true)", async () => {
    const root = await tmpDir();
    const runDir = path.join(root, ".kkss", "runs", "run-1");
    await fs.mkdir(runDir, { recursive: true });
    await fs.writeFile(path.join(runDir, "stdout.log"), "line 1\nline 2\n", "utf8");
    await fs.writeFile(
      path.join(runDir, "kkss-convergence-v2.jsonl"),
      JSON.stringify({ version: 2, adapter: "kkss.structural-convergence", event: "step", iteration: 4, time: 1.0, converged: true, residual: 3.1e-8 }) + "\n",
      "utf8",
    );

    const store = new ProjectStore(root);
    await store.update(project => {
      project.studies.push({
        id: "study-1",
        name: "Beam",
        source: { kind: "project", path: "beam.step", revision: "rev-src" },
        meshing: {},
        caseSettings: null,
        runs: [],
      });
      project.queue = {
        paused: false,
        tasks: [{
          id: "task-solve-1",
          studyId: "study-1",
          runId: "run-1",
          kind: "solve",
          state: "failed",
          dependencies: [],
          args: { runDirectory: ".kkss/runs/run-1" },
          inputRevision: "rev",
          requiredArtifacts: [],
        }],
      };
    });

    const service = new WorkflowService({
      root: () => root,
      activeMesh: () => undefined,
      runtime: { discover: async () => ({ command: "uvx", args: [] }) },
      environment: () => ({ python: "python3", env: {}, extraEnv: {} }),
      open: async () => {},
      changed: () => {},
    });

    const inspectTool = service.tools().find(t => t.name === "app__queue_inspect")!;
    const plain = (await inspectTool.invoke({})) as { tasks: unknown[]; output?: unknown };
    expect(plain.tasks).toHaveLength(1);
    expect(plain.output).toBeUndefined();

    const tailed = (await inspectTool.invoke({ tail: true })) as {
      output?: { taskId: string; stdout: string; convergence?: { label: string }; remote: boolean };
    };
    expect(tailed.output).toMatchObject({
      taskId: "task-solve-1",
      stdout: "line 1\nline 2\n",
      remote: false,
      convergence: { label: "step 4, residual 3.10e-8" },
    });
  });
});
