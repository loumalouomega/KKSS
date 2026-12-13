import { isMdpaWasmAvailable, isWasmFault, retireMdpaWasm, scanMdpaFileWasm } from '../../../../mesh/src/parser/mdpaWasm';
import type { MdpaScanResult } from '../../../../mesh/src/parser/mdpaParser';

export interface MdpaCountTriple { nodes: number; elements: number; conditions: number }

/** Totals of a mesh's own scan result: nodes, and every Elements / Conditions block summed. */
export function countsFromScan(scan: MdpaScanResult): MdpaCountTriple {
  const sum = (kind: string): number => scan.blocks.filter(b => b.kind === kind).reduce((n, b) => n + b.count, 0);
  return { nodes: scan.nodeCount, elements: sum('Elements'), conditions: sum('Conditions') };
}

/**
 * Streams an `.mdpa` through mesh's Rust summary scanner (`mdpa-core`) instead of
 * reading the whole file into a JS string and running two regexes per line on
 * the main process (`mdpaCounts`, kept as the oracle and the fallback).
 *
 * Returns `undefined` — never a guess — whenever the Rust path cannot answer the
 * same question: no module, a WASM fault (which retires the module for the
 * process, mesh's own rule), a read error, or any parser diagnostic (a file the
 * scanner had to interpret is not one to count conservatively). The caller then
 * takes the text path.
 */
export async function mdpaCountsStreaming(file: string): Promise<MdpaCountTriple | undefined> {
  if (!isMdpaWasmAvailable()) return undefined;
  try {
    const { result } = await scanMdpaFileWasm(file);
    if (result.diagnostics.length > 0) return undefined;
    return countsFromScan(result);
  } catch (error) {
    if (isWasmFault(error)) retireMdpaWasm(error);
    return undefined;
  }
}
