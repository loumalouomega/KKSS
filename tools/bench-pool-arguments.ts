// One tool call per pooled analysis: used by `bench-wasm.mjs --pool` and the pool tests.
import type { AppTool } from '../app/main/services/chat/appTools';
import { experimentalAlignmentTool } from '../app/main/services/workflows/experimentalAlignment';
import { fatigueTool } from '../app/main/services/workflows/fatigue';
import { fieldDifferencesTool } from '../app/main/services/workflows/fieldDifferences';
import { loadResultantsTool } from '../app/main/services/workflows/loadResultants';
import { manufacturedSolutionTool } from '../app/main/services/workflows/manufacturedSolution';
import { modeTrackingTool } from '../app/main/services/workflows/modeTracking';
import { nonmatchingInterfaceTool } from '../app/main/services/workflows/nonmatchingInterface';
import { restraintAuditTool } from '../app/main/services/workflows/restraintAudit';
import { scalarTransportTool } from '../app/main/services/workflows/scalarTransport';
import { uncertaintySensitivityTool } from '../app/main/services/workflows/uncertaintySensitivity';
import { wakeStatisticsTool } from '../app/main/services/workflows/wakeStatistics';

const list = <T>(length: number, item: (index: number) => T): T[] => Array.from({ length }, (_, i) => item(i));

/** `scale` 1 is a large input; tests use a smaller one. */
export function analysisArguments(scale = 1): Array<{ name: string; tool: AppTool; args: Record<string, unknown> }> {
  const size = (n: number) => Math.max(8, Math.round(n * scale));
  const side = Math.max(4, Math.round(31 * Math.sqrt(scale)));
  const square = (shift: number) => ({
    nodes: list((side + 1) ** 2, i => [i % (side + 1) / side + shift, Math.floor(i / (side + 1)) / side]),
    elements: list(2 * side * side, e => {
      const cell = Math.floor(e / 2), n = Math.floor(cell / side) * (side + 1) + cell % side;
      return { nodes: e % 2 ? [n, n + side + 2, n + side + 1] : [n, n + 1, n + side + 2] };
    }),
    field: { name: 'f', unit: '1', values: list((side + 1) ** 2, i => Math.sin(i)) },
  });
  const quads = (shift: number) => ({
    facets: list(side * side, i => {
      const x = i % side + shift, y = Math.floor(i / side);
      return { id: `f${i}`, nodes: [[x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0]] };
    }),
  });
  const plate = Math.max(4, Math.round(150 * Math.sqrt(scale)));
  const plateNodes = list(plate * plate, i => ({ id: i + 1, x: i % plate, y: Math.floor(i / plate), z: Math.sin(i) * 0.01 }));
  const plateCells = list((plate - 1) ** 2, e => {
    const n = Math.floor(e / (plate - 1)) * plate + e % (plate - 1) + 1;
    return [n, n + 1, n + plate + 1, n + plate];
  });
  const modes = (phase: number) => list(size(200), m => ({ frequencyHz: 10 + m, shape: list(1000, d => Math.sin((d + phase) * (m + 1) * 0.003) + 0.01) }));
  const profile = list(size(20_000), i => Math.exp(-0.5 * ((i / size(20_000) - 0.5) / 0.05) ** 2));
  const samples = size(20_000);
  return [
    { tool: fatigueTool(), args: { samples: list(size(200_000), i => 60 * Math.sin(i * 0.37) + 20 * Math.cos(i * 0.011)), snCurve: [{ stressRange: 1, cycles: 1e7 }, { stressRange: 200, cycles: 100 }] } },
    { tool: wakeStatisticsTool(), args: { samples: list(size(50_000), i => ({ time: i * 0.001, value: Math.sin(i * 0.044) })) } },
    { tool: experimentalAlignmentTool(), args: {
      sensor: { csv: `time,value\n${list(size(50_000), i => `${i / 1000},${Math.sin(i * 0.01)}`).join('\n')}\n`, unit: 'N' },
      simulation: { unit: 'N', samples: list(size(50_000), i => ({ time: i / 1000, value: Math.cos(i * 0.01) })) },
    } },
    { tool: scalarTransportTool(), args: { domainLength: 1, velocity: 1, initialProfile: profile, runs: [{ id: 'r', discretization: 'd', timeStep: 0.01, profiles: list(10, i => ({ time: 0.01 * (i + 1), values: profile })) }] } },
    { tool: loadResultantsTool(), args: { nodes: plateNodes, facets: plateCells.map(nodes => ({ nodes, region: 'top' })), loads: [{ region: 'top', kind: 'pressure', pressure: 3 }] } },
    { tool: modeTrackingTool(), args: { reference: { modes: modes(0) }, candidate: { modes: modes(0.5) } } },
    { tool: nonmatchingInterfaceTool(), args: { source: quads(0), target: quads(0.3), mapping: { method: 'consistent', transfers: list(side * side, i => ({ target: `f${i}`, weights: [{ source: `f${i}`, weight: 1 }] })) } } },
    { tool: fieldDifferencesTool(), args: { runA: { id: 'A', ...square(0) }, runB: { id: 'B', ...square(0.013) } } },
    { tool: restraintAuditTool(), args: { nodes: plateNodes, elements: plateCells.map(nodes => ({ nodes })), restraints: [{ id: 'base', nodes: plateNodes.map(node => node.id), directions: ['x', 'y', 'z'] }] } },
    { tool: uncertaintySensitivityTool(), args: {
      inputs: list(8, i => ({ name: `x${i}`, distribution: 'uniform', min: 0, max: 1 + i })), design: { method: 'latinHypercube', samples, seed: 7 },
      observations: list(samples, s => ({ sampleIndex: s, outputs: { y: Math.sin(s * 0.13), z: s % 91 } })),
    } },
    { tool: manufacturedSolutionTool(), args: {
      caseKind: 'diffusion', length: 1, diffusivity: 2, exactField: { terms: [{ kind: 'sin', coefficient: 1, waveNumber: 3 }] },
      levels: [0.25, 0.5, 1].map(part => ({ elements: size(20_000 * part) })),
    } },
  ].map(entry => ({ name: entry.tool.name.replace('app__run_', ''), ...entry }));
}
