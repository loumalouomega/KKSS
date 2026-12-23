export interface MeshRecord { engines: Record<string, string>; machine: string; rows: { id: string; nodes?: number; elements?: number; minQuality?: number; ms?: number; error?: string }[] }
export function compareRecords(baseline: MeshRecord, current: MeshRecord): string[];
