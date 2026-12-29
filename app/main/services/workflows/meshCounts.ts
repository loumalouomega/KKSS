import { readFile, stat } from 'node:fs/promises';
import { listMdpaRegions } from './regionReferences';
import { isMdpaWasmAvailable, isWasmFault, retireMdpaWasm, scanMdpaFileWasm } from '../../../../mesh-host/src/parser/mdpaWasm';
import type { MdpaScanResult } from '../../../../mesh-host/src/parser/mdpaParser';

export interface MdpaCountTriple { nodes: number; elements: number; conditions: number }

/** Totals of a mesh's own scan result: nodes, and every Elements / Conditions block summed. */
export function countsFromScan(scan: MdpaScanResult): MdpaCountTriple {
  const sum = (kind: string): number => scan.blocks.filter(b => b.kind === kind).reduce((n, b) => n + b.count, 0);
  return { nodes: scan.nodeCount, elements: sum('Elements'), conditions: sum('Conditions') };
}

// A diagnostic means the parser had to interpret the input. Defer to the
// existing text readers in that case, or if the optional core cannot run.
async function scanSummary(file: string): Promise<MdpaScanResult | undefined> {
  if (!isMdpaWasmAvailable()) return undefined;
  try {
    const { result } = await scanMdpaFileWasm(file);
    if (result.diagnostics.length > 0) return undefined;
    return result;
  } catch (error) {
    if (isWasmFault(error)) retireMdpaWasm(error);
    return undefined;
  }
}

export async function mdpaCountsStreaming(file: string): Promise<MdpaCountTriple | undefined> {
  const scan = await scanSummary(file);
  return scan && countsFromScan(scan);
}

/** Preserve declaration order, duplicate names and nested paths, including empty parts. */
export async function mdpaRegionsStreaming(file: string): Promise<string[] | undefined> {
  const scan = await scanSummary(file);
  // A nameless Begin SubModelPart can produce an empty path without a diagnostic.
  if (scan && scan.parts.every(part => part.path && !part.path.endsWith('/'))) {
    return scan.parts.map(part => part.path);
  }
  return undefined;
}

export async function readMdpaRegions(file: string): Promise<string[]> {
  // Avoid cold Wasm startup for files smaller than one scanner chunk.
  if ((await stat(file)).size >= 256 * 1024) {
    const regions = await mdpaRegionsStreaming(file);
    if (regions) return regions;
  }
  return listMdpaRegions(await readFile(file, 'utf8'));
}
