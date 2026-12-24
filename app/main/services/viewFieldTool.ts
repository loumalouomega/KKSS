/** `app__view_field`: choose what the focused mesh view colours by. Presentation only. */
import type { AppTool } from "./chat/appTools";

export interface FieldRequest {
  field?: string;
  component?: string | number;
  range?: [number, number] | null;
}

/** Keeps only well-formed arguments; anything else is refused rather than dropped. */
export function parseFieldRequest(args: Record<string, unknown>): FieldRequest {
  const request: FieldRequest = {};
  if (args.field !== undefined) {
    if (typeof args.field !== "string" || !args.field.trim()) throw new Error("field must be a field name.");
    // The viewer lists fields as "NAME (Nodal, scalar)" but takes "Nodal:NAME".
    request.field = args.field.replace(/^(.*?) \((Nodal|Elemental|Conditional), [^)]*\)$/, "$2:$1");
  }
  if (args.component !== undefined) {
    const c = args.component;
    if (!(typeof c === "string" && ["magnitude", "x", "y", "z"].includes(c)) && !(Number.isInteger(c) && (c as number) >= 1)) {
      throw new Error('component must be "magnitude", "x", "y", "z" or a number from 1.');
    }
    request.component = c as string | number;
  }
  if (args.range === null) request.range = null;
  else if (args.range !== undefined) {
    const r = args.range;
    if (!Array.isArray(r) || r.length !== 2 || !r.every((v) => typeof v === "number" && Number.isFinite(v)) || !(r[0] < r[1])) {
      throw new Error("range must be [low, high] with low below high, or null for the automatic range.");
    }
    request.range = [r[0], r[1]];
  }
  return request;
}

export function viewFieldTool(show: (request: FieldRequest) => Promise<Record<string, unknown>>): AppTool {
  return {
    name: "app__view_field",
    description:
      "Choose what the focused mesh view colours by: a field, one component of it and the colour range. All arguments are optional; omit field to keep the shown one, and pass range null for the automatic range. Returns what was shown, or why not with the available fields. Changes only the view, never a document or a result.",
    inputSchema: {
      type: "object",
      properties: {
        field: { type: "string", minLength: 1 },
        component: { description: '"magnitude", "x", "y", "z" or a component number from 1.', anyOf: [{ type: "string", enum: ["magnitude", "x", "y", "z"] }, { type: "integer", minimum: 1 }] },
        range: { anyOf: [{ type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 }, { type: "null" }] },
      },
      additionalProperties: false,
    },
    invoke: async (args) => show(parseFieldRequest(args)),
  };
}
