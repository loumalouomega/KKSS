/** Serialize replacement decisions. A queued request never inherits a changed target. */
export function documentReplacementQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  let active = 0;
  const run = (isCurrent: () => boolean, confirm: () => Promise<boolean>, commit: () => void): Promise<boolean> => {
    active++;
    const next = tail.then(async () => {
      try {
        if (!isCurrent() || !await confirm() || !isCurrent()) return false;
        commit();
        return true;
      } finally {
        active--;
      }
    });
    tail = next.catch(() => {});
    return next;
  };
  run.isRunning = () => active > 0;
  return run;
}
