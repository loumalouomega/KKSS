/**
 * Runs a queued solve as a batch job on the ssh host's scheduler (roadmap
 * item *Scheduler submission on the ssh host*). The upload half is the remote
 * runner's (run.sh + inputs, checksum-verified downloads, the same on-host
 * receipt contract); only launch, polling and cancel go through the
 * scheduler: intent is persisted by the queue before sbatch/qsub runs, the
 * job id is captured from the submit output onto the receipt, state comes
 * from squeue/sacct (or qstat), and an unrecognized scheduler state — or a
 * submit whose outcome cannot be read — is `uncertain`, never retried. The
 * on-host run.sh receipt stays the authority for artifacts and convergence:
 * a scheduler-terminal job with a terminal receipt downloads exactly like a
 * direct remote run; a scheduler-failed job without one is simply failed.
 */
import { aliveCommand, cancelCommand, isSafeToken, readReceiptCommand, shQuote } from '../cloud/providerCore/sshCore';
import type { SshRunner } from '../cloud/providers/ssh';
import type { Receipt, Task, TaskState } from './contracts';
import type { ProjectStore } from './project';
import { fetchRunArtifacts, prepareRemoteRun, RemoteRunner, type RemoteSolveSpec } from './remoteRunner';

export type SchedulerKind = 'slurm' | 'pbs';
export interface SchedulerConfig {
  kind: SchedulerKind;
  partition?: string;
  account?: string;
  walltime?: string;
  /** Extra scheduler arguments as plain text (whitespace-separated; each token is shell-quoted into the submit command). */
  extraDirectives?: string;
}

const TERMINAL: readonly TaskState[] = ['succeeded', 'failed', 'cancelled'];

/** Whitespace-separated directive tokens, each later shell-quoted verbatim. */
export function directiveTokens(extra: string | undefined): string[] {
  return (extra ?? '').trim().split(/\s+/).filter(Boolean);
}

export function schedulerSubmitCommand(kind: SchedulerKind, config: SchedulerConfig, remoteDir: string, requestId: string): string {
  if (!isSafeToken(requestId)) throw new Error(`Unsafe scheduler job name request id: ${requestId}`);
  const jobName = `kkss-${requestId.slice(0, 24)}`;
  const script = `${remoteDir}/run.sh`;
  const extra = directiveTokens(config.extraDirectives).map(shQuote).join(' ');
  if (kind === 'slurm') {
    const parts = [`--job-name=${shQuote(jobName)}`];
    if (config.partition?.trim()) parts.push(`--partition=${shQuote(config.partition.trim())}`);
    if (config.account?.trim()) parts.push(`--account=${shQuote(config.account.trim())}`);
    if (config.walltime?.trim()) parts.push(`--time=${shQuote(config.walltime.trim())}`);
    if (extra) parts.push(extra);
    return `sbatch ${parts.join(' ')} ${shQuote(script)}`;
  }
  const parts = [`-N ${shQuote(jobName)}`];
  if (config.partition?.trim()) parts.push(`-q ${shQuote(config.partition.trim())}`);
  if (config.account?.trim()) parts.push(`-A ${shQuote(config.account.trim())}`);
  if (config.walltime?.trim()) parts.push(`-l ${shQuote(`walltime=${config.walltime.trim()}`)}`);
  if (extra) parts.push(extra);
  return `qsub ${parts.join(' ')} ${shQuote(script)}`;
}

const SCHEDULER_BINARY: Record<SchedulerKind, string> = { slurm: 'sbatch', pbs: 'qsub' };
const SCHEDULER_CANCEL: Record<SchedulerKind, string> = { slurm: 'scancel', pbs: 'qdel' };

/** Extracts the job id from sbatch/qsub stdout; undefined when unreadable. */
export function parseSchedulerJobId(kind: SchedulerKind, stdout: string): string | undefined {
  if (kind === 'slurm') {
    const submitted = /Submitted batch job (\d+)/.exec(stdout);
    if (submitted) return submitted[1];
    const bare = stdout.trim().match(/^\d+$/);
    return bare ? bare[0] : undefined;
  }
  const token = stdout.trim().split(/\s+/)[0];
  return token && /^\d+[\w.-]*$/.test(token) ? token : undefined;
}

/**
 * Maps one scheduler state word onto a queue state; undefined for anything
 * unrecognized (the caller reads that as uncertain, never as a guess).
 * Slurm squeue %T / sacct State words; PBS qstat job_state letters.
 */
