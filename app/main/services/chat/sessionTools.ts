/** Assistant/meta-server tools for the current chat session's own usage and reviewed export record. */
import * as path from "node:path";
import * as fs from "node:fs/promises";
import type { AppTool } from "./appTools";
import { writeFileAtomic } from "../atomicWrite";

export interface SessionToolSource {
  usage(): unknown;
  record(): { record: unknown; digest: string };
}

export function sessionTools(source: SessionToolSource): AppTool[] {
  return [
    {
      name: "app__session_usage",
      description:
        "Read-only: the current conversation's own usage totals. Reports provider-reported token counts and cache share, per-turn latency and tool time summaries, the latest provider-reported quota windows (or an explicit unavailable reason when the provider sent none), and cost marked as an estimate or absent. Models/providers are listed; mixed providers or billing modes disable pricing rather than inventing one.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      invoke: async () => source.usage(),
    },
    {
      name: "app__session_record_export",
      description:
        "Preview, then with apply=true write, a reviewed JSON record of the active conversation: model versions per turn, timing/usage totals, selected-input summaries (hashes/lengths and attachment metadata only), actions and decisions, and the explicit redaction boundary. Message text, tool arguments/results, attachment bytes/names, hook reasons and error prose never enter the record. Without apply=true it only returns the record, its digest and outputPath; with apply=true it requires expectedDigest from that preview and refuses if the record changed.",
      inputSchema: {
        type: "object",
        properties: {
          outputPath: { type: "string", minLength: 1, description: "Destination .json path for the reviewed record." },
          apply: { type: "boolean", description: "Write the record only after a preview; default false previews." },
          expectedDigest: { type: "string", description: "Digest returned by the preview; required with apply=true." },
        },
        required: ["outputPath"],
        additionalProperties: false,
      },
      invoke: async (args) => {
        if (typeof args.outputPath !== "string" || !args.outputPath.trim()) throw new Error("outputPath is required.");
        const outputPath = path.resolve(args.outputPath);
        if (path.extname(outputPath).toLowerCase() !== ".json") throw new Error("The session record export path must end in .json.");
        const { record, digest } = source.record();
        if (args.apply !== true) {
          return {
            written: false, outputPath, digest, record,
            note: "Review this redacted record, then call again with apply: true and this expectedDigest to write it.",
          };
        }
        if (typeof args.expectedDigest !== "string" || args.expectedDigest !== digest) {
          throw new Error("The session record changed since the preview, or expectedDigest did not match; preview again and review the new digest.");
        }
        await fs.mkdir(path.dirname(outputPath), { recursive: true });
        const text = JSON.stringify(record, null, 2) + "\n";
        await writeFileAtomic(outputPath, text);
        return { written: true, outputPath, digest, bytes: Buffer.byteLength(text), record };
      },
    },
  ];
}
