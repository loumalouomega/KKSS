import { describe, expect, it } from "vitest";
import { runSettingsChangeEffects, type SettingsChangeEffectsDeps } from "../app/main/services/settingsEffects";

function fakeEffects(over: Partial<SettingsChangeEffectsDeps> = {}) {
  const events: string[] = [];
  const registry = new Set(["sceneTheme", "llmAssistantDefs", "meshRibbon"]);
  const deps: SettingsChangeEffectsDeps = {
    isRegistryKey: (k) => registry.has(k),
    rebuildMenu: () => { events.push("menu"); },
    emitAssistantDefs: () => { events.push("defs"); },
    emitHooks: () => { events.push("hooks"); },
    refreshMetaServerTools: () => { events.push("metaTools"); },
    metaServerKeys: { access: "metaServerAccess", allowedWrites: "metaServerAllowedTools" },
    requestCapabilityRefresh: () => { events.push("capability"); },
    kratosEnvKeys: ["kratos.pythonPath", "kratos.threads"],
    toastRibbonApplies: () => { events.push("ribbonToast"); },
    toastRendererApplies: () => { events.push("rendererToast"); },
    applyNavPresetToMeshHosts: () => { events.push("navPreset"); },
    ...over,
  };
  return { deps, events };
}

describe("runSettingsChangeEffects", () => {
  it("registry keys rebuild the menu first, then key-specific reactions in order", () => {
    const { deps, events } = fakeEffects();
    runSettingsChangeEffects(deps, "llmAssistantDefs");
    expect(events).toEqual(["menu", "defs"]);

    events.length = 0;
    runSettingsChangeEffects(deps, "sceneTheme");
    expect(events).toEqual(["menu"]);
  });

  it("non-registry keys skip the menu rebuild", () => {
    const { deps, events } = fakeEffects();
    runSettingsChangeEffects(deps, "llmHooks");
    expect(events).toEqual(["hooks"]);

    events.length = 0;
    runSettingsChangeEffects(deps, "some.unrelated.key");
    expect(events).toEqual([]);
  });

  it("meta-server access keys refresh tools; kratos env keys re-probe capabilities", () => {
    const { deps, events } = fakeEffects();
    runSettingsChangeEffects(deps, "metaServerAccess");
    runSettingsChangeEffects(deps, "metaServerAllowedTools");
    runSettingsChangeEffects(deps, "kratos.pythonPath");
    runSettingsChangeEffects(deps, "kratos.threads");
    expect(events).toEqual(["metaTools", "metaTools", "capability", "capability"]);
  });

  it("ribbon/renderer announce; navigation preset goes live to mesh hosts", () => {
    const { deps, events } = fakeEffects();
    runSettingsChangeEffects(deps, "meshRibbon");
    runSettingsChangeEffects(deps, "cadRibbon");
    runSettingsChangeEffects(deps, "meshRibbonCommands");
    runSettingsChangeEffects(deps, "cadRibbonCommands");
    runSettingsChangeEffects(deps, "kratos.preview.renderer");
    runSettingsChangeEffects(deps, "cadNavigationPreset");
    expect(events).toEqual(["menu", "ribbonToast", "ribbonToast", "ribbonToast", "ribbonToast", "rendererToast", "navPreset"]);
  });
});
