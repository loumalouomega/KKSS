/**
 * Command palette service (roadmap item *App-wide command palette*): opens
 * the modal quick-pick in filterable mode over everything the app can do —
 * native menu items (invoked through their real click handlers), settings
 * rows (jump + focus), open tabs, recent files, examples and manual pages —
 * and dispatches the pick. The focused viewer's presentation commands join
 * the list through the same allowlist `app__view_commands` uses
 * (viewCommands.filterPresentationCommands) — presentation only, never an
 * edit — when a mode screen with a document is focused and the catalogue
 * answers within the race timeout. The palette searches existing commands;
 * it adds none of its own.
 */
import { Menu, type BaseWindow, type MenuItem } from "electron";
import { t } from "../../shared/i18n";
import type { Mode } from "../ipc";
import { showQuickPick } from "./quickPick";
import {
  buildPaletteItems,
  paletteHelpTarget,
  walkMenu,
  type PaletteAction,
} from "./paletteCore";
import { logMessage } from "./outputBus";
import { filterPresentationCommands, type ViewCommandEntry, type ViewCommandMode } from "./viewCommands";

export interface PaletteDeps {
  mainWindow: () => BaseWindow | undefined;
  settings: () => readonly { id: string; label: string; category: string }[];
  openSettingsAt: (entryId: string) => void;
  tabs: () => readonly { mode: Mode; tabId: string; label: string; active: boolean }[];
  activateTab: (mode: Mode, tabId: string) => void;
  recents: () => readonly { fsPath: string; label: string; mode: Mode }[];
  openFile: (fsPath: string) => void;
  examples: () => readonly { id: string; label: string }[];
  openExample: (id: string) => void;
  openManual: (path: string) => void;
  /** Focused viewer's embedder catalogue (the same source app__view_commands
   *  lists); absent/throwing = no viewer section. */
  viewerCatalogue?: () => Promise<{ mode: ViewCommandMode; entries: ViewCommandEntry[] }>;
  /** Manual path for the screen behind the palette (F1 fallback). */
  helpForScreen: () => string;
  /** Opens one manual path (F1 from the palette). */
  openHelp: (path: string) => void;
  /** Runs one already-filtered presentation command on the focused viewer. */
  invokeViewerCommand?: (commandId: string) => Promise<unknown>;
}

/**
 * Dispatches one palette action. `menuClick` resolves a menu path to its
 * built MenuItem (and invokes it); split out so tests can pass a fake.
 */
export function dispatchPaletteAction(
  action: PaletteAction,
  deps: PaletteDeps,
  menuClick: (path: string[]) => void
): void {
  try {
    switch (action.kind) {
      case "menu": menuClick(action.path); break;
      case "settings": deps.openSettingsAt(action.entryId); break;
      case "tab": deps.activateTab(action.mode, action.tabId); break;
      case "recent": deps.openFile(action.fsPath); break;
      case "example": deps.openExample(action.id); break;
      case "viewer": {
        // Async host round-trip: fire and log, never block the palette.
        Promise.resolve(deps.invokeViewerCommand?.(action.commandId)).catch((e) => {
          logMessage("error", "app", e instanceof Error ? e.message : String(e));
        });
        break;
      }
      case "manual": deps.openManual(action.path); break;
    }
  } catch (e) {
    logMessage("error", "app", e instanceof Error ? e.message : String(e));
  }
}

/**
 * Resolves a palette menu path to the built MenuItem's click handler. The
 * zip with paletteCore.walkMenu is safe: both walks are depth-first and skip
 * exactly the same nodes (separators, label-less leaves; submenu parents are
 * paths, not entries).
 */
function menuClickResolver(mainWindow: () => BaseWindow | undefined): (path: string[]) => void {
  const byPath = new Map<string, MenuItem>();
  const menu = Menu.getApplicationMenu();
  if (menu) {
    const flat: MenuItem[] = [];
    const collect = (items: readonly MenuItem[]): void => {
      for (const item of items) {
        if (item.type === "separator") continue;
        if (item.submenu) { collect(item.submenu.items); continue; }
        if (!item.label.replace(/&/g, "").trim()) continue;
        flat.push(item);
      }
    };
    collect(menu.items);
    walkMenu(menu.items).forEach((entry, i) => {
      const item = flat[i];
      if (item) byPath.set(entry.path.join("\0"), item);
    });
  }
  return (path) => {
    const item = byPath.get(path.join("\0"));
    if (!item) throw new Error(`Palette: menu item not found: ${path.join(" › ")}`);
    (item.click as ((m: MenuItem, w: unknown, e: unknown) => void) | undefined)
      ?.call(item, item, mainWindow(), {});
  };
}

const VIEWER_CATALOGUE_TIMEOUT_MS = 3000;

export async function showPalette(deps: PaletteDeps): Promise<void> {
  const menu = Menu.getApplicationMenu();
  // Focused viewer's presentation commands, through the same allowlist the
  // assistant's app__view_commands uses. The cad catalogue is a webview
  // round-trip, so race it: a slow or absent viewer must not keep the
  // palette itself waiting — it simply opens without the viewer section.
  let viewer: { id: string; label: string; detail?: string; disabled?: boolean }[] = [];
  let viewerMode: Mode | undefined;
  if (deps.viewerCatalogue) {
    try {
      const catalogue = await Promise.race([
        deps.viewerCatalogue(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), VIEWER_CATALOGUE_TIMEOUT_MS)),
      ]);
      if (catalogue) {
        viewerMode = catalogue.mode;
        const modeLabel = catalogue.mode === "cad" ? "Pre-Processing" : "Post-Processing";
        viewer = filterPresentationCommands(catalogue.mode, catalogue.entries).map((e) => ({
          id: e.id,
          label: e.title,
          detail: `${modeLabel} · ${e.category}${e.available ? "" : ` — unavailable${e.reason ? `: ${e.reason}` : ""}`}`,
          ...(!e.available ? { disabled: true } : {}),
        }));
      }
    } catch { /* no focused viewer: the section is simply absent */ }
  }
  const settings = deps.settings();
  const recents = deps.recents();
  const items = buildPaletteItems({
    menu: menu ? walkMenu(menu.items) : [],
    settings,
    tabs: deps.tabs(),
    recents,
    examples: deps.examples(),
    viewer,
  });
  const settingsCategory = new Map(settings.map((s) => [s.id, s.category]));
  const recentMode = new Map(recents.map((r) => [r.fsPath, r.mode]));
  const picked = await showQuickPick(
    items.map((item) => ({
      label: item.label,
      ...(item.detail ? { description: item.detail } : {}),
      ...(item.disabled ? { disabled: true } : {}),
      action: item.action,
    })),
    {
      title: t("Command Palette"),
      filterable: true,
      filterPlaceholder: t("Type to search commands, settings, files, examples, manual pages…"),
      onHelp: (item) => deps.openHelp(paletteHelpTarget(item.action, {
        settingsCategory: (id) => settingsCategory.get(id),
        recentMode: (p) => recentMode.get(p),
        viewerMode,
        screenHelp: deps.helpForScreen(),
      })),
    }
  );
  if (!picked || Array.isArray(picked)) return;
  dispatchPaletteAction(picked.action, deps, menuClickResolver(deps.mainWindow));
}
