/**
 * An uncertainty study kept on a study, so run reports can show the chance of
 * exceeding a limit. It is tied to the inputs the study had when recorded: once
 * they change, no number is shown.
 */
import { studyInputFingerprint } from "./project";
import { evaluateUncertaintySensitivity, type UncertaintyOptions } from "./uncertaintySensitivity";
import type { Json, Study } from "./contracts";

export interface StudyUncertainty { input: Json; studyFingerprint: string }

const exceedances = (input: Json) => evaluateUncertaintySensitivity(input as unknown as UncertaintyOptions).analysis.exceedances ?? [];

/** Refuses anything that would give a report no number to show. */
export function recordUncertainty(study: Study, input: unknown): void {
  if (input === null) { delete study.uncertainty; return; }
  const copy = structuredClone(input) as Json;
  if (!exceedances(copy).length) throw new Error("Give at least one limit and successful observations, so there is a chance to report.");
  study.uncertainty = { input: copy, studyFingerprint: studyInputFingerprint(study) };
}

/** The report's lines, or undefined when none apply to the study as it is now. */
export function uncertaintyLines(study: Study): string[] | undefined {
  const kept = study.uncertainty;
  if (!kept || kept.studyFingerprint !== studyInputFingerprint(study)) return undefined;
  try { return exceedances(kept.input).map(e => e.statement); } catch { return undefined; }
}
