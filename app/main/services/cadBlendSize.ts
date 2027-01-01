/** "Use <size>" in the Edits history: cad's own search for a fillet or chamfer size that builds, on KKSS's kernel. */
import { answerBlendSize, type BlendSizeDeps } from "../../../cad/src/blendSizeRequest";
import { cadCompute } from "../cadComputeClient";

type OcctSourceFormat = Parameters<typeof cadCompute.findBlendSize>[2];

export function findBlendSize(
  runtimePath: string,
  request: { requestId: string; index: number },
  host: Omit<BlendSizeDeps, "find"> & { readSource(): Promise<{ bytes: Uint8Array; format: string }> },
): Promise<void> {
  return answerBlendSize(request, {
    ...host,
    find: async (ops, index) => {
      const src = await host.readSource();
      return cadCompute.findBlendSize(runtimePath, src.bytes, src.format as OcctSourceFormat, ops, index);
    },
  });
}