export function schedulerState(kind: SchedulerKind, raw: string): TaskState | undefined {
  const s = raw.trim().toUpperCase();
  if (!s) return undefined;
  if (kind === 'slurm') {
    if (['PENDING', 'CONFIGURING', 'RUNNING', 'COMPLETING', 'RESIZING', 'SUSPENDED'].includes(s)) return 'running';
    if (s === 'COMPLETED') return 'succeeded';
    if (s === 'CANCELLED') return 'cancelled';
    if (['FAILED', 'TIMEOUT', 'NODE_FAIL', 'OUT_OF_MEMORY', 'BOOT_FAIL', 'DEADLINE', 'LAUNCH_FAILED', 'PREEMPTED'].includes(s)) return 'failed';
    return undefined;
  }
  // PBS: single-letter job_state (qstat -f).
  if (['Q', 'R', 'E', 'W', 'S', 'T'].includes(s)) return 'running';
  if (s === 'C' || s === 'F') return 'succeeded';
  if (s === 'K') return 'cancelled';
  if (s === 'X') return 'failed';
  return undefined;
}

export function schedulerPollCommands(kind: SchedulerKind, jobId: string): string[] {
  if (kind === 'slurm') {
    return [
      `squeue -h -j ${shQuote(jobId)} -o %T`,
      `sacct -n -X -j ${shQuote(jobId)} -o State`,
    ];
  }
  return [`qstat -f ${shQuote(jobId)} 2>/dev/null | sed -n 's/.*job_state = //p' | head -1`];
}

export function schedulerCancelCommand(kind: SchedulerKind, jobId: string): string {
  return `${SCHEDULER_CANCEL[kind]} ${shQuote(jobId)}`;
}

export class SchedulerRunner extends RemoteRunner {
  constructor(
    host: string,
    ssh: SshRunner,
    private readonly config: SchedulerConfig,
    spec: (task: Task, store: ProjectStore) => RemoteSolveSpec,
    sleep?: (ms: number) => Promise<void>
  ) {
    super(host, ssh, spec, sleep);
  }

  override async validate(task: Task, store: ProjectStore): Promise<string[]> {
    const errors = await super.validate(task, store);
    const probe = await this.ssh(this.host, `command -v ${SCHEDULER_BINARY[this.config.kind]} >/dev/null`).catch(() => undefined);
    if (probe?.code !== 0) {
      errors.push(`Scheduler ${SCHEDULER_BINARY[this.config.kind]} is not available on ${this.host}; solves cannot be submitted as batch jobs there.`);
    }
    return errors;
  }

  override async dispatch(task: Task, store: ProjectStore): Promise<Receipt> {
    const spec = this.spec(task, store);
    const prepared = await prepareRemoteRun(this.ssh, this.host, task, spec, this.base(task));
    if ('state' in prepared) return prepared;
    // Intent is already persisted by the queue. From here a lost reply or an
    // unreadable job id cannot say whether the job was accepted: uncertain.
    const submit = schedulerSubmitCommand(this.config.kind, this.config, spec.remoteDir, task.id);
    const launched = await this.ssh(this.host, submit);
    const jobId = launched.code === 0 ? parseSchedulerJobId(this.config.kind, launched.stdout) : undefined;
    if (!jobId) {
      throw new Error(`Scheduler submit outcome is unknown${launched.code !== 0 ? `: ${launched.stderr.trim()}` : ` (unreadable reply: ${launched.stdout.trim().slice(0, 120)})`}.`);
    }
    return {
      ...this.base(task),
      state: 'running',
      jobId,
      detail: { scheduler: this.config.kind, schedulerJobId: jobId },
      message: `Submitted to ${this.config.kind} on ${this.host} as job ${jobId}; outputs stay on the host.`,
    };
  }

  /** The scheduler's own state word for the job, when it can be read at all. */
  private async schedulerTaskState(jobId: string | undefined): Promise<{ state: TaskState | undefined; raw?: string }> {
    if (!jobId) return { state: undefined };
    for (const command of schedulerPollCommands(this.config.kind, jobId)) {
      const res = await this.ssh(this.host, command).catch(() => undefined);
      const raw = res?.code === 0 ? res.stdout.trim().split(/\s+/).pop() : undefined;
      if (raw) return { state: schedulerState(this.config.kind, raw), raw };
    }
    return { state: undefined };
  }

