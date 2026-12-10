/**
 * Optional per-solve run guards, frozen into the plan like the thread count.
 * Pure (Electron-free): validation, wall-clock arithmetic, divergence growth
 * over the versioned convergence stream, and the plateau test over saved
 * monitors. Firing a guard — cooperative stop first, then the existing
 * escalation — lives in `WorkflowService`, never here.
 *
 * A guard that cannot be evaluated never fires: a monitor the solver did not
 * publish is `unavailable`, not proof of anything, and the preview says so
 * before anything runs.
 */
export interface RunGuards {
  wallClockSeconds?: number;
  divergence?: { factor: number; windowSteps: number };
  plateau?: { tolerance: number; windowFrames: number };
}

export type GuardKind = 'wallClock' | 'divergence' | 'plateau';
export interface GuardFire { kind: GuardKind; detail: string }

/** How long a plateau evaluation stays valid before the next one may run. */
export const PLATEAU_EVAL_MIN_MS = 30_000;

/** Validates a tool/headless/CLI-supplied guard spec; absent and "continue"-shaped input never reach here. */
export function parseGuards(raw: unknown): RunGuards {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Guards must be an object with wallClockSeconds, divergence and/or plateau.');
  const g = raw as Record<string, unknown>;
  const out: RunGuards = {};
  if (g.wallClockSeconds !== undefined) {
    if (typeof g.wallClockSeconds !== 'number' || !Number.isFinite(g.wallClockSeconds) || g.wallClockSeconds <= 0)
      throw new Error('wallClockSeconds must be a positive number of seconds.');
    out.wallClockSeconds = g.wallClockSeconds;
  }
  if (g.divergence !== undefined) {
    const d = g.divergence;
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('divergence needs {factor, windowSteps}.');
    const { factor, windowSteps } = d as Record<string, unknown>;
    if (typeof factor !== 'number' || !Number.isFinite(factor) || factor <= 1)
      throw new Error('divergence.factor must be a number greater than 1.');
    if (typeof windowSteps !== 'number' || !Number.isSafeInteger(windowSteps) || windowSteps < 2)
      throw new Error('divergence.windowSteps must be an integer of at least 2.');
    out.divergence = { factor, windowSteps };
  }
  if (g.plateau !== undefined) {
    const p = g.plateau;
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('plateau needs {tolerance, windowFrames}.');
    const { tolerance, windowFrames } = p as Record<string, unknown>;
    if (typeof tolerance !== 'number' || !Number.isFinite(tolerance) || tolerance <= 0)
      throw new Error('plateau.tolerance must be a positive number.');
    if (typeof windowFrames !== 'number' || !Number.isSafeInteger(windowFrames) || windowFrames < 2)
      throw new Error('plateau.windowFrames must be an integer of at least 2.');
    out.plateau = { tolerance, windowFrames };
  }
  if (out.wallClockSeconds === undefined && out.divergence === undefined && out.plateau === undefined)
    throw new Error('Give at least one guard: wallClockSeconds, divergence or plateau.');
  return out;
}

export function wallClockFired(startedAtMs: number, nowMs: number, limitSeconds: number): boolean {
  return nowMs - startedAtMs >= limitSeconds * 1000;
}

export interface GuardSample { iteration: number; residual?: number }

/**
 * Splits samples into monotone-iteration segments: a restart's step counter
 * going backwards starts a new segment (the rule `case_convergence` states),
 * and only the latest segment can fire the watchdog.
 */
export function monitorSegments(samples: GuardSample[]): GuardSample[][] {
  const segments: GuardSample[][] = [];
  for (const sample of samples) {
    const current = segments[segments.length - 1];
    if (!current || sample.iteration < current[current.length - 1].iteration) segments.push([sample]);
    else current.push(sample);
  }
  return segments;
}

/**
 * Divergence watchdog: within the latest segment, the last `windowSteps`
 * finite residuals grow by more than `factor` from first to last. Anything
 * short of that — too few finite samples, a zero start that stays zero —
 * cannot be judged and never fires.
 */
export function divergenceFired(samples: GuardSample[], spec: { factor: number; windowSteps: number }): GuardFire | undefined {
  const segments = monitorSegments(samples);
  const trailing = segments[segments.length - 1] ?? [];
  const finite = trailing.filter(s => typeof s.residual === 'number' && Number.isFinite(s.residual) && s.residual >= 0);
  const window = finite.slice(-spec.windowSteps);
  if (window.length < spec.windowSteps) return undefined;
  const first = window[0].residual!, last = window[window.length - 1].residual!;
  const grew = first === 0 ? last > 0 : last / first > spec.factor;
  if (!grew) return undefined;
  const ratio = first === 0 ? '∞' : `${Number((last / first).toPrecision(4))}×`;
  return { kind: 'divergence', detail: `residual grew ${ratio} (over the ${spec.factor}× limit) across ${spec.windowSteps} steps, step ${window[0].iteration} to step ${window[window.length - 1].iteration}` };
}

/**
 * Plateau stop: every monitor series changed by less than `tolerance`
 * (max minus min over its last `windowFrames` entries) and every series has
 * at least two finite values there. A series with fewer — gaps, a monitor
 * that never produced a value — vetoes the stop: nothing settled can be
 * claimed from missing data.
 */
export function plateauFired(series: (number | null)[][], spec: { tolerance: number; windowFrames: number }): GuardFire | undefined {
  if (!series.length) return undefined;
  for (const values of series) {
    const window = values.slice(-spec.windowFrames).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (window.length < 2) return undefined;
    if (Math.max(...window) - Math.min(...window) >= spec.tolerance) return undefined;
  }
  return { kind: 'plateau', detail: `all ${series.length} saved monitor${series.length === 1 ? '' : 's'} changed by less than ${spec.tolerance} over the last ${spec.windowFrames} frames` };
}
