export function checkExamples(docRoot: string): string[];
export function buildManifest(examples: string): { version: number; cases: Array<{ id: string; files: string[]; zip?: string; pinned?: Record<string, string> }> };
export function readZipMembers(buffer: Buffer): Map<string, Buffer | null>;
