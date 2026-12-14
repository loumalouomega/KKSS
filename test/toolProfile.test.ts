import { describe, expect, it } from "vitest";
import {
  defaultToolProfile,
  filterToolsByProfile,
  isToolProfile,
  parseServerSubset,
  toolProfileContextLine,
  toolServerId,
} from "../app/main/services/chat/toolProfile";

const SAMPLE_TOOLS = [
  { name: "cad__inspect" },
  { name: "cad__apply_edit_ops" },
  { name: "mesh__mesh_info" },
  { name: "mesh__mesh_transform" },
  { name: "app__run_review" },
  { name: "app__study_create" },
  { name: "custom__unknown_tool" },
];

describe("toolProfile", () => {
  it("defaults to full for Anthropic and subscription runtimes, readAndApprovedWrites for OpenAI-compatible and OpenCode", () => {
    expect(defaultToolProfile("anthropic")).toBe("full");
    expect(defaultToolProfile("codex")).toBe("full");
    expect(defaultToolProfile("claude-code")).toBe("full");
    expect(defaultToolProfile("openai")).toBe("readAndApprovedWrites");
    expect(defaultToolProfile("opencode-zen")).toBe("readAndApprovedWrites");
    expect(defaultToolProfile("opencode-go")).toBe("readAndApprovedWrites");
  });

  it("validates profile strings", () => {
    expect(isToolProfile("full")).toBe(true);
    expect(isToolProfile("readAndApprovedWrites")).toBe(true);
    expect(isToolProfile("readOnly")).toBe(true);
    expect(isToolProfile("servers")).toBe(true);
    expect(isToolProfile("admin")).toBe(false);
  });

  it("filters tools by full, readOnly, readAndApprovedWrites, and servers", () => {
    expect(filterToolsByProfile(SAMPLE_TOOLS, "full").map((t) => t.name)).toEqual(SAMPLE_TOOLS.map((t) => t.name));

    expect(filterToolsByProfile(SAMPLE_TOOLS, "readOnly").map((t) => t.name)).toEqual([
      "cad__inspect",
      "mesh__mesh_info",
      "app__run_review",
    ]);

    expect(
      filterToolsByProfile(SAMPLE_TOOLS, "readAndApprovedWrites", {
        alwaysAllowed: new Set(["cad__apply_edit_ops"]),
      }).map((t) => t.name)
    ).toEqual(["cad__inspect", "cad__apply_edit_ops", "mesh__mesh_info", "app__run_review"]);

    expect(
      filterToolsByProfile(SAMPLE_TOOLS, "servers", {
        servers: parseServerSubset("app, mesh"),
      }).map((t) => t.name)
    ).toEqual(["mesh__mesh_info", "mesh__mesh_transform", "app__run_review", "app__study_create"]);

    expect(filterToolsByProfile(SAMPLE_TOOLS, "servers", { servers: new Set() })).toEqual([]);
  });

  it("extracts server ids and formats context suffix lines only for non-full profiles", () => {
    expect(toolServerId("cad__inspect")).toBe("cad");
    expect(toolServerId("mcp__list_resources")).toBe("mcp");
    expect(toolProfileContextLine("anthropic", "full")).toBeUndefined();
    expect(toolProfileContextLine("openai", "readAndApprovedWrites")).toBe("Tool profile (openai): readAndApprovedWrites");
    expect(toolProfileContextLine("openai", "servers", parseServerSubset("mesh, app"))).toBe(
      "Tool profile (openai): servers [app, mesh]"
    );
  });
});
