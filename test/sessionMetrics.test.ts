import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseQuotaNumber, parseQuotaReset, parseRateLimitQuota } from "../app/main/services/chat/quota";
import { summarizeSessionMetrics } from "../app/shared/chatMetrics";
import { buildSessionRecord, recordDigest } from "../app/main/services/chat/sessionMetrics";
import { parseConversation } from "../app/main/services/chat/transcriptStoreCore";
import { sessionTools } from "../app/main/services/chat/sessionTools";
import type { StoredConversation } from "../app/main/services/chat/transcriptStoreCore";

const headers = (values: Record<string, string>) => ({
  get: (name: string) => values[name] ?? null,
});

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe("provider quota header parsing", () => {
  it("parses OpenAI-compatible and Anthropic windows, durations and timestamps", () => {
    const observedAt = Date.parse("2026-12-18T12:00:00Z");
    const openAi = parseRateLimitQuota(headers({
      "x-ratelimit-limit-requests": "100",
      "x-ratelimit-remaining-requests": "99",
      "x-ratelimit-reset-requests": "20ms",
      "x-ratelimit-limit-tokens": "10000",
      "x-ratelimit-remaining-tokens": "9000",
      "x-ratelimit-reset-tokens": "6m0s",
    }), { observedAt });
    expect(openAi).toEqual({
      available: true, observedAt,
      windows: [
        { name: "requests", limit: 100, remaining: 99, resetAt: observedAt + 20 },
        { name: "tokens", limit: 10000, remaining: 9000, resetAt: observedAt + 360_000 },
      ],
    });
    const anthropic = parseRateLimitQuota(headers({
      "anthropic-ratelimit-requests-limit": "50",
      "anthropic-ratelimit-requests-remaining": "49",
      "anthropic-ratelimit-requests-reset": "2026-12-18T12:01:00Z",
      "anthropic-ratelimit-input-tokens-limit": "20000",
      "anthropic-ratelimit-input-tokens-remaining": "19000",
    }), { observedAt });
    expect(anthropic?.windows).toEqual([
      { name: "requests", limit: 50, remaining: 49, resetAt: Date.parse("2026-12-18T12:01:00Z") },
      { name: "input-tokens", limit: 20000, remaining: 19000 },
    ]);
    expect(parseQuotaNumber(" 7 ")).toBe(7);
    expect(parseQuotaNumber("abc")).toBeUndefined();
    expect(parseQuotaNumber("-2")).toBeUndefined();
    expect(parseQuotaReset("1h2m3s", observedAt)).toBe(observedAt + 3_723_000);
    expect(parseQuotaReset("30", observedAt)).toBe(observedAt + 30_000);
    expect(parseQuotaReset("not a date", observedAt)).toBeUndefined();
  });

  it("keeps missing and malformed quota headers unavailable instead of zero-filling", () => {
    expect(parseRateLimitQuota(headers({}))).toBeUndefined();
    expect(parseRateLimitQuota(headers({
      "x-ratelimit-limit-requests": "not-a-number",
      "x-ratelimit-remaining-tokens": "-1",
      "x-ratelimit-reset-requests": "weird",
    }))).toBeUndefined();
    expect(parseRateLimitQuota(undefined)).toBeUndefined();
  });
});

