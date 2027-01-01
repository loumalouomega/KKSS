/** The Parts panel's "Carry Parts from the previous revision": dialog and kernel around cad's own flow. */
import * as path from "node:path";
import { REVISION_EXTENSIONS, runCarryParts, type CarryPartsHost } from "../../../cad/src/partsRevisionRequest";
import { cadCompute } from "../cadComputeClient";
import { showOpenDialog } from "./dialogs";

export function carryParts(runtimePath: string, requestId: string, host: Omit<CarryPartsHost, "pick" | "compare">): Promise<void> {
  return runCarryParts({
    ...host,
    pick: async () => (await showOpenDialog({
      title: "Choose the previous revision of this file",
      openLabel: "Compare",
      defaultPath: path.dirname(host.modelPath),
      filters: [{ name: "CAD files", extensions: REVISION_EXTENSIONS }],
    }))?.[0],
    compare: (before, after, parts) => cadCompute.comparePartsRevision(runtimePath, before, after, parts),
  }, requestId);
}