  override async lookup(task: Task, store: ProjectStore): Promise<Receipt | undefined> {
    const spec = this.spec(task, store);
    const jobId = task.receipt?.jobId;
    const read = await this.ssh(this.host, readReceiptCommand(spec.remoteDir));
    if (read.code === 0) {
      let raw: Record<string, unknown> | undefined;
      try { raw = JSON.parse(read.stdout); } catch { raw = undefined; }
      if (raw && (raw.version !== 1 || raw.requestId !== task.id || raw.ownerId !== task.studyId)) {
        throw new Error('Remote receipt does not match the requested owner and request.');
      }
      if (raw) {
        const states: readonly TaskState[] = ['running', 'succeeded', 'failed', 'cancelled', 'uncertain'];
        const state = states.find(s => s === raw.state) ?? 'uncertain';
        const message = typeof raw.message === 'string' ? raw.message : undefined;
        if (TERMINAL.includes(state)) {
          try {
            const artifacts = await fetchRunArtifacts(this.ssh, this.host, spec, task.runId);
            return { ...this.base(task), state, jobId, artifacts, ...(message ? { message } : {}) };
          } catch (error) {
            return { ...this.base(task), state: 'uncertain', jobId, message: `Remote run finished (${state}) but its outputs could not be fetched: ${error instanceof Error ? error.message : String(error)}` };
          }
        }
        if (state === 'running') {
          const alive = typeof raw.pid === 'number' ? await this.ssh(this.host, aliveCommand(raw.pid)) : undefined;
          if (alive?.code === 0) return { ...this.base(task), state: 'running', jobId, ...(message ? { message } : {}) };
          // The process is gone without a terminal receipt: the scheduler
          // has the last word on how the job ended.
          const sched = await this.schedulerTaskState(jobId);
          if (sched.state === 'failed' || sched.state === 'cancelled') {
            return { ...this.base(task), state: sched.state, jobId, message: `Scheduler reports the job ${sched.raw}; no terminal receipt was written.` };
          }
          if (sched.state === 'succeeded') return this.finishFromScheduler(task, spec, jobId, sched.raw);
          return { ...this.base(task), state: 'uncertain', jobId, message: 'The remote solver process is gone without a terminal receipt and the scheduler state is unreadable.' };
        }
        return { ...this.base(task), state, jobId, ...(message ? { message } : {}) };
      }
    }
    // No readable receipt (yet): the job may still be queued in the batch
    // system, which is a perfectly ordinary running state for the queue.
    const sched = await this.schedulerTaskState(jobId);
    if (sched.state === 'running') {
      return { ...this.base(task), state: 'running', jobId, message: `Queued/running on ${this.config.kind} as job ${jobId}.` };
    }
    if (sched.state === 'failed' || sched.state === 'cancelled') {
      return { ...this.base(task), state: sched.state, jobId, message: `Scheduler reports the job ${sched.raw} before any receipt was written.` };
    }
    if (sched.state === 'succeeded') return this.finishFromScheduler(task, spec, jobId, sched.raw);
    if (jobId) {
      // A submitted job the scheduler has no record of (or a state word we do
      // not recognize) must not poll forever: uncertain, never retried.
      return { ...this.base(task), state: 'uncertain', jobId, message: sched.raw
        ? `Scheduler state ${sched.raw} is not recognized; resolve job ${jobId} on the host.`
        : `Scheduler has no record of job ${jobId} and no receipt was written.` };
    }
    return undefined;
  }

  private async finishFromScheduler(task: Task, spec: RemoteSolveSpec, jobId: string | undefined, raw: string | undefined): Promise<Receipt> {
    try {
      const artifacts = await fetchRunArtifacts(this.ssh, this.host, spec, task.runId);
      return { ...this.base(task), state: 'succeeded', jobId, artifacts, message: `Scheduler reports the job ${raw ?? 'succeeded'}; outputs downloaded (convergence is not established by this).` };
    } catch (error) {
      return { ...this.base(task), state: 'uncertain', jobId, message: `Scheduler reports success but its outputs could not be fetched: ${error instanceof Error ? error.message : String(error)}` };
    }
  }

  override async cancel(task: Task, store: ProjectStore): Promise<Receipt> {
    const jobId = task.receipt?.jobId;
    if (!jobId) return super.cancel(task, store);
    // The marker first: run.sh's TERM trap writes `cancelled` only when the
    // cancel marker exists, `failed` otherwise — and the scheduler signal
    // must not win that race.
    const spec = this.spec(task, store);
    const read = await this.ssh(this.host, readReceiptCommand(spec.remoteDir)).catch(() => undefined);
    const pid = read?.code === 0 ? (() => { try { return JSON.parse(read.stdout).pid; } catch { return undefined; } })() : undefined;
    if (typeof pid === 'number') await this.ssh(this.host, cancelCommand(spec.remoteDir, pid)).catch(() => undefined);
    await this.ssh(this.host, schedulerCancelCommand(this.config.kind, jobId)).catch(() => undefined);
    for (let i = 0; i < 10; i++) {
      const receipt = await this.lookup(task, store).catch(() => undefined);
      if (receipt && TERMINAL.includes(receipt.state)) return receipt;
      await this.sleep(200);
    }
    return { ...this.base(task), state: 'uncertain', jobId, message: 'Cancellation was signalled to the scheduler but the job is not terminal yet.' };
  }
}
