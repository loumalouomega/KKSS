/**
 * Settings-change side effects (roadmap item 36 seam from index.ts's
 * stateStore.onDidChange): which store keys trigger which live reactions,
 * in the original order. Pure routing with every effect injected;
 * index.ts wires the menu rebuild, service emits and toasts.
 */

/** Effects of one settings-key change, injected. */
export interface SettingsChangeEffectsDeps {
  isRegistryKey: (key: string) => boolean;
  rebuildMenu: () => void;
  emitAssistantDefs: () => void;
  emitHooks: () => void;
  refreshMetaServerTools: () => void;
  metaServerKeys: { access: string; allowedWrites: string };
  requestCapabilityRefresh: () => void;
  kratosEnvKeys: readonly string[];
  toastRibbonApplies: () => void;
  toastRendererApplies: () => void;
  applyNavPresetToMeshHosts: () => void;
}

/**
 * Route one changed settings key to its live reactions, in the original
 * order: registry keys rebuild the native menu (it is static once built);
 * assistant-defs/hooks re-emit; meta-server access changes refresh the
 * tool list; Kratos env keys ask the run manager to re-probe capabilities;
 * ribbon/renderer changes only announce (they read at next open/page
 * load); the navigation preset goes live to mesh previews.
 */
export function runSettingsChangeEffects(deps: SettingsChangeEffectsDeps, key: string): void {
  if (deps.isRegistryKey(key)) deps.rebuildMenu();
  if (key === "llmAssistantDefs") deps.emitAssistantDefs();
  if (key === "llmHooks") deps.emitHooks();
  if (key === deps.metaServerKeys.access || key === deps.metaServerKeys.allowedWrites) deps.refreshMetaServerTools();
  if (deps.kratosEnvKeys.includes(key)) deps.requestCapabilityRefresh();
  // The renderer is read when a preview's PAGE loads, so a change cannot
  // reach a scene already on screen (upstream says the same and shows the
  // same note). Announced here rather than from the menu's click, so the
  // Settings page and the View ▸ 3D Renderer radio cannot disagree about
  // whether the user was told.
  if (["meshRibbon", "cadRibbon", "meshRibbonCommands", "cadRibbonCommands"].includes(key)) {
    deps.toastRibbonApplies();
  }
  if (key === "kratos.preview.renderer") {
    deps.toastRendererApplies();
  }
  // One Navigation Preset for both viewers (roadmap item 19): CAD reads it
  // on its next open; mesh previews take it live via setNavPreset.
  if (key === "cadNavigationPreset") {
    deps.applyNavPresetToMeshHosts();
  }
}
