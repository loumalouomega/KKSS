import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ net: { fetch: vi.fn() } }));
const { SchedulerRunner, schedulerSubmitCommand, parseSchedulerJobId, schedulerState } =
  await import("../app/main/services/workflows/schedulerRunner");
import type { SshRunner } from "../app/main/services/cloud/providers/ssh";
import type { Task } from "../app/main/services/workflows/contracts";
import type { SchedulerConfig } from "../app/main/services/workflows/schedulerRunner";

const localSh: SshRunner = (_h, command, options = {}) =>
  new Promise((resolve) => {
    const child = spawn("sh", ["-c", command], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    const sink = options.stdoutFile ? fs.createWriteStream(options.stdoutFile) : undefined;
    if (sink) child.stdout.pipe(sink); else child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    if (options.stdinFile) fs.createReadStream(options.stdinFile).pipe(child.stdin); else child.stdin.end();
    child.on("close", (code) => { if (sink) sink.end(() => resolve({ code: code ?? 1, stdout, stderr })); else resolve({ code: code ?? 1, stdout, stderr }); });
  });
const wait = async (f: () => Promise<boolean>) => { for (let i = 0; i < 80; i++) { if (await f()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error("timeout"); };

const task = { id: "t1", studyId: "s1", runId: "r1", kind: "solve" } as unknown as Task;
let remote: string, input: string, local: string, schedDir: string, binDir: string;
let savedPath: string | undefined;

function writeFakeScheduler(): void {
  binDir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-sched-bin-"));
  schedDir = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-sched-state-"));
  fs.mkdirSync(path.join(schedDir, "jobs"), { recursive: true });
  const script = (name: string, body: string) => {
    fs.writeFileSync(path.join(binDir, name), body, { mode: 0o755 });
  };
  script("sbatch", `#!/bin/sh
echo "sbatch $*" >> "$FAKE_SCHED_DIR/calls.log"
if [ "$FAKE_SCHEDD_FAIL" = "1" ]; then echo "sbatch: rejected" >&2; exit 1; fi
if [ "$FAKE_SCHED_GARBAGE" = "1" ]; then echo "nonsense reply"; exit 0; fi
counter_file="$FAKE_SCHED_DIR/counter"
n=$(cat "$counter_file" 2>/dev/null || echo 1000)
n=$((n + 1)); echo "$n" > "$counter_file"
for last; do :; done
setsid sh "$last" >/dev/null 2>&1 &
echo $! > "$FAKE_SCHED_DIR/jobs/$n.pid"
echo RUNNING > "$FAKE_SCHED_DIR/jobs/$n.state"
echo "Submitted batch job $n"
`);
  script("qsub", `#!/bin/sh
echo "qsub $*" >> "$FAKE_SCHED_DIR/calls.log"
if [ "$FAKE_SCHEDD_FAIL" = "1" ]; then echo "qsub: rejected" >&2; exit 1; fi
counter_file="$FAKE_SCHED_DIR/counter"
n=$(cat "$counter_file" 2>/dev/null || echo 2000)
n=$((n + 1)); echo "$n" > "$counter_file"
for last; do :; done
setsid sh "$last" >/dev/null 2>&1 &
echo $! > "$FAKE_SCHED_DIR/jobs/$n.pid"
echo R > "$FAKE_SCHED_DIR/jobs/$n.state"
echo "$n.fakehost"
`);
  script("squeue", `#!/bin/sh
echo "squeue $*" >> "$FAKE_SCHED_DIR/calls.log"
id=""
prev=""
for a in "$@"; do if [ "$prev" = "-j" ]; then id="$a"; fi; prev="$a"; done
if [ -f "$FAKE_SCHED_DIR/jobs/$id.squeue" ]; then cat "$FAKE_SCHED_DIR/jobs/$id.squeue"; elif [ -f "$FAKE_SCHED_DIR/jobs/$id.state" ]; then cat "$FAKE_SCHED_DIR/jobs/$id.state"; fi
`);
  script("sacct", `#!/bin/sh
echo "sacct $*" >> "$FAKE_SCHED_DIR/calls.log"
id=""
prev=""
for a in "$@"; do if [ "$prev" = "-j" ]; then id="$a"; fi; prev="$a"; done
cat "$FAKE_SCHED_DIR/jobs/$id.state" 2>/dev/null
`);
  script("scancel", `#!/bin/sh
echo "scancel $*" >> "$FAKE_SCHED_DIR/calls.log"
for id in "$@"; do
  echo CANCELLED > "$FAKE_SCHED_DIR/jobs/$id.state"
  pid=$(cat "$FAKE_SCHED_DIR/jobs/$id.pid" 2>/dev/null)
  if [ -n "$pid" ]; then kill -TERM -"$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true; fi
done
`);
  script("qstat", `#!/bin/sh
echo "qstat $*" >> "$FAKE_SCHED_DIR/calls.log"
for id; do :; done
state=$(cat "$FAKE_SCHED_DIR/jobs/$id.state" 2>/dev/null)
if [ -n "$state" ]; then echo "    job_state = $state"; fi
`);
  script("qdel", `#!/bin/sh
echo "qdel $*" >> "$FAKE_SCHED_DIR/calls.log"
for id in "$@"; do
  echo K > "$FAKE_SCHED_DIR/jobs/$id.state"
  pid=$(cat "$FAKE_SCHED_DIR/jobs/$id.pid" 2>/dev/null)
  if [ -n "$pid" ]; then kill -TERM -"$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true; fi
done
`);
}

const mk = (argv: string[], config: SchedulerConfig = { kind: "slurm", partition: "debug", account: "sim", walltime: "02:00:00", extraDirectives: "--mem=8G" }) =>
  new SchedulerRunner("h", localSh, config, () => ({ inputDir: input, remoteDir: path.join(remote, "run"), argv, localDir: local, root: local }), (ms) => new Promise((r) => setTimeout(r, ms)));

beforeEach(() => {
  remote = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-sched-remote-"));
  local = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-sched-local-"));
  input = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-sched-input-"));
  fs.writeFileSync(path.join(input, "a.txt"), "x");
  writeFakeScheduler();
  savedPath = process.env.PATH;
  process.env.PATH = `${binDir}:${savedPath ?? ""}`;
  process.env.FAKE_SCHED_DIR = schedDir;
  delete process.env.FAKE_SCHEDD_FAIL;
  delete process.env.FAKE_SCHED_GARBAGE;
});
afterEach(() => {
  process.env.PATH = savedPath;
  delete process.env.FAKE_SCHED_DIR;
  delete process.env.FAKE_SCHEDD_FAIL;
  delete process.env.FAKE_SCHED_GARBAGE;
});

describe("scheduler command builders", () => {
  it("builds quoted slurm/pbs submits with only the set options", () => {
    const slurm = schedulerSubmitCommand("slurm", { kind: "slurm", partition: "debug", account: "sim", walltime: "02:00:00", extraDirectives: "--mem=8G --qos=debug" }, "kkss-runs/s1-r1", "t1");
    expect(slurm).toBe("sbatch --job-name='kkss-t1' --partition='debug' --account='sim' --time='02:00:00' '--mem=8G' '--qos=debug' 'kkss-runs/s1-r1/run.sh'");
    const bare = schedulerSubmitCommand("slurm", { kind: "slurm" }, "d", "t1");
    expect(bare).toBe("sbatch --job-name='kkss-t1' 'd/run.sh'");
    const pbs = schedulerSubmitCommand("pbs", { kind: "pbs", partition: "workq", walltime: "01:00:00" }, "d", "t1");
    expect(pbs).toBe("qsub -N 'kkss-t1' -q 'workq' -l 'walltime=01:00:00' 'd/run.sh'");
    expect(() => schedulerSubmitCommand("slurm", { kind: "slurm" }, "d", "bad'id")).toThrow(/Unsafe/);
  });
  it("parses job ids and maps states (unknown stays unknown)", () => {
    expect(parseSchedulerJobId("slurm", "Submitted batch job 4242\n")).toBe("4242");
    expect(parseSchedulerJobId("slurm", "garbage")).toBeUndefined();
    expect(parseSchedulerJobId("pbs", "4242.fakehost\n")).toBe("4242.fakehost");
    expect(schedulerState("slurm", "PENDING")).toBe("running");
    expect(schedulerState("slurm", "COMPLETED")).toBe("succeeded");
    expect(schedulerState("slurm", "TIMEOUT")).toBe("failed");
    expect(schedulerState("slurm", "CANCELLED")).toBe("cancelled");
    expect(schedulerState("slurm", "WEIRD")).toBeUndefined();
    expect(schedulerState("pbs", "Q")).toBe("running");
    expect(schedulerState("pbs", "C")).toBe("succeeded");
    expect(schedulerState("pbs", "K")).toBe("cancelled");
    expect(schedulerState("pbs", "X")).toBe("failed");
    expect(schedulerState("pbs", "H")).toBeUndefined();
  });
});

describe("SchedulerRunner", () => {
  it("submits via sbatch, captures the job id, and downloads outputs on the terminal receipt", async () => {
    const r = mk(["sh", "-c", "mkdir -p vtk_output && echo field > vtk_output/a.vtk && cat a.txt"]);
    const receipt = await r.dispatch(task, {} as never);
    expect(receipt.state).toBe("running");
    expect(receipt.jobId).toBe("1001");
    expect(fs.readFileSync(path.join(schedDir, "calls.log"), "utf8")).toContain("--partition=debug");
    await wait(async () => (await r.lookup(task, {} as never))?.state === "succeeded");
    const done = (await r.lookup(task, {} as never))!;
    expect(done.artifacts.map((a) => a.reference.path).sort()).toEqual(["stdout.log", "vtk_output/a.vtk"]);
    expect(fs.readFileSync(path.join(local, "vtk_output/a.vtk"), "utf8")).toBe("field\n");
  });
  it("reads queued/failed/unknown scheduler states when no receipt exists yet", async () => {
    const r = mk(["sleep", "30"]);
    const dispatched = await r.dispatch(task, {} as never);
    expect(dispatched.jobId).toBe("1001");
    const runDir = path.join(remote, "run");
    // Job accepted but (simulated) before run.sh writes its receipt: wait
    // for that write, then remove it so only the scheduler can speak.
    await wait(async () => fs.existsSync(path.join(runDir, "receipt.json")));
    fs.rmSync(path.join(runDir, "receipt.json"), { force: true });
    fs.writeFileSync(path.join(schedDir, "jobs/1001.state"), "PENDING");
    const withReceipt = { ...task, receipt: dispatched } as never;
    expect((await r.lookup(withReceipt, {} as never))?.state).toBe("running");
    fs.writeFileSync(path.join(schedDir, "jobs/1001.state"), "WEIRDS");
    expect((await r.lookup(withReceipt, {} as never))?.state).toBe("uncertain");
    fs.writeFileSync(path.join(schedDir, "jobs/1001.state"), "FAILED");
    const failed = (await r.lookup(withReceipt, {} as never))!;
    expect(failed.state).toBe("failed");
    // Cleanup: kill the sleep via the pid the fake sbatch recorded.
    const pid = Number(fs.readFileSync(path.join(schedDir, "jobs/1001.pid"), "utf8"));
    try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }
  });
  it("cancels through scancel and settles on the run.sh trap receipt", async () => {
    const r = mk(["sleep", "30"]);
    const dispatched = await r.dispatch(task, {} as never);
    expect(dispatched.jobId).toBe("1001");
    await wait(async () => (await r.lookup(task, {} as never))?.state === "running");
    const cancelled = await r.cancel({ ...task, receipt: dispatched } as never, {} as never);
    expect(cancelled.state).toBe("cancelled");
    expect(fs.readFileSync(path.join(schedDir, "calls.log"), "utf8")).toContain("scancel 1001");
  });
  it("throws (⇒ uncertain) when submit fails or its reply is unreadable; clean failure before submit", async () => {
    process.env.FAKE_SCHEDD_FAIL = "1";
    await expect(mk(["true"]).dispatch(task, {} as never)).rejects.toThrow(/unknown/);
    delete process.env.FAKE_SCHEDD_FAIL;
    process.env.FAKE_SCHED_GARBAGE = "1";
    await expect(mk(["true"]).dispatch(task, {} as never)).rejects.toThrow(/unknown/);
    delete process.env.FAKE_SCHED_GARBAGE;
    const dropUpload: SshRunner = () => Promise.resolve({ code: 255, stdout: "", stderr: "denied" });
    const broken = new SchedulerRunner("h", dropUpload, { kind: "slurm" }, () => ({ inputDir: input, remoteDir: path.join(remote, "run"), argv: ["true"], localDir: local, root: local }));
    expect((await broken.dispatch(task, {} as never)).state).toBe("failed");
  });
  it("validates the scheduler binary on the host", async () => {
    const taskWithArgs = { ...task, args: {} } as never;
    const errors = await mk(["python3", "x"], { kind: "pbs" }).validate(taskWithArgs, {} as never);
    // qsub fake exists on PATH, so no scheduler error is expected.
    expect(errors.join()).not.toMatch(/qsub/);
    const errorsSlurm = await mk(["python3", "x"]).validate(taskWithArgs, {} as never);
    expect(errorsSlurm.join()).not.toMatch(/sbatch/);
  });
});
