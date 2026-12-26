import * as fs from "node:fs/promises";
import * as path from "node:path";
import { sanitizeMeshRepairOptions } from "../../../cad/src/meshRepairOptions";
import type { WebviewToHost, HostToWebview } from "../../../cad/src/protocol";
import type { MeshParseFormat } from "../../../cad/src/fileRouter";
import type { GltfExternalBuffers } from "../../../cad/src/gltfParser";
import { cadCompute } from "../cadComputeClient";
import { showSaveDialog } from "./dialogs";

type Request = Extract<WebviewToHost, { type: "meshDiagnoseRequest" | "meshRepairRequest" }>;

/** Diagnosis is automatic. Only an explicit repair request can prompt for a new file. */
export async function surfaceRepair(
  msg: Request, source: string, runtime: string,
  read: () => Promise<{ bytes: Uint8Array; format: MeshParseFormat; external?: GltfExternalBuffers }>,
  post: (reply: HostToWebview) => void,
): Promise<void> {
  const { requestId } = msg;
  try {
    const { bytes, format, external } = await read();
    if (msg.type === "meshDiagnoseRequest") {
      const diagnosis = await cadCompute.diagnoseMeshSurface(runtime, bytes, format, external);
      post({ type: "meshDiagnoseResult", requestId, diagnosis });
      return;
    }
    const { dir, name } = path.parse(source);
    const savedTo = await showSaveDialog({
      defaultPath: path.join(dir, name + "-repaired.stl"),
      filters: [{ name: "STL", extensions: ["stl"] }],
    });
    if (!savedTo) return post({ type: "meshRepairCancelled", requestId });
    const { stlBytes, ...report } = await cadCompute.repairMeshSurface(
      runtime, bytes, format, external, sanitizeMeshRepairOptions(msg.options),
    );
    // Exclusive creation protects the input even through aliases and symlinks.
    await fs.writeFile(savedTo, stlBytes, { flag: "wx" });
    post({ type: "meshRepairResult", requestId, result: { ...report, savedTo } });
  } catch (error) {
    const type = msg.type === "meshDiagnoseRequest" ? "meshDiagnoseError" : "meshRepairError";
    post({ type, requestId, message: error instanceof Error ? error.message : String(error) });
  }
}
