/** `app__verification_status`: what has been checked against a known answer. */
import type { AppTool } from "../chat/appTools";
import { CLAIMS } from "../../../../tools/tutorials/evidence.mjs";

export interface VerificationStatus {
  problemtype: string;
  status: "verified" | "partial" | "not-checked";
  checked: { status: string; covers: string; tutorials: string[] }[];
  note: string;
}

export function verificationStatus(problemtype: string): VerificationStatus {
  const claims = CLAIMS.filter(c => c.problemtype === problemtype);
  return {
    problemtype,
    status: claims.some(c => c.status === "verified") ? "verified" : claims.length ? "partial" : "not-checked",
    checked: claims.map(c => ({ status: c.status, covers: c.covers, tutorials: Object.keys(c.evidence) })),
    note: claims.length
      ? "Applies only to the ranges listed. Anything else of this type is not checked."
      : "This type has not been checked against a known answer. Say so before proposing a case.",
  };
}

export function verificationStatusTool(): AppTool {
  return {
    name: "app__verification_status",
    description: "Read-only: whether a simulation type (problemtype id, for example structural) has been checked against a known answer: verified, partial or not-checked, with the range each check covers. Tell the user when a type or range is not checked before proposing a case.",
    inputSchema: { type: "object", additionalProperties: false, required: ["problemtype"], properties: { problemtype: { type: "string" } } },
    invoke: async args => verificationStatus(String(args.problemtype ?? "")),
  };
}
