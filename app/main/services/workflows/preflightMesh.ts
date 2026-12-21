/** Reads the attached mesh for `app__study_preflight`: MDPA text, or the reason none is available. */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileRevision, fingerprint, resolveReference } from './project';
import { runPreflight } from './preflight';
import type { Study } from './contracts';

export async function readPreflightMesh(meshFile: string | undefined): Promise<{ mdpaText?: string; meshUnavailableReason?: string }> {
  if (!meshFile) return { meshUnavailableReason: 'This study has no attached mesh, so the geometry checks did not run.' };
  if (path.extname(meshFile).toLowerCase() !== '.mdpa') return { meshUnavailableReason: `${path.basename(meshFile)} is not an MDPA mesh; the geometry checks need MDPA text.` };
  const before = await fileRevision(meshFile);
  try {
    const mdpaText = await fs.readFile(meshFile, 'utf8');
    if (await fileRevision(meshFile) !== before) return { meshUnavailableReason: 'The mesh changed while it was read. Try again.' };
    return { mdpaText };
  } catch (error) {
    return { meshUnavailableReason: `Cannot read ${path.basename(meshFile)}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function studyPreflight(root: string, study: Study): Promise<unknown> {
  if (study.caseSettings === null) throw new Error('This study has no case settings to check.');
  const mesh = await readPreflightMesh(study.mesh ? resolveReference(root, study.mesh) : undefined);
  return { studyId: study.id, name: study.name, settingsRevision: fingerprint(study.caseSettings), ...runPreflight({ caseSettings: study.caseSettings, ...mesh }) };
}
