/**
 * Cuts one Part, or half of one, out of MDPA text: the elements, the nodes
 * nothing else uses and everything that pointed at either. Pure. A block it does
 * not know how to filter is refused rather than copied with dangling ids.
 */
export interface DroppedPart { text: string; /** SubModelPart paths with nothing left in them. */ emptied: string[] }

const BEGIN = /^\s*Begin\s+(\S+)(?:\s+(\S+))?/;
const END = /^\s*End\s+(\S+)/;
const KEPT = new Set(["ModelPartData", "Properties", "Table", "SubModelPartData", "SubModelPartTables"]);
const DATA: Record<string, Kind> = { NodalData: "node", ElementalData: "element", ConditionalData: "condition" };
const LISTS: Record<string, Kind> = { SubModelPartNodes: "node", SubModelPartElements: "element", SubModelPartConditions: "condition", SubModelPartGeometries: "geometry", SubModelPartConstraints: "constraint" };
type Kind = "node" | "element" | "condition" | "geometry" | "constraint";

/** What to cut: a whole Part, or the half of its elements on one side of its middle along one axis. */
export interface Cut { part: string; half?: { axis: 0 | 1 | 2; remove: "low" | "high" } }

interface Line { text: string; kind?: Kind; id?: number; part?: string; refs?: number[] }

export function dropPart(mdpa: string, part: string): DroppedPart {
  return cutMesh(mdpa, { part });
}

export function cutMesh(mdpa: string, cut: Cut): DroppedPart {
  const { part, half } = cut;
  const coords = new Map<number, number[]>();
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
      if (block === "Nodes") { Object.assign(line, { kind: "node", id: fields[0] }); coords.set(fields[0]!, fields.slice(1, 4)); }
      else if (block === "Elements" || block === "Conditions") Object.assign(line, { kind: block === "Elements" ? "element" : "condition", id: fields[0], refs: fields.slice(2) });
      else if (block === "Geometries") Object.assign(line, { kind: "geometry", id: fields[0], refs: fields.slice(1) });
      else if (block === "Constraints") {
        // id constant [weights] nodes…
        const row = /^(\d+)\s+\S+\s+\[[^\]]*\]\s+([\d\s]+)$/.exec(body);
        if (!row) throw new Error("The mesh has a constraint row that cannot be read, so nothing is cut out of it.");
        Object.assign(line, { kind: "constraint", id: Number(row[1]), refs: row[2]!.trim().split(/\s+/).map(Number) });
      }
      else if (DATA[block]) Object.assign(line, { kind: DATA[block], id: Number(body.split(/\s+/, 1)[0]) });
      else if (LISTS[block]) Object.assign(line, { kind: LISTS[block], id: fields[0] });
      else throw new Error(`The mesh has a ${block} block, so nothing is cut out of it.`);
    }
    lines.push(line);
  }
  if (!seen.has(part)) throw new Error(`The mesh has no part named "${part}".`);
  const inPart = (p: string | undefined) => p === part || !!p?.startsWith(`${part}/`);
  const own = new Set(lines.filter(l => l.kind === "element" && inPart(l.part)).map(l => l.id!));
  if (!own.size) throw new Error(`"${part}" holds no elements.`);
  let gone = own;
  if (half) {
    const at = new Map(lines.filter(l => l.kind === "element" && l.refs && own.has(l.id!))
      .map(l => [l.id!, l.refs!.reduce((sum, n) => sum + (coords.get(n)?.[half.axis] ?? 0), 0) / l.refs!.length]));
    const values = [...at.values()];
    const middle = (Math.min(...values) + Math.max(...values)) / 2;
    gone = new Set([...at].filter(([, x]) => half.remove === "low" ? x < middle : x > middle).map(([id]) => id));
    if (!gone.size || gone.size === at.size) throw new Error(`"${part}" cannot be halved that way.`);
  }
  const elements = lines.filter(l => l.kind === "element" && l.refs && !gone.has(l.id!));
  if (!elements.length) throw new Error(`"${part}" is the whole mesh.`);
  const nodes = new Set(elements.flatMap(l => l.refs!));
  const lost = (kind: Kind) => new Set(lines.filter(l => l.kind === kind && l.refs && !l.refs.every(n => nodes.has(n))).map(l => l.id!));
  const removed: Record<Exclude<Kind, "node">, Set<number>> = { element: gone, condition: lost("condition"), geometry: lost("geometry"), constraint: lost("constraint") };
  const keep = (l: Line) => (half !== undefined || !inPart(l.part)) && (l.kind === undefined || (l.kind === "node" ? nodes.has(l.id!) : !removed[l.kind].has(l.id!)));
  const out = lines.filter(keep);
  const filled = new Set(out.flatMap(l => l.part && l.kind ? l.part.split("/").map((_, i, all) => all.slice(0, i + 1).join("/")) : []));
  return { text: out.map(l => l.text).join("\n"), emptied: [...seen].filter(p => !filled.has(p)) };
}
