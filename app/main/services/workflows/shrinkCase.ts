/**
 * Shrink a failing case: drop Parts, loads, supports, result output, time and halves
 * of Parts one at a time,
 * keeping each removal only if the same failure remains. The result is a small case
 * that still shows the problem. The search itself is pure; running one variant
 * is injected.
 */
import type { Json } from "./contracts";
import type { Cut } from "./shrinkMesh";

/** A removal that is made to the case files rather than to the settings. */
export type Removal = Cut | { outputs: true };

export interface Attempt { failed: boolean; timedOut?: boolean; signature: string; message: string }
export interface ShrinkStep { change: string; kept: boolean; result: "same failure" | "different failure" | "no failure" | "timed out" }
export interface ShrinkOutcome {
  status: "reduced" | "no smaller case" | "does not fail" | "unstable" | "stopped";
  reason?: string; failure?: string;
  removed: string[]; runs: number; steps: ShrinkStep[];
  settings: Json;
  /** What was cut out of the mesh or the case files, in order. */
  dropped: Removal[];
}

const record = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);

/** What makes two failures the same: the solver's message without paths, addresses or numbers. */
export function failureSignature(log: string): { signature: string; message: string } {
  const lines = log.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const first = lines.findIndex(line => /\b(\w*Error|Exception)\b\s*:/.test(line));
  // Kratos prints "Error: ..." and continues the sentence on the next lines, up to the source location.
  const picked = first < 0 ? lines.slice(-1) : lines.slice(first, first + 3).filter((line, i) => i === 0 || !/^(in |at |File |Traceback)/.test(line));
  const message = picked.join(" ").slice(0, 400);
  return { message, signature: message.replace(/(?:[A-Za-z]:)?(?:[\\/][\w.+-]+){2,}/g, "<path>").replace(/0x[0-9a-f]+/gi, "<address>").replace(/\d+(\.\d+)?([eE][+-]?\d+)?/g, "#") };
}

interface Candidate { change: string; settings: Record<string, any>; dropped: Removal[] }

/** The paths the mesh holds nothing in once these parts are cut out, or null when they cannot be. */
export type CutParts = (dropped: Removal[]) => string[] | null;

/** Every single thing that could be dropped. The last Part stays: without it there is no model. */
function candidates(settings: Record<string, any>, dropped: Removal[], cut?: CutParts): Candidate[] {
  const out: Candidate[] = [];
  const isPart = (entry: unknown) => record(entry) && /(^|_)parts$/i.test(String(entry.conditionId));
  const assignments: unknown[] = Array.isArray(settings.assignments) ? settings.assignments : [];
  const parts = [...new Set(assignments.filter(isPart).map(e => String((e as Record<string, unknown>).smpPath)))];
  // Cutting the mesh also takes away what was set on the regions it empties.
  const cutting = (change: string, removal: Removal, part?: string): Candidate | undefined => {
    const next = [...dropped, removal];
    const emptied = cut?.(next);
    if (!emptied) return undefined;
    const gone = (entry: unknown) => record(entry) && (String(entry.smpPath) === part || emptied.includes(String(entry.smpPath)));
    const materials = Array.isArray(settings.materials) ? settings.materials.filter(m => !gone(m)) : settings.materials;
    return { change, dropped: next, settings: { ...settings, assignments: assignments.filter(a => !gone(a)), ...(materials ? { materials } : {}) } };
  };
  const add = (candidate: Candidate | undefined) => { if (candidate) out.push(candidate); };
  if (parts.length > 1) for (const part of parts) add(cutting(`part ${part}`, { part }, part));
  assignments.forEach((entry, index) => {
    if (!record(entry) || isPart(entry)) return;
    out.push({ change: `${entry.conditionId} on ${entry.smpPath}`, dropped, settings: { ...settings, assignments: assignments.filter((_, i) => i !== index) } });
  });
  const problem = settings.values?.problem;
  const end = Number(problem?.endTime), step = Number(problem?.timeStep), start = Number(problem?.startTime ?? 0);
  const half = start + (end - start) / 2;
  if (step > 0 && end > start && half - start >= step) out.push({ change: `end time ${end} → ${half}`, dropped, settings: { ...settings, values: { ...settings.values, problem: { ...problem, endTime: half } } } });
  if (!dropped.some(d => "outputs" in d)) add(cutting("result output", { outputs: true }));
  // Last, as it takes the most runs: halve what is left of each Part.
  for (const part of parts) for (const axis of [0, 1, 2] as const) for (const remove of ["high", "low"] as const)
    add(cutting(`the ${remove} ${"xyz"[axis]} half of ${part}`, { part, half: { axis, remove } }));
  return out;
}

export async function shrinkCase(caseSettings: Json, attempt: (settings: Json, run: number, dropped: Removal[]) => Promise<Attempt>, options: { maxRuns: number; stopped?: () => boolean; cut?: CutParts }): Promise<ShrinkOutcome> {
  if (!record(caseSettings)) throw new Error("This study has no case settings.");
  let settings = structuredClone(caseSettings) as Record<string, any>;
  const steps: ShrinkStep[] = [], removed: string[] = [];
  let runs = 0, dropped: Removal[] = [];
  const run = (s: Record<string, any>, cut = dropped) => attempt(s as Json, ++runs, cut);
  const done = (status: ShrinkOutcome["status"], extra: Partial<ShrinkOutcome> = {}): ShrinkOutcome => ({ status, removed, runs, steps, settings: settings as Json, dropped, ...extra });

  const first = await run(settings);
  if (first.timedOut) return done("does not fail", { reason: "The case did not finish within the time limit, so there is no failure to keep. Raise the limit or shorten the case." });
  if (!first.failed) return done("does not fail", { reason: "The case runs to the end, so there is nothing to shrink." });
  const second = await run(settings);
  if (!second.failed || second.signature !== first.signature) return done("unstable", { failure: first.message, reason: `A second run of the same case ${second.failed ? `failed differently: ${second.message}` : "did not fail"}. It is not reduced.` });

  for (let again = true; again;) {
    again = false;
    const tried = new Set<string>();
    for (;;) {
      const next = candidates(settings, dropped, options.cut).find(c => !tried.has(c.change));
      if (!next) break;
      if (options.stopped?.()) return done("stopped", { failure: first.message, reason: "Stopped on request." });
      if (runs >= options.maxRuns) return done("stopped", { failure: first.message, reason: `The limit of ${options.maxRuns} runs was reached, so the case may still be reducible.` });
      tried.add(next.change);
      const outcome = await run(next.settings, next.dropped);
      const same = outcome.failed && !outcome.timedOut && outcome.signature === first.signature;
      steps.push({ change: next.change, kept: same, result: outcome.timedOut ? "timed out" : !outcome.failed ? "no failure" : same ? "same failure" : "different failure" });
      if (!same) continue;
      settings = next.settings;
      dropped = next.dropped;
      removed.push(next.change);
      again = true;
    }
  }
  return done(removed.length ? "reduced" : "no smaller case", { failure: first.message });
}
