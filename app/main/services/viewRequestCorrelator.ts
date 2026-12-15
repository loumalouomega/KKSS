/**
 * Correlated request/response round-trips to a viewer (roadmap item 36 seam
 * from cadHost): mint a request id, await the reply with a timeout, settle
 * by id, reject everything on dispose. Pure apart from timers — the caller
 * owns the transport (`post`) and the message that carries the reply back.
 * Semantics preserved from cadHost's pendingViewRequests: a settle after
 * timeout finds nothing and reports false; a timeout rejects and forgets;
 * rejectAll clears every timer through the stored reject closures.
 */
export class ViewRequestCorrelator {
  private readonly pending = new Map<string, { resolve: (v: never) => void; reject: (e: Error) => void }>();
  private seq = 0;

  constructor(private readonly prefix: string) {}

  /** The next correlation id (`<prefix>-1`, `<prefix>-2`, …). */
  nextId(): string {
    return `${this.prefix}-${++this.seq}`;
  }

  await<T>(requestId: string, timeoutMs: number | null, timeoutMessage: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = timeoutMs === null
        ? undefined
        : setTimeout(() => {
            this.pending.delete(requestId);
            reject(new Error(timeoutMessage));
          }, timeoutMs);
      this.pending.set(requestId, {
        resolve: (v: never) => { if (timer !== undefined) clearTimeout(timer); resolve(v as T); },
        reject: (e: Error) => { if (timer !== undefined) clearTimeout(timer); reject(e); },
      });
    });
  }

  /** Reject one pending request; false when the id is unknown/expired. */
  reject(requestId: string | undefined, error: Error): boolean {
    if (!requestId) return false;
    const pending = this.pending.get(requestId);
    if (!pending) return false;
    this.pending.delete(requestId);
    pending.reject(error);
    return true;
  }

  /** Settle one pending request; false when the id is unknown/expired. */
  settle(requestId: string | undefined, value: unknown): boolean {
    if (!requestId) return false;
    const pending = this.pending.get(requestId);
    if (!pending) return false;
    this.pending.delete(requestId);
    pending.resolve(value as never);
    return true;
  }

  /** Reject and forget every pending request (document closed/disposed). */
  rejectAll(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  get pendingCount(): number {
    return this.pending.size;
  }
}
