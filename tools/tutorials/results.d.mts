export const root: string;
export const publishedDir: string;
export const LAST_SHIPPED: string;
export function parseFrame(name: string): { family: string; index: number } | null;
export function groupFrames(names: string[]): Map<string, { name: string; index: number }[]>;
export function sameChecks(a: { checks?: Record<string, unknown> }, b: { checks?: Record<string, unknown> }): boolean;
export function readFrame(text: string): { points: number[][]; cells: number[][]; fields: Record<string, number[][]> };
export function seriesFromFrames(recipe: unknown, families: Map<string, { name: string; index: number }[]>, read: (name: string) => string): Map<string, { x: number; y: number }[]>;
export function workingDirectoryFrom(output: string): string | null;
