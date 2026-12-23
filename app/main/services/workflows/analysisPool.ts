/**
 * A small worker pool for heavy pure analyses, so they cannot freeze the app.
 * It starts on first use and stops when idle, which also returns the workers'
 * Wasm memory.
 */
import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import type { AppTool } from "../chat/appTools";

export interface AnalysisRequest { name: string; args: Record<string, unknown> }
export type AnalysisReply = { ready: true; kernels: boolean } | { text: string } | { error: string };

interface Job extends AnalysisRequest {
  resolve(text: string): void;
  reject(error: Error): void;
  /** Used only when the pool cannot start at all. */
  inline(): unknown;
}
interface Slot { worker: Worker; ready: boolean; job?: Job }

export interface AnalysisPoolOptions { file?: string; size?: number; idleMs?: number }

export class AnalysisPool {
  private readonly file: string;
  private readonly size: number;
  private readonly idleMs: number;
  private slots: Slot[] = [];
  private queue: Job[] = [];
  private idleTimer?: NodeJS.Timeout;
  private disabled = false;

  constructor(options: AnalysisPoolOptions = {}) {
    this.file = options.file ?? join(__dirname, "workflowAnalysis.worker.js");
    this.size = options.size ?? Math.max(1, Math.min(3, availableParallelism() - 1));
    this.idleMs = options.idleMs ?? 60_000;
  }

  get workers(): number { return this.slots.length; }

  /** The analysis result as JSON text. */
  run(name: string, args: Record<string, unknown>, inline: () => unknown): Promise<string> {
    return new Promise((resolve, reject) => {
      const job: Job = { name, args, inline, resolve, reject };
      if (!this.disabled && this.slots.length === 0 && !existsSync(this.file)) this.disabled = true;
      if (this.disabled) { void runInline(job); return; }
      this.queue.push(job);
      this.pump();
    });
  }

  dispose(): void {
    this.disabled = true;
    clearTimeout(this.idleTimer);
    const jobs = [...this.queue, ...this.slots.flatMap(slot => slot.job ?? [])];
    this.queue = [];
    this.stopWorkers();
    for (const job of jobs) job.reject(new Error("The app is closing; the analysis was stopped."));
  }

  private stopWorkers(): void {
    const slots = this.slots;
    this.slots = [];
    for (const slot of slots) void slot.worker.terminate();
  }

  private pump(): void {
    clearTimeout(this.idleTimer);
    while (this.queue.length > 0) {
      let slot = this.slots.find(candidate => !candidate.job);
      if (!slot && this.slots.length < this.size) slot = this.start();
      if (!slot) return;
      const job = this.queue.shift()!;
      slot.job = job;
      // An idle worker must not keep a headless process alive; a busy one must.
      slot.worker.ref();
      try {
        slot.worker.postMessage({ name: job.name, args: job.args } satisfies AnalysisRequest);
      } catch (error) {
        slot.job = undefined;
        slot.worker.unref();
        job.reject(error instanceof Error ? error : new Error(String(error)));
      }
    }
    if (this.slots.length > 0 && this.slots.every(slot => !slot.job)) {
      this.idleTimer = setTimeout(() => this.stopWorkers(), this.idleMs);
      this.idleTimer.unref();
    }
  }

  private start(): Slot {
    const slot: Slot = { worker: new Worker(this.file), ready: false };
    this.slots.push(slot);
    slot.worker.on("message", (reply: AnalysisReply) => {
      if ("ready" in reply) {
        slot.ready = true;
        if (!reply.kernels) console.warn("Analysis worker: kkss_core.wasm did not load; using the slower TypeScript versions.");
        return;
      }
      const job = slot.job;
      if (!job) return;
      slot.job = undefined;
      slot.worker.unref();
      if ("error" in reply) job.reject(new Error(reply.error));
      else job.resolve(reply.text);
      this.pump();
    });
    slot.worker.on("error", error => this.lost(slot, error));
    slot.worker.on("exit", () => this.lost(slot, new Error("the worker exited")));
    return slot;
  }

  private lost(slot: Slot, error: unknown): void {
    if (!this.slots.includes(slot)) return;
    this.slots = this.slots.filter(other => other !== slot);
    const job = slot.job;
    if (!slot.ready) {
      // The worker never started, so nothing was attempted: inline is safe.
      console.warn("Analysis workers cannot start; analyses run in the main process.", error);
      this.disabled = true;
      const jobs = [...(job ? [job] : []), ...this.queue];
      this.queue = [];
      for (const waiting of jobs) void runInline(waiting);
      return;
    }
    // Never retry inline: an input that exhausted a worker's memory would then
    // take the app down with it.
    job?.reject(new Error(`The analysis worker stopped unexpectedly: ${error instanceof Error ? error.message : String(error)}`));
    this.pump();
  }
}

async function runInline(job: Job): Promise<void> {
  try { job.resolve(JSON.stringify(await job.inline() ?? null)); }
  catch (error) { job.reject(error instanceof Error ? error : new Error(String(error))); }
}

/** Whether a value holds more than `limit` numbers and strings. Stops counting there. */
export function largerThan(value: unknown, limit: number): boolean {
  let count = 0;
  const visit = (item: unknown): boolean => {
    if (item === null || typeof item !== "object") {
      // Long text (a sensor CSV) counts by length, at about ten characters a value.
      count += typeof item === "string" ? 1 + item.length / 10 : 1;
      return count > limit;
    }
    if (Array.isArray(item)) return item.length > limit || item.some(visit);
    for (const key in item) if (visit((item as Record<string, unknown>)[key])) return true;
    return false;
  };
  return visit(value);
}

let shared: AnalysisPool | undefined;
export const analysisPool = (): AnalysisPool => shared ??= new AnalysisPool();
/** Permanent: later calls run inline instead of restarting workers during quit. */
export const disposeAnalysisPool = (): void => analysisPool().dispose();

/** Smaller inputs finish inline within a few frames; see `bench-wasm.mjs --pool`. */
export const POOLED_VALUES = 20_000;

/** Run a tool in the pool when its input is large, or always when size says little about its cost. */
export function pooled(tool: AppTool, when: "large" | "always" = "large", pool = analysisPool): AppTool {
  return {
    ...tool,
    invoke: async args => {
      if (when === "large" && !largerThan(args, POOLED_VALUES)) return tool.invoke(args);
      const text = await pool().run(tool.name, args, () => tool.invoke(args));
      return { content: [{ type: "text", text }] };
    },
  };
}