describe("session metrics summary", () => {
  it("computes medians, totals, last-turn values and mixed providers without zero-filling missing latencies", () => {
    const summary = summarizeSessionMetrics({
      version: 1,
      turns: [
        { startedAt: 1000, completedAt: 1100, latencyMs: 100, toolMs: 10, toolCalls: 1, provider: "anthropic", model: "a", usage: { input: 10, output: 2, cacheRead: 0, cacheWrite: 0, lastInput: 10 } },
        { startedAt: 2000, completedAt: 2300, toolMs: 30, toolCalls: 2, provider: "openai", model: "b", usage: { input: 20, output: 3, cacheRead: 0, cacheWrite: 0, lastInput: 20 } },
        { startedAt: 3000, completedAt: 3600, latencyMs: 600, toolMs: 0, toolCalls: 0, provider: "openai", model: "b" },
      ],
    });
    expect(summary).toMatchObject({
      turns: 3, totalLatencyMs: 1000, medianLatencyMs: 300, lastLatencyMs: 600,
      totalToolMs: 40, lastToolMs: 0, toolCalls: 3,
      models: [
        { provider: "anthropic", model: "a", turns: 1 },
        { provider: "openai", model: "b", turns: 2 },
      ],
      mixedProviders: true, mixedModels: true,
    });
    const empty = summarizeSessionMetrics(undefined);
    expect(empty).toMatchObject({ turns: 0, totalLatencyMs: 0, medianLatencyMs: null, lastLatencyMs: null, totalToolMs: 0, lastToolMs: null, toolCalls: 0, mixedProviders: false, mixedModels: false });
    const missingLatency = summarizeSessionMetrics({ version: 1, turns: [{ startedAt: 10, toolMs: 0, toolCalls: 0, provider: "p", model: "m" }] });
    expect(missingLatency).toMatchObject({ medianLatencyMs: null, lastLatencyMs: null, totalLatencyMs: 0, turns: 1 });
  });
});

