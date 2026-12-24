/** Reads the attached mesh for `app__study_preflight`: MDPA text, or the reason none is available. */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileRevision, fingerprint, resolveReference } from './project';
import { parseMdpaGeometry, runPreflight, shapeFindings, type MdpaGeometry, type PreflightReport } from './preflight';
import { readShapeGeometry, SHAPE_EXTENSIONS } from './meshShapeRead';
import { summarizeRegion } from './regionSummary';
import { missedCopies, plantMistakes } from './plantedMistakes';
import { analysisPool } from './analysisPool';
import type { Study } from './contracts';

export async function readPreflightMesh(meshFile: string | undefined): Promise<{ mdpaText?: string; shapeGeometry?: MdpaGeometry; meshUnavailableReason?: string }> {
  if (!meshFile) return { meshUnavailableReason: 'This study has no attached mesh, so the geometry checks did not run.' };
  const extension = path.extname(meshFile).toLowerCase();
  const name = path.basename(meshFile);
  if (SHAPE_EXTENSIONS.includes(extension)) {
    try {
      return { shapeGeometry: await readShapeGeometry(meshFile), meshUnavailableReason: `${name} is not an MDPA mesh, so only its element shapes were checked; regions, supports and pressure faces need MDPA.` };
    } catch (error) {
      return { meshUnavailableReason: `Cannot check ${name}: ${error instanceof Error ? error.message : String(error)}.` };
    }
  }
  if (extension !== '.mdpa') return { meshUnavailableReason: `${name} is not an MDPA, VTK or STL mesh, so the geometry checks did not run.` };
  const before = await fileRevision(meshFile);
  try {
    const mdpaText = await fs.readFile(meshFile, 'utf8');
    if (await fileRevision(meshFile) !== before) return { meshUnavailableReason: 'The mesh changed while it was read. Try again.' };
    return { mdpaText };
  } catch (error) {
    return { meshUnavailableReason: `Cannot read ${path.basename(meshFile)}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** Nobody previews a sweep or adapted row's mesh, so elements that would make its solve wrong stop it. */
export async function brokenRowMesh(meshFile: string): Promise<string[]> {
  const { mdpaText } = await readPreflightMesh(meshFile);
  const broken = mdpaText === undefined ? [] : shapeFindings(parseMdpaGeometry(mdpaText), false).broken;
  return broken.length ? [`${broken.join(' ')} The solve was not started.`] : [];
}

export async function studyPreflight(root: string, study: Study, read?: Awaited<ReturnType<typeof readPreflightMesh>>): Promise<unknown> {
  if (study.caseSettings === null) throw new Error('This study has no case settings to check.');
  const mesh = read ?? await readPreflightMesh(study.mesh ? resolveReference(root, study.mesh) : undefined);
  const input = { caseSettings: study.caseSettings, ...mesh, ...(study.intent ? { intentParts: study.intent.parts.map(p => p.name) } : {}) };
  // Parsing a large mesh and checking its bodies would freeze the app.
  const report = (mesh.mdpaText?.length ?? 0) > 256 * 1024
    ? JSON.parse(await analysisPool().run('preflight', input, () => runPreflight(input))) as PreflightReport
    : runPreflight(input);
  return { studyId: study.id, name: study.name, settingsRevision: fingerprint(study.caseSettings), ...report };
}

export async function studyPlantedMistakes(root: string, study: Study): Promise<unknown> {
  if (study.caseSettings === null) throw new Error('This study has no case settings to check.');
  const mesh = await readPreflightMesh(study.mesh ? resolveReference(root, study.mesh) : undefined);
  return { studyId: study.id, name: study.name, ...plantMistakes({ caseSettings: study.caseSettings, ...mesh }) };
}

/** The study's case settings with each mistake the pre-solve check misses. */
export async function studyMissedCopies(root: string, study: Study): Promise<ReturnType<typeof missedCopies>> {
  const mesh = await readPreflightMesh(study.mesh ? resolveReference(root, study.mesh) : undefined);
  return missedCopies({ caseSettings: study.caseSettings, ...mesh });
}
export async function studyRegionSummary(root: string, study: Study, region: string): Promise<unknown> {
  const mesh = await readPreflightMesh(study.mesh ? resolveReference(root, study.mesh) : undefined);
  if (mesh.mdpaText === undefined) throw new Error(mesh.meshUnavailableReason);
  return { studyId: study.id, ...summarizeRegion(parseMdpaGeometry(mesh.mdpaText), region) };
}
