/**
 * Reviewed session record builder: main-side, Electron-free. It turns one
 * stored conversation into a redacted, reproducible JSON record of model
 * versions, timing/usage totals, selected-input summaries, actions and
 * decisions. Message text, tool arguments/results, attachment bytes/names,
 * hook prose and error prose never enter the record — only lengths, hashes,
 * metadata and decisions. This boundary is part of the export contract.
 */
import { createHash } from "node:crypto";
import type { ChatEntry } from "./transcript";
import type { StoredConversation } from "./transcriptStoreCore";
import {
  quotaView, summarizeSessionMetrics,
  type ChatQuota, type ConversationMetrics, type SessionMetricsSummary,
} from "../../../shared/chatMetrics";

export interface TurnPricing {
  rates?: { inputPer1M: number; outputPer1M: number; cacheReadPer1M: number; cacheWritePer1M: number };
  userSupplied: boolean;
}

export interface SessionRecordOptions {
  now?: number;
  pricing?: (model: string) => TurnPricing;
}

export interface RecordedUserMessage {
  index: number;
  chars: number;
  sha256: string;
  attachments: { kind: string; mimeType: string; bytes: number; sha256: string }[];
}

export interface RecordedAction {
  index: number;
  server: string;
  tool: string;
  argumentsSha256: string;
  decision: "allowed" | "denied" | "not-required";
  approval?: "allowed" | "denied";
  hook?: { name: string; decision: "denied" | "ask" };
  result?: { ok: boolean; chars: number };
}

export interface RecordedDecision {
  actionIndex: number;
  server: string;
  tool: string;
  decision: "allowed" | "denied" | "asked";
  source: "user" | "hook";
  hookName?: string;
}

export interface RecordedTurn {
  index: number;
  startedAt: number;
  completedAt?: number;
  latencyMs?: number;
  toolMs: number;
  toolCalls: number;
  provider: string;
  model: string;
  billingMode?: "api" | "subscription" | "mixed";
  outcome?: "done" | "error" | "stopped";
  tokens?: { input: number; output: number; cacheRead: number; cacheWrite: number; lastInput: number };
  costUsd?: number;
  costEstimated?: boolean;
  quota?: ChatQuota;
}

export interface ReviewedSessionRecord {
  version: 1;
  exportedAt: string;
  conversation: { id: string; createdAt: number; updatedAt: number; titleChars: number; titleSha256: string };
  models: { provider: string; model: string; turns: number }[];
  mixedProviders: boolean;
  mixedModels: boolean;
  modelsUnavailableReason?: string;
  totals: {
    turns: number;
    latency: { totalMs: number; medianMs: number | null; lastMs: number | null };
    tool: { totalMs: number; lastMs: number | null; calls: number };
    tokens: { input: number; output: number; cacheRead: number; cacheWrite: number; lastInput: number } | null;
    cacheReadShare: number | null;
    costUsd?: number;
    costEstimated?: boolean;
    costComplete: boolean;
    quota: ChatQuota;
  };
  turns: RecordedTurn[];
  inputs: {
    userMessages: RecordedUserMessage[];
    toolResults: { count: number; chars: number };
    errors: number;
    disclosures: number;
  };
  actions: RecordedAction[];
  decisions: RecordedDecision[];
  metrics: SessionMetricsSummary;
  redactions: string[];
}

const sha256 = (value: string | Buffer): string => createHash("sha256").update(value).digest("hex");
const messageBytes = (dataBase64: string): Buffer => Buffer.from(dataBase64, "base64");
const costOf = (tokens: { input: number; output: number; cacheRead: number; cacheWrite: number }, rates: NonNullable<TurnPricing["rates"]>): number =>
  (tokens.input * rates.inputPer1M + tokens.output * rates.outputPer1M + tokens.cacheRead * rates.cacheReadPer1M + tokens.cacheWrite * rates.cacheWritePer1M) / 1_000_000;

function conversationMetrics(convo: StoredConversation): ConversationMetrics | undefined {
  return convo.metrics;
}