describe("reviewed session record", () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString("base64");
  function conversation(): StoredConversation {
    return {
      version: 1, id: "conv-1", title: "private draft title", createdAt: 100, updatedAt: 500,
      entries: [
        { kind: "user", text: "top secret prompt", attachments: [{ id: "a1", kind: "image", mimeType: "image/png", name: "private-screenshot.png", dataBase64: PNG }] },
        { kind: "assistant", text: "public answer", disclosure: "Sent to Provider: attachments: private-screenshot.png" },
        { kind: "toolCall", callId: "c1", server: "mesh", tool: "mesh_info", argsJson: '{"path":"/secret/project/file.mdpa"}', approval: "allowed" },
        { kind: "toolResult", callId: "c1", ok: true, text: "classified tool result body" },
        { kind: "toolCall", callId: "c2", server: "kratos", tool: "run_simulation", argsJson: '{"password":"hunter2"}', hook: { name: "guard", decision: "denied", reason: "reason with secret" } },
        { kind: "toolResult", callId: "c2", ok: false, text: "Denied by hook: reason with secret" },
        { kind: "toolCall", callId: "c3", server: "cad", tool: "save_model", argsJson: "{}", approval: "denied" },
        { kind: "toolResult", callId: "c3", ok: false, text: "Denied by the user." },
        { kind: "error", message: "Authorization failed for api key sk-secret", errorKind: "auth" },
      ],
      usage: { input: 1000, output: 200, cacheRead: 300, cacheWrite: 100, lastInput: 400 },
      usageBillingMode: "api", usageIdentity: "anthropic:claude-opus-4-8",
      metrics: {
        version: 1,
        quota: { available: true, observedAt: 400, windows: [{ name: "requests", limit: 10, remaining: 8, resetAt: 999 }] },
        turns: [
          {
            startedAt: 100, completedAt: 250, latencyMs: 150, toolMs: 20, toolCalls: 1,
            provider: "anthropic", model: "claude-opus-4-8", billingMode: "api", outcome: "done",
            usage: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, lastInput: 1_000_000 },
            quota: { available: true, observedAt: 400, windows: [{ name: "requests", limit: 10, remaining: 8, resetAt: 999 }] },
          },
          {
            startedAt: 300, completedAt: 500, latencyMs: 200, toolMs: 0, toolCalls: 0,
            provider: "openai", model: "local-model", billingMode: "api", outcome: "error",
            usage: { input: 10, output: 2, cacheRead: 0, cacheWrite: 0, lastInput: 10 },
            quota: { available: false, windows: [], reason: "Provider did not report rate-limit quota windows for this turn." },
          },
        ],
      },
    };
  }

  it("redacts all message/tool/attachment/hook/error prose and reports models, actions and decisions", () => {
    const convo = conversation();
    const record = buildSessionRecord(convo, {
      now: Date.parse("2026-12-18T12:00:00.073Z"),
      pricing: model => model === "claude-opus-4-8"
        ? { rates: { inputPer1M: 5, outputPer1M: 25, cacheReadPer1M: 0.5, cacheWritePer1M: 6.25 }, userSupplied: false }
        : { userSupplied: false },
    });
    const text = JSON.stringify(record);
    for (const secret of ["private draft title", "top secret prompt", "private-screenshot.png", PNG, "public answer", "/secret/project/file.mdpa", "classified tool result body", "hunter2", "reason with secret", "Denied by the user", "sk-secret"]) {
      expect(text, secret).not.toContain(secret);
    }
    expect(record.exportedAt).toBe("2026-12-18T12:00:00.073Z");
    expect(record.conversation).toMatchObject({ id: "conv-1", titleChars: "private draft title".length });
    expect(record.conversation.titleSha256).toHaveLength(64);
    expect(record.models).toEqual([
      { provider: "anthropic", model: "claude-opus-4-8", turns: 1 },
      { provider: "openai", model: "local-model", turns: 1 },
    ]);
    expect(record).toMatchObject({ mixedProviders: true, mixedModels: true });
    expect(record.inputs.userMessages).toHaveLength(1);
    expect(record.inputs.userMessages[0].chars).toBe("top secret prompt".length);
    expect(record.inputs.userMessages[0].attachments[0]).toMatchObject({ kind: "image", mimeType: "image/png", bytes: 7 });
    expect(record.inputs.toolResults).toEqual({ count: 3, chars: "classified tool result body".length + "Denied by hook: reason with secret".length + "Denied by the user.".length });
    expect(record.inputs.errors).toBe(1);
    expect(record.inputs.disclosures).toBe(1);
    expect(record.actions).toMatchObject([
      { index: 1, server: "mesh", tool: "mesh_info", decision: "allowed", approval: "allowed", result: { ok: true, chars: 27 } },
      { index: 2, server: "kratos", tool: "run_simulation", decision: "denied", hook: { name: "guard", decision: "denied" }, result: { ok: false, chars: 34 } },
      { index: 3, server: "cad", tool: "save_model", decision: "denied", approval: "denied", result: { ok: false, chars: 19 } },
    ]);
    expect(record.actions.every(action => action.argumentsSha256.length === 64)).toBe(true);
    expect(record.decisions).toEqual([
      { actionIndex: 1, server: "mesh", tool: "mesh_info", decision: "allowed", source: "user" },
      { actionIndex: 2, server: "kratos", tool: "run_simulation", decision: "denied", source: "hook", hookName: "guard" },
      { actionIndex: 3, server: "cad", tool: "save_model", decision: "denied", source: "user" },
    ]);
    expect(record.totals).toMatchObject({
      turns: 2, cacheReadShare: 300 / 1400, costComplete: false,
      quota: { available: true, windows: [{ name: "requests", limit: 10, remaining: 8, resetAt: 999 }] },
    });
    expect(record.totals.costUsd).toBeUndefined();
    expect(record.turns[0]).toMatchObject({ index: 1, latencyMs: 150, toolMs: 20, toolCalls: 1, costUsd: 5, costEstimated: true });
    expect(record.turns[1].costUsd).toBeUndefined();
    expect(record.redactions.join(" ")).toMatch(/SHA-256/);
  });

  it("marks complete estimated cost only when every turn is pricable and keeps missing quota explicit", () => {
    const convo = conversation();
    convo.metrics = { version: 1, turns: [convo.metrics!.turns[0]] };
    const record = buildSessionRecord(convo, {
      now: 1000,
      pricing: () => ({ rates: { inputPer1M: 5, outputPer1M: 25, cacheReadPer1M: 0.5, cacheWritePer1M: 6.25 }, userSupplied: true }),
    });
    expect(record.totals).toMatchObject({ turns: 1, costUsd: 5, costEstimated: true, costComplete: true, quota: { available: false, windows: [] } });
    expect(record.totals.quota.reason).toMatch(/Provider did not report/);
    expect(record.turns[0].costUsd).toBe(5);
    const digest = recordDigest(record);
    expect(digest).toHaveLength(64);
    expect(recordDigest({ ...record, exportedAt: "different timestamp" })).toBe(digest);
    const changed = buildSessionRecord({ ...convo, entries: [{ kind: "user", text: "other secret" }] }, { now: 1000, pricing: () => ({ rates: { inputPer1M: 5, outputPer1M: 25, cacheReadPer1M: 0.5, cacheWritePer1M: 6.25 }, userSupplied: true }) });
    expect(recordDigest(changed)).not.toBe(digest);
  });

  it("round-trips metrics through transcript parsing and drops malformed turns safely", () => {
    const convo = conversation();
    const parsed = parseConversation(JSON.parse(JSON.stringify(convo)))!;
    expect(parsed.metrics?.quota).toEqual(convo.metrics?.quota);
    expect(parsed.metrics?.turns).toHaveLength(2);
    expect(parsed.metrics?.turns[0]).toMatchObject({ provider: "anthropic", model: "claude-opus-4-8", latencyMs: 150, toolMs: 20, toolCalls: 1 });
    const damaged = parseConversation({ ...JSON.parse(JSON.stringify(convo)), metrics: { version: 1, turns: [{ startedAt: "bad" }, parsed.metrics!.turns[0]], quota: { available: true, windows: [{ name: "requests", limit: "bad" }] } } })!;
    expect(damaged.metrics?.turns).toHaveLength(1);
    expect(damaged.metrics?.quota).toEqual({ available: true, windows: [{ name: "requests" }] });
    const old = parseConversation({ ...JSON.parse(JSON.stringify(convo)), metrics: undefined })!;
    expect(old.metrics).toBeUndefined();
  });
});

