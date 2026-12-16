/**
 * The pre-open size guard for CAD-mode files (roadmap item 34's app half):
 * the mesh viewer already opens oversized meshes as a header summary above
 * `kratos.preview.summaryThresholdMb`, but a B-rep tessellation has no
 * summary path — the user learns about the cost only once the kernel is
 * already chewing. So a CAD-routed file over the same threshold asks first.
 *
 * Pure: the caller stats the file and shows the dialog. A threshold of 0
 * means "always open in full" (the summary setting's own rule), and an
 * unmeasurable size never blocks an open.
 */
export function isOversizedOpen(sizeBytes: number, thresholdMb: number): boolean {
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0) return false;
  if (!Number.isFinite(thresholdMb) || thresholdMb <= 0) return false;
  return sizeBytes > thresholdMb * 1024 * 1024;
}

/** Whole megabytes for the dialog text (never a fractional shrug). */
export function sizeMbLabel(sizeBytes: number): number {
  return Math.max(1, Math.round(sizeBytes / (1024 * 1024)));
}
