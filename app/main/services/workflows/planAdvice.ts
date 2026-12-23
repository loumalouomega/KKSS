/** What a run plan preview says beyond its tasks: the pre-solve check and the time estimate. */
import * as path from 'node:path';
import type { Json, Study, Run } from './contracts';
import { resolveReference } from './project';
import { mdpaCountsStreaming } from './meshCounts';
import { studyPreflight } from './preflightMesh';
import { preflightLines, type PlanPreflight, type PreflightReport } from './preflight';
import { estimateRunTime, runTimeLine, type RunTimeEstimate } from './runTime';
import { machineKey } from './machineKey';

/** Element count of a mesh reference, from the MDPA text. */
export async function elementCount(root: string, mesh: Study['mesh']): Promise<number | undefined> {
  try {
    const file = resolveReference(root, mesh!);
    if (path.extname(file).toLowerCase() !== '.mdpa') return undefined;
    return (await mdpaCountsStreaming(file))?.elements;
  } catch { return undefined; }
}

/** Advisory only: a failure to check never stops planning. */
async function preflightFor(root: string, study: Study, caseState: Json): Promise<PlanPreflight | undefined> {
  try {
    const report = await studyPreflight(root, { ...study, caseSettings: caseState }) as PreflightReport;
    const of = (severity: string) => report.findings.filter(f => f.severity === severity).map(f => f.message);
    return { status: report.status, blocking: of('blocking'), advisory: of('advisory'), incomplete: report.incomplete.map(i => i.reason) };
  } catch { return undefined; }
}

export async function planAdvice(root: string, runs: readonly Run[], study: Study, caseState: Json, threads: unknown, reuseMesh: boolean): Promise<{ preflight?: PlanPreflight; runtimeEstimate: RunTimeEstimate; before: string[]; after: string }> {
  const preflight = await preflightFor(root, study, caseState);
  const attached = study.mesh ? await elementCount(root, study.mesh) : undefined;
  const runtimeEstimate = estimateRunTime(runs, machineKey(), caseState, attached, typeof threads === 'number' ? threads : 1);
  return {
    ...(preflight ? { preflight } : {}), runtimeEstimate, before: preflightLines(preflight),
    after: runTimeLine(runtimeEstimate) + (reuseMesh ? '' : ' Sized on the mesh attached now; the plan builds a new one.'),
  };
}
