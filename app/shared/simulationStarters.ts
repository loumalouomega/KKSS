import type { Message } from "./i18n";

/** These shipped tutorials each contain a CAD source, mesh.mdpa and a saved case. */
export const starters = [
  { id: "structural", label: "Structural cantilever" },
  { id: "thermal", label: "Stationary heat conduction" },
  { id: "fluid", label: "Laminar flow around an obstacle" },
] as const satisfies readonly { id: string; label: Message }[];
