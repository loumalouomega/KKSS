/**
 * Notices a turn that is stuck: the same tool call returning the same result
 * over and over (pure, Electron-free).
 *
 * Only tool calls are judged. A status check repeats on purpose while a job
 * runs, so those never count. The word-level check for repeating text is not
 * done here (see doc/roadmap.md).
 */
import { createHash } from "node:crypto";

/** A call and result seen this many times in one turn stops it. */
export const REPEAT_LIMIT = 3;

/** Waiting on something repeats a call by design. */
const WAITING = /(?:__|_)(?:job_status|job_logs|job_list|case_status|call_status|queue_inspect|messages_tail|run_status|status)$/;

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value as object).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])]));
  }
  return value;
}

function canonicalArgs(argsJson: string): string {
  try {
    return JSON.stringify(canonical(JSON.parse(argsJson)));
  } catch {
    return argsJson;
  }
}

export interface Repeat {
  tool: string;
  count: number;
}

export class RepeatGuard {
  private readonly seen = new Map<string, number>();

  /** Records one finished call; returns the repeat once the limit is reached. */
  record(name: string, argsJson: string, ok: boolean, resultText: string): Repeat | null {
    if (WAITING.test(name)) return null;
    const key = createHash("sha256").update(JSON.stringify([name, canonicalArgs(argsJson), ok, resultText])).digest("hex");
    const count = (this.seen.get(key) ?? 0) + 1;
    this.seen.set(key, count);
    return count >= REPEAT_LIMIT ? { tool: name, count } : null;
  }
}

export function repeatMessage(repeat: Repeat): string {
  return `Stopped: the assistant called ${repeat.tool} with the same arguments ${repeat.count} times and got the same result each time.`;
}
