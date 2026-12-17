import { starters } from "../../shared/simulationStarters";
import { starterProject, restoreSimulation } from "./simulationLibrary";
import { partIds, isPart, partStl } from "../../shared/hubParts";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AppTool } from "./chat/appTools";

export const packages = [
  ...partIds.map(id => ({ id, version: "1.0.0", element: "STL" })),
  { id: "plate", version: "1.0.0", element: "Element2D3N" },
  { id: "panel", version: "1.0.0", element: "Element2D4N" },
  { id: "block", version: "1.0.0", element: "Element3D8N" },
];

// Unit square or cube. Consistent positive orientation, x fastest, one-based ids.
export function generateMesh(id: unknown, divisions: unknown) {
  const pkg = packages.find(p => p.id === id);
  const n = divisions;
  if (!pkg || isPart(id) || typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 24)
    throw new Error("Choose a Hub mesh and 1–24 divisions.");
  const depth = id === "block" ? n : 0;
  const stride = n + 1, layer = stride ** 2;
  const lines = [`// KKSS Hub ${id}@${pkg.version} divisions=${n}`, "Begin Properties 1", "End Properties", "Begin Nodes"];
  let nodes = 0, elements = 0;
  const left: number[] = [], right: number[] = [];
  for (let z = 0; z <= depth; z++) for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
    lines.push(`${++nodes} ${x/n} ${y/n} ${z/n}`);
    if (x === 0) left.push(nodes);
    if (x === n) right.push(nodes);
  }
  lines.push("End Nodes", `Begin Elements ${pkg.element}`);
  const add = (...ids: number[]) => lines.push(`${++elements} 1 ${ids.join(" ")}`);
  for (let z = 0; z < (depth || 1); z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = 1 + x + y * stride + z * layer;
    const face = [a, a + 1, a + stride + 1, a + stride];
    if (depth) add(...face, ...face.map(i => i + layer));
    else if (id === "plate") { add(a, face[1], face[2]); add(a, face[2], face[3]); }
    else add(...face);
  }
  lines.push("End Elements");
  for (const [name, ids] of Object.entries({ Left: left, Right: right }))
    lines.push("Begin SubModelPart " + name, "Begin SubModelPartNodes", ids.join("\n"), "End SubModelPartNodes", "End SubModelPart");
  const content = lines.join("\n") + "\n";
  const file = `${pkg.id}-v${pkg.version}-n${n}.mdpa`;
  return { file, nodes, elements, content, sha256: createHash("sha256").update(content).digest("hex") };
}

export async function installMesh(root: string | undefined | null, id: unknown, divisions: unknown) {
  if (!root) throw new Error("Open a project folder first.");
  if (isPart(id)) {
    const content = partStl(id);
    const file = id + "-v1.0.0.stl";
    await writeFile(join(root, file), content, { flag: "wx" });
    return { file, sha256: createHash("sha256").update(content).digest("hex") };
  }
  const { content, ...info } = generateMesh(id, divisions);
  await writeFile(join(root, info.file), content, { flag: "wx" });
  return info;
}

export function hubTools(root: () => string | undefined | null, examples?: string): AppTool[] {
  return [
    { name: "app__hub_list", description: "List bundled simulation projects, STL parts and unit meshes. Simulation starters contain CAD, MDPA, settings and solver files.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false }, invoke: async () => [...packages, ...starters.map(s => ({ ...s, element: "simulation" }))] },
    { name: "app__hub_install", description: "Create a new simulation starter subfolder, STL part (mm) or MDPA mesh in the explicit project. Only meshes require divisions. Does not select, execute or publish files.",
      inputSchema: { type: "object", properties: { id: { type: "string", enum: [...packages, ...starters].map(p => p.id) }, divisions: { type: "integer", minimum: 1, maximum: 24 } }, required: ["id"], additionalProperties: false },
      invoke: async args => {
        const folder = root();
        if (examples && typeof args.id === "string" && starters.some(s => s.id === args.id)) {
          if (!folder) throw new Error("Open a project folder first.");
          const destination = await restoreSimulation(folder, args.id, await starterProject(examples, args.id));
          return { destination };
        }
        return installMesh(folder, args.id, args.divisions);
      } },
  ];
}
