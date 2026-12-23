/**
 * Notices a turn that is stuck: the same tool call returning the same result
 * over and over (pure, Electron-free).
 *
 * A status check repeats on purpose while a job runs, so those never count.
 * Reply text is judged separately, by words.
 */
import { createHash } from "node:crypto";
import type { ChatEntry } from "./transcript";
import type { TurnResult } from "./providers/types";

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
  if (!repeat.tool) return LOOP_MESSAGE;
  return `Stopped: the assistant called ${repeat.tool} with the same arguments ${repeat.count} times and got the same result each time.`;
}

const WINDOW = 600;
const SHINGLE = 8;
const SHARE = 0.7;
const EVERY = 50;

/** Notices a reply that loops in its own words as it streams. */
export class TextLoopGuard {
  private words: string[] = [];
  private tail = "";
  private readonly seen = new Set<string>();
  /** 1 where the word belongs to a run of words said before. */
  private repeated: number[] = [];
  private checked = 0;

  /** Adds streamed text; true once most of the last words were already said. */
  push(delta: string): boolean {
    const parts = (this.tail + delta).split(/\s+/);
    this.tail = parts.pop() ?? "";
    for (const word of parts) {
      if (!word) continue;
      this.words.push(word.toLowerCase());
      this.repeated.push(0);
      if (this.words.length < SHINGLE) continue;
      const start = this.words.length - SHINGLE;
      const shingle = this.words.slice(start).join(" ");
      if (this.seen.has(shingle)) this.repeated.fill(1, start);
      else this.seen.add(shingle);
    }
    if (this.words.length < WINDOW || this.words.length - this.checked < EVERY) return false;
    this.checked = this.words.length;
    return this.repeated.slice(-WINDOW).reduce((a, b) => a + b, 0) >= SHARE * WINDOW;
  }
}

export const LOOP_NOTE = "\n\n[Your previous reply repeated the same text over and over and was cut off. Answer again, saying each point once.]";
export const LOOP_DISCLOSURE = "_A reply that repeated itself was cut off and asked again._";
export const LOOP_MESSAGE = "Stopped: the reply kept repeating the same text, twice.";

/** The start of a looping reply, enough to see what it was about. */
export const cutLoop = (text: string): string => `${text.split(/\s+/).slice(0, 80).join(" ")} …`;

/** Adapts one provider call: its entries, signal and text listener. */
export type LoopAttempt = (entries: ChatEntry[]) => { entries: ChatEntry[]; signal: AbortSignal; onTextDelta(delta: string): void };

/**
 * Runs one model call, stopping it when its text loops and asking once more
 * with a short note. Null when the second reply loops too.
 */
export async function askUnlessLooping(options: {
  signal: AbortSignal;
  allowRepeats: boolean;
  delta(text: string): void;
  reset(): void;
  ask(call: LoopAttempt): Promise<TurnResult>;
}): Promise<TurnResult | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const loop = new AbortController();
    const words = options.allowRepeats ? null : new TextLoopGuard();
    try {
      const result = await options.ask(entries => {
        const last = entries.map(e => e.kind).lastIndexOf("user");
        return {
          entries: attempt ? entries.map((e, i) => i === last && e.kind === "user" ? { ...e, text: e.text + LOOP_NOTE } : e) : entries,
          signal: AbortSignal.any([options.signal, loop.signal]),
          onTextDelta: text => { options.delta(text); if (words?.push(text)) loop.abort(); },
        };
      });
      return attempt && !result.toolCalls.length ? { ...result, text: `${LOOP_DISCLOSURE}\n\n${result.text}` } : result;
    } catch (error) {
      if (!loop.signal.aborted || options.signal.aborted) throw error;
      if (!attempt) options.reset();
    }
  }
  return null;
}
