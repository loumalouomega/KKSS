/**
 * The two settings the cad and mesh MCP children read from their environment
 * rather than from a VS Code configuration, and the arithmetic that turns the
 * stored value into what each server expects.
 *
 * Electron-free (`node:os` only) so `test/chatMcpRouting.test.ts` can pin the
 * mapping without a userData profile. The settings themselves are read in
 * `services/settings/toolServers.ts` (the kratosEnv.ts split), and the values
 * ride `ServerSpec.resolveEnv` so a changed setting reaches the next spawn.
 *
 * Both are the headless twins of a setting the interactive viewers read
 * themselves:
 * - `CAD_PREVIEW_KERNEL_MEMORY_LIMIT_MB` — `cadPreview.kernelMemoryLimitPercent`
 *   as an absolute byte ceiling (cad's own `kernelMemoryLimitMb()` does the same
 *   percentage-of-RAM arithmetic in provider.ts).
 * - `MDPA_PYTHON_COMPANION` — `kratos.pythonCompanionPath`, probed by
 *   `mesh_capabilities` for meshio-companion imports.
 */
import * as os from "node:os";

export const CAD_KERNEL_MEMORY_ENV = "CAD_PREVIEW_KERNEL_MEMORY_LIMIT_MB";
export const CAD_PARALLEL_JOBS_ENV = "CAD_PREVIEW_PARALLEL_JOBS";
export const MDPA_PYTHON_COMPANION_ENV = "MDPA_PYTHON_COMPANION";

/** The percentage setting as megabytes of this machine's RAM; 0 means off. */
export function kernelMemoryLimitMb(percent: unknown, totalBytes: number = os.totalmem()): number {
  if (typeof percent !== "number" || !Number.isFinite(percent) || percent <= 0) return 0;
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) return 0;
  return Math.round((Math.min(90, percent) / 100) * totalBytes / (1024 * 1024));
}

/** The cad child's delta: an empty object when the ceiling is off (cad's own default is 0). */
export function cadKernelMemoryEnv(percent: unknown, totalBytes: number = os.totalmem()): Record<string, string> {
  const mb = kernelMemoryLimitMb(percent, totalBytes);
  return mb > 0 ? { [CAD_KERNEL_MEMORY_ENV]: String(mb) } : {};
}

/** The cad child's parallel-jobs delta: empty for 0 (automatic, cad's default). */
export function cadParallelJobsEnv(jobs: unknown): Record<string, string> {
  if (typeof jobs !== "number" || !Number.isFinite(jobs) || jobs < 1) return {};
  return { [CAD_PARALLEL_JOBS_ENV]: String(Math.min(4, Math.floor(jobs))) };
}

/** The mesh child's delta: an empty object when no companion interpreter is set. */
export function meshCompanionEnv(interpreter: unknown): Record<string, string> {
  const value = typeof interpreter === "string" ? interpreter.trim() : "";
  return value ? { [MDPA_PYTHON_COMPANION_ENV]: value } : {};
}
