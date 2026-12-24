/**
 * Safe mode's bookkeeping (pure, injected fs). A start counts as failed until
 * the shell page reports in; after two failures in a row, safe mode is offered.
 */
export const SAFE_MODE_FLAG = "--safe-mode";
export const FAILED_STARTS_BEFORE_OFFER = 2;

export function isSafeModeArgv(argv: readonly string[]): boolean {
  return argv.includes(SAFE_MODE_FLAG);
}

export interface StartRecordIo {
  read(): string | undefined;
  write(text: string): void;
}

/** Failed starts recorded so far; a damaged or missing file is none. */
export function failedStarts(io: StartRecordIo): number {
  try {
    const value = JSON.parse(io.read() ?? "{}") as { failed?: unknown };
    return typeof value.failed === "number" && Number.isInteger(value.failed) && value.failed > 0 ? value.failed : 0;
  } catch {
    return 0;
  }
}

/** Called before anything that could break: this start fails unless proven otherwise. */
export function beginStart(io: StartRecordIo): number {
  const failed = failedStarts(io);
  try {
    io.write(JSON.stringify({ failed: failed + 1 }));
  } catch {
    /* A read-only profile must not stop the app from starting. */
  }
  return failed;
}

export function markStarted(io: StartRecordIo): void {
  try {
    io.write(JSON.stringify({ failed: 0 }));
  } catch {
    /* as above */
  }
}
