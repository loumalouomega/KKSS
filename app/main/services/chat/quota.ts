/**
 * Provider-reported rate-limit quota windows. Pure header parsing: a missing
 * or malformed header omits that field/window; nothing is zero-filled or
 * guessed from model prices. OpenAI-compatible headers use x-ratelimit-* with
 * duration reset strings; Anthropic uses anthropic-ratelimit-*-reset with an
 * RFC 3339 timestamp (both are recognised regardless of provider).
 */
import type { ChatQuota, ChatQuotaWindow } from "../../../shared/chatMetrics";

export interface HeaderReader {
  get(name: string): string | null | undefined;
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export function parseQuotaNumber(raw: string | null | undefined): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  const text = raw.trim();
  if (!text || !/^\d+(?:\.\d+)?$/.test(text)) return undefined;
  const value = Number(text);
  return finite(value) && value >= 0 ? value : undefined;
}

/** Parse reset timestamps or durations (`20ms`, `6m0s`, `1h2m3s`) against an observation time. */
export function parseQuotaReset(raw: string | null | undefined, observedAt: number): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  const text = raw.trim();
  if (!text) return undefined;
  if (/^\d{4}-\d\d-\d\dT/.test(text)) {
    const parsed = Date.parse(text);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const value = Number(text);
    if (!finite(value) || value < 0) return undefined;
    if (value > 1e11) return value; // epoch milliseconds
    return observedAt + value * 1000; // relative seconds
  }
  if (!/^(?:\d+(?:\.\d+)?(?:ms|s|m|h|d))+$/.test(text)) return undefined;
  let total = 0;
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g)) {
    const value = Number(match[1]);
    const factor = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2] as "ms" | "s" | "m" | "h" | "d"];
    total += value * factor;
  }
  return finite(total) ? observedAt + total : undefined;
}

function read(headers: HeaderReader | undefined, name: string): string | null | undefined {
  if (!headers) return undefined;
  try {
    return headers.get(name);
  } catch {
    return undefined;
  }
}

/** Parse known OpenAI-compatible and Anthropic quota headers into windows; undefined when none are present. */
export function parseRateLimitQuota(
  headers: HeaderReader | undefined,
  options: { observedAt?: number } = {},
): ChatQuota | undefined {
  const observedAt = options.observedAt ?? Date.now();
  const windows: ChatQuotaWindow[] = [];
  const add = (name: string, limitName: string, remainingName: string, resetName: string) => {
    const limitRaw = read(headers, limitName), remainingRaw = read(headers, remainingName), resetRaw = read(headers, resetName);
    const limit = parseQuotaNumber(limitRaw), remaining = parseQuotaNumber(remainingRaw);
    const resetAt = parseQuotaReset(resetRaw, observedAt);
    if (limit === undefined && remaining === undefined && resetAt === undefined) return;
    windows.push({
      name,
      ...(limit !== undefined ? { limit } : {}),
      ...(remaining !== undefined ? { remaining } : {}),
      ...(resetAt !== undefined ? { resetAt } : {}),
    });
  };
  add("requests", "x-ratelimit-limit-requests", "x-ratelimit-remaining-requests", "x-ratelimit-reset-requests");
  add("tokens", "x-ratelimit-limit-tokens", "x-ratelimit-remaining-tokens", "x-ratelimit-reset-tokens");
  add("requests", "anthropic-ratelimit-requests-limit", "anthropic-ratelimit-requests-remaining", "anthropic-ratelimit-requests-reset");
  add("tokens", "anthropic-ratelimit-tokens-limit", "anthropic-ratelimit-tokens-remaining", "anthropic-ratelimit-tokens-reset");
  add("input-tokens", "anthropic-ratelimit-input-tokens-limit", "anthropic-ratelimit-input-tokens-remaining", "anthropic-ratelimit-input-tokens-reset");
  add("output-tokens", "anthropic-ratelimit-output-tokens-limit", "anthropic-ratelimit-output-tokens-remaining", "anthropic-ratelimit-output-tokens-reset");
  // Prefer the provider-specific windows when both header families happen to be present.
  const deduped: ChatQuotaWindow[] = [];
  const seen = new Set<string>();
  for (const window of windows) {
    const key = window.name;
    if (seen.has(key)) {
      const index = deduped.findIndex(item => item.name === key);
      if (index >= 0) deduped[index] = window;
    } else {
      seen.add(key);
      deduped.push(window);
    }
  }
  return deduped.length ? { available: true, observedAt, windows: deduped } : undefined;
}
