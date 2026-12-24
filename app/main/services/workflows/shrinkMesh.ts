/**
 * Cuts one Part out of MDPA text: its elements, the nodes nothing else uses and
 * everything that pointed at either. Pure. A block it does not know how to
 * filter is refused rather than copied with dangling ids.
 */
export interface DroppedPart { text: string; /** SubModelPart paths with nothing left in them. */ emptied: string[] }

const BEGIN = /^\s*Begin\s+(\S+)(?:\s+(\S+))?/;
const END = /^\s*End\s+(\S+)/;
const KEPT = new Set(["ModelPartData", "Properties", "Table", "SubModelPartData", "SubModelPartTables"]);
const DATA: Record<string, Kind> = { NodalData: "node", ElementalData: "element", ConditionalData: "condition" };
type Kind = "node" | "element" | "condition";

interface Line { text: string; kind?: Kind; id?: number; part?: string; refs?: number[] }

export function dropPart(mdpa: string, part: string): DroppedPart {
  const lines: Line[] = [], stack: string[] = [], seen = new Set<string>();
  let block: string | undefined;
  for (const text of mdpa.split("\n")) {
    const body = text.split("//", 1)[0]!.trim();
    const begin = BEGIN.exec(body), end = END.exec(body);
    const line: Line = { text, ...(stack.length ? { part: stack.join("/") } : {}) };
    if (begin) {
      const [, keyword, name] = begin;
      if (keyword === "SubModelPart") { stack.push(name!); seen.add(stack.join("/")); line.part = stack.join("/"); }
      else block = keyword;
    } else if (end) {
      if (end[1] === "SubModelPart") stack.pop(); else if (end[1] === block) block = undefined;
    } else if (body && block && !KEPT.has(block)) {
      const fields = body.split(/\s+/).map(Number);
      if (block === "Nodes") Object.assign(line, { kind: "node", id: fields[0] });
      else if (block === "Elements" || block === "Conditions") Object.assign(line, { kind: block === "Elements" ? "element" : "condition", id: fields[0], refs: fields.slice(2) });
      else if (DATA[block]) Object.assign(line, { kind: DATA[block], id: Number(body.split(/\s+/, 1)[0]) });
      else if (block === "SubModelPartNodes") Object.assign(line, { kind: "node", id: fields[0] });
      else if (block === "SubModelPartElements") Object.assign(line, { kind: "element", id: fields[0] });
      else if (block === "SubModelPartConditions") Object.assign(line, { kind: "condition", id: fields[0] });
      else throw new Error(`The mesh has a ${block} block, so no Part is cut out of it.`);
    }
    lines.push(line);
  }
  if (!seen.has(part)) throw new Error(`The mesh has no part named "${part}".`);
  const inPart = (p: string | undefined) => p === part || !!p?.startsWith(`${part}/`);
  const gone = new Set(lines.filter(l => l.kind === "element" && inPart(l.part)).map(l => l.id!));
  if (!gone.size) throw new Error(`"${part}" holds no elements.`);
  const elements = lines.filter(l => l.kind === "element" && l.refs && !gone.has(l.id!));
  if (!elements.length) throw new Error(`"${part}" is the whole mesh.`);
  const nodes = new Set(elements.flatMap(l => l.refs!));
  const lost = new Set(lines.filter(l => l.kind === "condition" && l.refs && !l.refs.every(n => nodes.has(n))).map(l => l.id!));
  const keep = (l: Line) => !inPart(l.part) && (l.kind === undefined || (l.kind === "node" ? nodes.has(l.id!) : !(l.kind === "element" ? gone : lost).has(l.id!)));
  const out = lines.filter(keep);
  const filled = new Set(out.flatMap(l => l.part && l.kind ? l.part.split("/").map((_, i, all) => all.slice(0, i + 1).join("/")) : []));
  return { text: out.map(l => l.text).join("\n"), emptied: [...seen].filter(p => !filled.has(p)) };
}