export function buildSessionRecord(convo: StoredConversation, options: SessionRecordOptions = {}): ReviewedSessionRecord {
  const now = options.now ?? Date.now();
  const metrics = conversationMetrics(convo);
  const summary = summarizeSessionMetrics(metrics);
  const rawTurns = metrics?.turns ?? [];
  const turns: RecordedTurn[] = rawTurns.map((turn, index) => {
    const pricing = options.pricing?.(turn.model);
    const canPrice = !!pricing?.rates && !!turn.usage && turn.billingMode !== "subscription" && turn.billingMode !== "mixed";
    const costUsd = canPrice ? costOf(turn.usage!, pricing!.rates!) : undefined;
    return {
      index: index + 1,
      startedAt: turn.startedAt,
      ...(turn.completedAt !== undefined ? { completedAt: turn.completedAt } : {}),
      ...(turn.latencyMs !== undefined ? { latencyMs: turn.latencyMs } : {}),
      toolMs: turn.toolMs,
      toolCalls: turn.toolCalls,
      provider: turn.provider,
      model: turn.model,
      ...(turn.billingMode ? { billingMode: turn.billingMode } : {}),
      ...(turn.outcome ? { outcome: turn.outcome } : {}),
      ...(turn.usage ? { tokens: { ...turn.usage } } : {}),
      ...(costUsd !== undefined ? { costUsd, costEstimated: true } : {}),
      ...(turn.quota ? { quota: turn.quota.available ? { ...turn.quota, windows: turn.quota.windows.map(w => ({ ...w })) } : quotaView(turn.quota) } : {}),
    };
  });
  const allCosted = turns.length > 0 && turns.every(turn => turn.costUsd !== undefined);
  const costUsd = allCosted ? turns.reduce((sum, turn) => sum + (turn.costUsd ?? 0), 0) : undefined;
  const tokens = convo.usage ? {
    input: convo.usage.input, output: convo.usage.output,
    cacheRead: convo.usage.cacheRead, cacheWrite: convo.usage.cacheWrite, lastInput: convo.usage.lastInput,
  } : null;
  const inputTotal = convo.usage ? convo.usage.input + convo.usage.cacheRead + convo.usage.cacheWrite : 0;
  const cacheReadShare = convo.usage && inputTotal > 0 ? convo.usage.cacheRead / inputTotal : null;

  const userMessages: RecordedUserMessage[] = [];
  let userIndex = 0, toolResultCount = 0, toolResultChars = 0, errors = 0, disclosures = 0;
  const resultById = new Map<string, Extract<ChatEntry, { kind: "toolResult" }>>();
  const callsInOrder: Extract<ChatEntry, { kind: "toolCall" }>[] = [];
  for (const entry of convo.entries) {
    if (entry.kind === "user") {
      userIndex++;
      userMessages.push({
        index: userIndex,
        chars: entry.text.length,
        sha256: sha256(entry.text),
        attachments: (entry.attachments ?? []).map(attachment => {
          const bytes = messageBytes(attachment.dataBase64);
          return {
            kind: attachment.kind,
            mimeType: attachment.mimeType,
            bytes: bytes.length,
            sha256: sha256(bytes),
          };
        }),
      });
    } else if (entry.kind === "toolCall") {
      callsInOrder.push(entry);
    } else if (entry.kind === "toolResult") {
      resultById.set(entry.callId, entry);
      toolResultCount++;
      toolResultChars += entry.text.length;
    } else if (entry.kind === "error") {
      errors++;
    } else if (entry.kind === "assistant" && entry.disclosure) {
      disclosures++;
    }
  }
  const actions: RecordedAction[] = [];
  const decisions: RecordedDecision[] = [];
  for (const call of callsInOrder) {
    const index = actions.length + 1;
    const result = resultById.get(call.callId);
    const decision: RecordedAction["decision"] = call.hook?.decision === "denied" || call.approval === "denied"
      ? "denied"
      : call.approval === "allowed" ? "allowed" : "not-required";
    const action: RecordedAction = {
      index,
      server: call.server,
      tool: call.tool,
      argumentsSha256: sha256(call.argsJson),
      decision,
      ...(call.approval ? { approval: call.approval } : {}),
      ...(call.hook ? { hook: { name: call.hook.name, decision: call.hook.decision } } : {}),
      ...(result ? { result: { ok: result.ok, chars: result.text.length } } : {}),
    };
    actions.push(action);
    if (call.approval) {
      decisions.push({
        actionIndex: index, server: call.server, tool: call.tool,
        decision: call.approval, source: "user",
      });
    }
    if (call.hook) {
      decisions.push({
        actionIndex: index, server: call.server, tool: call.tool,
        decision: call.hook.decision === "denied" ? "denied" : "asked", source: "hook", hookName: call.hook.name,
      });
    }
  }
  return {
    version: 1,
    exportedAt: new Date(now).toISOString(),
    conversation: { id: convo.id, createdAt: convo.createdAt, updatedAt: convo.updatedAt, titleChars: convo.title.length, titleSha256: sha256(convo.title) },
    models: summary.models,
    mixedProviders: summary.mixedProviders,
    mixedModels: summary.mixedModels,
    ...(summary.models.length === 0 ? { modelsUnavailableReason: "No completed turn metrics were recorded for this conversation." } : {}),
    totals: {
      turns: summary.turns,
      latency: { totalMs: summary.totalLatencyMs, medianMs: summary.medianLatencyMs, lastMs: summary.lastLatencyMs },
      tool: { totalMs: summary.totalToolMs, lastMs: summary.lastToolMs, calls: summary.toolCalls },
      tokens,
      cacheReadShare,
      ...(costUsd !== undefined ? { costUsd, costEstimated: true } : {}),
      costComplete: allCosted,
      quota: quotaView(metrics?.quota),
    },
    turns,
    inputs: {
      userMessages,
      toolResults: { count: toolResultCount, chars: toolResultChars },
      errors,
      disclosures,
    },
    actions,
    decisions,
    metrics: summary,
    redactions: [
      "Conversation title and user message text are omitted (length and SHA-256 only).",
      "Attachment bytes and names are omitted (kind, MIME type, byte length and SHA-256 only).",
      "Tool arguments are omitted (SHA-256 only); tool results keep ok and character length only.",
      "Hook reasons and error messages are omitted (hook decision/name only); error kind/count only.",
      "API keys and credentials are never stored in the transcript and are never included; cost figures are estimates from reviewed or user-supplied prices and are absent when unknown or mixed.",
      "Quota windows are provider-reported headers only; missing windows remain unavailable rather than zero-filled.",
    ],
  };
}

/** Stable digest of a record's content, excluding the wall-clock exportedAt timestamp. */
export function recordDigest(record: ReviewedSessionRecord): string {
  const { exportedAt: _exportedAt, ...stable } = record;
  return createHash("sha256").update(JSON.stringify(stable)).digest("hex");
}

/** Tool-result images never enter the record because they are session-only and not stored in entries. */
export function recordEntryCounts(entries: readonly ChatEntry[]): { entries: number; toolResults: number; userMessages: number } {
  let toolResults = 0, userMessages = 0;
  for (const entry of entries) {
    if (entry.kind === "toolResult") toolResults++;
    if (entry.kind === "user") userMessages++;
  }
  return { entries: entries.length, toolResults, userMessages };
}
