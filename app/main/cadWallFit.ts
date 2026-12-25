// The FE Mesh panel's "Check the layers fit", as provider.ts answers it.
import { cadCompute } from "./cadComputeClient";

type Source = Parameters<typeof cadCompute.checkWallLayers>[1];

const encode = (a: Float32Array): string => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");

export async function answerWallFit(
  msg: { requestId: string; totalHeight: number; stl?: string },
  document: { brep: boolean; read: () => Promise<Source> } | undefined,
  runtimePath: string
) {
  const type = "wallFitResult" as const;
  try {
    if (!document) throw new Error("Unsupported file type.");
    let source: Source;
    if (document.brep) source = await document.read();
    else {
      if (!msg.stl) throw new Error("No mesh geometry available: missing STL data.");
      source = { kind: "stl", bytes: Buffer.from(msg.stl, "base64") };
    }
    const { overlay, ...fit } = await cadCompute.checkWallLayers(runtimePath, source, msg.totalHeight, true);
    const marked = overlay && fit.tooThinShare > 0 ? { positions: encode(overlay.positions), values: encode(overlay.values) } : {};
    return { type, requestId: msg.requestId, fit, ...marked };
  } catch (err) {
    return { type, requestId: msg.requestId, error: (err as Error).message };
  }
}
