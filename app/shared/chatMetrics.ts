/** Provider-neutral chat usage types shared by main, renderer and tests. */
export interface ChatQuotaWindow {
  name: string;
  limit?: number;
  remaining?: number;
  /** Epoch milliseconds when the provider says the window resets, when reported. */
  resetAt?: number;
}

export interface ChatQuota {
  available: boolean;
  observedAt?: number;
  windows: ChatQuotaWindow[];
  reason?: string;
}

export interface TurnTokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  lastInput: number;
}

export interface TurnMetric {
  startedAt: number;
  completedAt?: number;
  latencyMs?: number;
  toolMs: number;
  toolCalls: number;
  provider: string;
  model: string;
  billingMode?: "api" | "subscription" | "mixed";
  usage?: TurnTokens;
  quota?: ChatQuota;
  outcome?: "done" | "error" | "stopped";
}

export interface ConversationMetrics {
  version: 1;
  turns: TurnMetric[];
  /** The latest turn's provider-reported windows (or its unavailable reason). */
  quota?: ChatQuota;
}

export interface SessionMetricsSummary {
  turns: number;
  totalLatencyMs: number;
  medianLatencyMs: number | null;
  lastLatencyMs: number | null;
  totalToolMs: number;
  lastToolMs: number | null;
  toolCalls: number;
  models: { provider: string; model: string; turns: number }[];
  mixedProviders: boolean;
  mixedModels: boolean;
}

export const MAX_TURN_METRICS = 200;

export function quotaUnavailable(reason = "Provider did not report rate-limit quota windows for this turn."): ChatQuota {
  return { available: false, windows: [], reason };
}

export function quotaView(quota: ChatQuota | undefined, fallbackReason = "Provider did not report rate-limit quota windows."): ChatQuota {
  if (quota && quota.available) return { ...quota, windows: quota.windows.map(window => ({ ...window })) };
  return quotaUnavailable(quota?.reason ?? fallbackReason);
}

/** Aggregate timing/model facts from stored turns; missing latencies stay absent, never zero-filled. */
export function summarizeSessionMetrics(metrics: ConversationMetrics | undefined): SessionMetricsSummary {
  const turns = metrics?.turns ?? [];
  const latencies = turns.map(turn => turn.latencyMs ?? (turn.completedAt !== undefined ? turn.completedAt - turn.startedAt : undefined))
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0);
  const sorted = [...latencies].sort((a, b) => a - b);
  const medianLatencyMs = sorted.length === 0 ? null : sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  const lastTurn = turns[turns.length - 1];
  const lastLatencyMs = lastTurn
    ? (lastTurn.latencyMs ?? (lastTurn.completedAt !== undefined ? lastTurn.completedAt - lastTurn.startedAt : null))
    : null;
  const totalToolMs = turns.reduce((sum, turn) => sum + (Number.isFinite(turn.toolMs) ? Math.max(0, turn.toolMs) : 0), 0);
  const toolCalls = turns.reduce((sum, turn) => sum + (Number.isFinite(turn.toolCalls) ? Math.max(0, turn.toolCalls) : 0), 0);
  const modelMap = new Map<string, { provider: string; model: string; turns: number }>();
  for (const turn of turns) {
    const key = `${turn.provider}\0${turn.model}`;
    const row = modelMap.get(key);
    if (row) row.turns++;
    else modelMap.set(key, { provider: turn.provider, model: turn.model, turns: 1 });
  }
  const models = [...modelMap.values()];
  return {
    turns: turns.length,
    totalLatencyMs: latencies.reduce((sum, value) => sum + value, 0),
    medianLatencyMs,
    lastLatencyMs,
    totalToolMs,
    lastToolMs: lastTurn ? Math.max(0, lastTurn.toolMs ?? 0) : null,
    toolCalls,
    models,
    mixedProviders: new Set(models.map(row => row.provider)).size > 1,
    mixedModels: new Set(models.map(row => row.model)).size > 1,
  };
}

export function cloneTurnMetric(turn: TurnMetric): TurnMetric {
  return {
    startedAt: turn.startedAt,
    ...(turn.completedAt !== undefined ? { completedAt: turn.completedAt } : {}),
    ...(turn.latencyMs !== undefined ? { latencyMs: turn.latencyMs } : {}),
    toolMs: turn.toolMs,
    toolCalls: turn.toolCalls,
    provider: turn.provider,
    model: turn.model,
    ...(turn.billingMode ? { billingMode: turn.billingMode } : {}),
    ...(turn.usage ? { usage: { ...turn.usage } } : {}),
    ...(turn.quota ? { quota: { available: turn.quota.available, ...(turn.quota.observedAt !== undefined ? { observedAt: turn.quota.observedAt } : {}), windows: turn.quota.windows.map(window => ({ ...window })), ...(turn.quota.reason ? { reason: turn.quota.reason } : {}) } } : {}),
    ...(turn.outcome ? { outcome: turn.outcome } : {}),
  };
}
