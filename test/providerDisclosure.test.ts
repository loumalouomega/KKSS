import { describe, expect, it } from "vitest";
import {
  buildSendDisclosure,
  capToolResults,
  collectDisclosureInputs,
  isLocalEndpoint,
} from "../app/main/services/chat/providerDisclosure";
import type { ChatEntry } from "../app/main/services/chat/transcript";

describe("providerDisclosure", () => {
  it("recognizes loopback and local endpoints for openai-compatible providers", () => {
    expect(isLocalEndpoint("openai", "http://localhost:11434/v1")).toBe(true);
    expect(isLocalEndpoint("openai", "http://127.0.0.1:8080/v1")).toBe(true);
    expect(isLocalEndpoint("openai", "http://[::1]:11434/v1")).toBe(true);
    expect(isLocalEndpoint("openai", "https://api.openai.com/v1")).toBe(false);
    expect(isLocalEndpoint("anthropic", "http://localhost:11434/v1")).toBe(false);
  });

  it("caps tool-result characters on the request copy while preserving newest results first", () => {
    const entries: ChatEntry[] = [
      { kind: "user", text: "hi" },
      { kind: "toolResult", callId: "c1", ok: true, text: "A".repeat(100) },
      { kind: "toolResult", callId: "c2", ok: true, text: "B".repeat(60) },
    ];
    const capped = capToolResults(entries, 80);
    expect((capped[1] as { text: string }).text).toContain("truncated");
    expect((capped[1] as { text: string }).text.startsWith("A".repeat(20))).toBe(true);
    expect((capped[2] as { text: string }).text).toBe("B".repeat(60));
    // Stored transcript is untouched.
    expect((entries[1] as { text: string }).text).toHaveLength(100);
    expect(capToolResults(entries, 0)).toEqual(entries);
  });

  it("collects turn attachments/tool results and builds a disclosure line", () => {
    const entries: ChatEntry[] = [
      { kind: "user", text: "old" },
      { kind: "user", text: "new", attachments: [{ id: "1", kind: "image", mimeType: "image/png", dataBase64: Buffer.alloc(2048).toString("base64"), name: "plot.png" }] },
      { kind: "toolCall", callId: "c1", server: "cad", tool: "inspect", argsJson: "{}" },
      { kind: "toolResult", callId: "c1", ok: true, text: "ok-data" },
    ];
    const inputs = collectDisclosureInputs(entries, 1);
    expect(inputs.attachments).toEqual([{ name: "plot.png", kind: "image", bytes: 2048 }]);
    expect(inputs.toolResults).toEqual([{ tool: "cad__inspect", chars: 7 }]);

    const localLine = buildSendDisclosure({
      providerLabel: "http://localhost:11434/v1 · llama3",
      local: true,
      contextChars: 250,
      ...inputs,
    });
    expect(localLine).toContain("(stays on this machine)");
    expect(localLine).toContain("context 250 chars");
    expect(localLine).toContain("plot.png (2 kB)");
    expect(localLine).toContain("cad__inspect (7 chars)");
  });
});
