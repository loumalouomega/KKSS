import { describe, expect, it } from "vitest";
import { effectiveAccelerators, isValidAccelerator, parseKeybindings, SHORTCUT_COMMANDS } from "../app/main/services/keybindingsCore";

describe("keybindings.json parsing", () => {
  it("accepts a clean override and reports the effective binding", () => {
    const { overrides, problems } = parseKeybindings(JSON.stringify({ "view.toggleChat": "CmdOrCtrl+Alt+L" }));
    expect(problems).toEqual([]);
    expect(overrides).toEqual({ "view.toggleChat": "CmdOrCtrl+Alt+L" });
    expect(effectiveAccelerators(overrides).get("view.toggleChat")).toBe("CmdOrCtrl+Alt+L");
    expect(effectiveAccelerators(overrides).get("file.open")).toBe("CmdOrCtrl+O");
  });

  it("drops unknown ids, invalid shapes and reserved combinations, keeping good rows", () => {
    const { overrides, problems } = parseKeybindings(JSON.stringify({
      "view.toggleChat": "CmdOrCtrl+Alt+L",
      "file.nope": "CmdOrCtrl+P",
      "file.open": "not a key!!",
      "file.save": "CmdOrCtrl+Q",
      "file.export": 42,
    }));
    expect(overrides).toEqual({ "view.toggleChat": "CmdOrCtrl+Alt+L" });
    expect(problems.map((p) => p.code)).toEqual(["unknown-id", "invalid", "reserved", "invalid"]);
    expect(problems[0]).toMatchObject({ code: "unknown-id", id: "file.nope" });
    expect(problems[2]).toMatchObject({ code: "reserved", id: "file.save" });
  });

  it("refuses duplicates against defaults and against earlier overrides", () => {
    const againstDefault = parseKeybindings(JSON.stringify({ "view.toggleChat": "CmdOrCtrl+O" }));
    expect(againstDefault.overrides).toEqual({});
    expect(againstDefault.problems).toEqual([expect.objectContaining({ code: "duplicate", id: "view.toggleChat", otherId: "file.open" })]);
    const againstOverride = parseKeybindings(JSON.stringify({ "file.open": "Ctrl+Alt+9", "file.save": "Ctrl+Alt+9" }));
    expect(againstOverride.overrides).toEqual({ "file.open": "Ctrl+Alt+9" });
    expect(againstOverride.problems).toEqual([expect.objectContaining({ code: "duplicate", id: "file.save", otherId: "file.open" })]);
  });

  it("rebinding a command to its own default is not a duplicate", () => {
    const { overrides, problems } = parseKeybindings(JSON.stringify({ "file.open": "CmdOrCtrl+O" }));
    expect(problems).toEqual([]);
    expect(overrides).toEqual({ "file.open": "CmdOrCtrl+O" });
  });

  it("reports unparseable and non-object files without overrides", () => {
    expect(parseKeybindings("{nope").problems[0].code).toBe("invalid");
    expect(parseKeybindings("[1,2]").problems[0].code).toBe("invalid");
    expect(parseKeybindings("{}")).toEqual({ overrides: {}, problems: [] });
  });

  it("validates accelerator shapes", () => {
    for (const ok of ["CmdOrCtrl+O", "Ctrl+Alt+Delete", "F1", "F12", "CmdOrCtrl+`", "CmdOrCtrl+Plus", "Shift+Tab", "Alt+F4"]) {
      expect(isValidAccelerator(ok), ok).toBe(true);
    }
    for (const bad of ["", "CmdOrCtrl+", "Hyper+O", "CmdOrCtrl+EnterKey", " ", 42, null]) {
      expect(isValidAccelerator(bad), String(bad)).toBe(false);
    }
    // Every shipped default parses and none collide after normalization.
    const defaults = SHORTCUT_COMMANDS.map((c) => c.defaultAccelerator);
    for (const d of defaults) expect(isValidAccelerator(d), d).toBe(true);
    expect(new Set(defaults.map((d) => d.toLowerCase()))).toHaveLength(defaults.length);
  });
});