describe("session tools and reviewed export", () => {
  it("previews without writing, requires the preview digest, then writes the record", async () => {
    const dir = await mkdtemp(join(tmpdir(), "session-export-"));
    dirs.push(dir);
    let record = { version: 1, note: "redacted" };
    let digest = "digest-one";
    const tools = sessionTools({ usage: () => ({ totals: { tokens: 10 }, note: "cost estimate" }), record: () => ({ record, digest }) });
    const usage = tools.find(tool => tool.name === "app__session_usage")!;
    expect(await usage.invoke({})).toEqual({ totals: { tokens: 10 }, note: "cost estimate" });
    const exporter = tools.find(tool => tool.name === "app__session_record_export")!;
    const outputPath = join(dir, "nested", "session.json");
    const preview = await exporter.invoke({ outputPath }) as { written: boolean; digest: string; record: unknown };
    expect(preview).toMatchObject({ written: false, digest: "digest-one", record });
    await expect(readFile(outputPath, "utf8")).rejects.toThrow();
    await expect(exporter.invoke({ outputPath, apply: true })).rejects.toThrow(/expectedDigest/);
    await expect(exporter.invoke({ outputPath, apply: true, expectedDigest: "wrong" })).rejects.toThrow(/changed since the preview/);
    record = { version: 1, note: "changed" };
    digest = "digest-two";
    await expect(exporter.invoke({ outputPath, apply: true, expectedDigest: "digest-one" })).rejects.toThrow(/changed since the preview/);
    const applied = await exporter.invoke({ outputPath, apply: true, expectedDigest: "digest-two" }) as { written: boolean; bytes: number };
    expect(applied.written).toBe(true);
    expect(JSON.parse(await readFile(outputPath, "utf8"))).toEqual(record);
    await expect(exporter.invoke({ outputPath: join(dir, "session.txt"), apply: true, expectedDigest: "x" })).rejects.toThrow(/\.json/);
    await writeFile(join(dir, "placeholder"), "x");
  });
});
