/** OpenSCAD Customizer ▸ Apply (provider.ts "scadApplyOverrides"). The source file itself is never written. */
import * as fs from "node:fs/promises";
import { parseScadParameters, validateScadOverrides, type ScadValue } from "../../../cad/src/scadParams";
import type { HostToWebview } from "../../../cad/src/protocol";

export interface ScadOverridesDeps {
  write: (modelPath: string, overrides: Record<string, ScadValue>) => Promise<void>;
  set: (overrides: Record<string, ScadValue>) => void;
  /** A Part or an annotation names entity ids, which a changed base shape can renumber. */
  hasEntityIds: () => boolean;
  reload: () => void;
  post: (message: HostToWebview) => void;
}

export async function applyScadOverrides(modelPath: string, asked: Parameters<typeof validateScadOverrides>[1], deps: ScadOverridesDeps): Promise<void> {
  const fail = (what: string, err: unknown): void => deps.post({ type: "error", message: `Could not ${what} Customizer overrides: ${(err as Error).message}` });
  try {
    const { defines, warnings } = validateScadOverrides(parseScadParameters(await fs.readFile(modelPath, "utf8")), asked);
    deps.set(defines);
    try {
      await deps.write(modelPath, defines);
    } catch (err) {
      return fail("save", err);
    }
    deps.post({ type: "scadOverrides", overrides: defines });
    for (const text of warnings) deps.post({ type: "status", text });
    if (deps.hasEntityIds()) {
      deps.post({ type: "status", text: "Customizer overrides changed the base shape — Part and annotation ids may have shifted; check highlights before meshing." });
    }
    deps.reload();
  } catch (err) {
    fail("apply", err);
  }
}
