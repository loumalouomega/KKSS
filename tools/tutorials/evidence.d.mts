export interface Claim { problemtype: string; status: 'verified' | 'partial'; covers: string; evidence: Record<string, string[]> }
export const CLAIMS: Claim[];
export function brokenClaims(dir: string, claims?: Claim[]): string[];
export function renderStatusPage(text: string): string;
