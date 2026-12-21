/**
 * The line-glyph set for KKSS's own chrome. Re-exported from CAD-Preview's
 * `src/uiGlyphs.ts` (vscode-free and DOM-free) rather than copied, so the app,
 * the CAD viewer and — by the same recipe — the mesh viewer stay one visual
 * family with one source of truth. The submodule is not modified; a glyph KKSS
 * needs that cad lacks goes in `KKSS_GLYPHS` below.
 *
 * Same contract the generated `shell/shellIcons.ts` was held to: currentColor
 * only, sized by `.ui-glyph`. The shell toolbar and Home buttons migrated to
 * this set (see SHELL_GLYPHS below) so the whole chrome is one stroke weight;
 * the TikZ pipeline that produced shellIcons.ts remains for the icon sheet.
 */
import { UI_GLYPHS as CAD_GLYPHS } from "../../cad/src/uiGlyphs";

const OPEN =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
const g = (body: string): string => `${OPEN}${body}</svg>`;

/** Glyphs the app chrome needs that CAD-Preview's set does not have. Same drawing
 *  style (24-unit box, 2px round stroke), so they sit beside cad's without a seam. */
const KKSS_GLYPHS = {
  palette: g('<path d="M12 2a10 10 0 1 0 0 20c4 0 1-4 3-6s7 1 7-5c0-5-5-9-10-9Z"/><path d="M7 10h.1M11 7h.1M16 9h.1M7 15h.1" stroke-width="3"/>'),
  contrast: g('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18Z" fill="currentColor"/>'),
  save: g('<path d="M4 3h12l5 5v13H3V3zM7 3v6h9V3M7 21v-8h10v8"/>'),
  pause: g('<path d="M8 5v14M16 5v14"/>'),
  stepOver: g('<path d="M3 12a9 9 0 0 1 17-3M15 10h6V4"/><circle cx="12" cy="17" r="2"/>'),
  stepInto: g('<path d="M12 3v11m-5-5 5 5 5-5"/><circle cx="12" cy="20" r="1"/>'),
  stepOut: g('<path d="M12 14V3m-5 5 5-5 5 5"/><circle cx="12" cy="20" r="1"/>'),
  splitView: g('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>'),
  build: g('<path d="M14 4a6 6 0 0 0-5 8L3 18a2 2 0 0 0 3 3l6-6a6 6 0 0 0 8-7l-4 4-4-4 4-4z"/>'),
  debug: g('<rect x="6" y="7" width="12" height="14" rx="6"/><path d="M9 7V5a3 3 0 0 1 6 0v2M3 8l3 3m12 0 3-3M2 14h4m12 0h4M3 20l4-3m10 0 4 3M12 14v7"/>'),
  book: g('<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/>'),
  commit: g('<circle cx="12" cy="12" r="5"/><path d="M2 12h5m10 0h5"/>'),
  experiment: g('<path d="M8 3h8m-6 0v7L4 20q0 1 2 1h12q2 0 2-1l-6-10V3M8 14h8"/>'),
  sourceBranch: g('<circle cx="6" cy="5" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="6" cy="19" r="2.5"/><path d="M6 8v8m12-7c0 6-12 2-12 7"/>'),
  teamUsers: g('<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1M16 5a3 3 0 1 1 0 6m2 3q4 1 4 6"/>'),
  sessionPie: g('<path d="M10 3a9 9 0 1 0 11 11H10Z M14 2v8h8a9 9 0 0 0-8-8Z"/>'),
  hubSearch: g('<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>'),
  x: g('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  more: g('<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>'),
  menu: g('<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>'),
  send: g('<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4Z"/>'),
  square: g('<rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor"/>'),
  refresh: g('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'),
  history: g('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>'),
  messageSquare: g('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>'),
  bell: g('<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>'),
  listChecks: g('<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>'),
  // Composer attachments: a paperclip to attach, a page for a PDF chip.
  paperclip: g('<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>'),
  filePage: g('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h5"/>'),
  folder: g('<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'),
  // Open… (distinct from the project-root folder): the flap raised.
  folderOpen: g('<path d="m6 14 1.5-9.5A1 1 0 0 1 8.5 3.6h4.9a1 1 0 0 1 .9.6L16 7h4.5a2 2 0 0 1 2 2.3L21 19.5A2 2 0 0 1 19 21H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h9"/>'),
  // Help: a question mark in a circle.
  circleHelp: g('<circle cx="12" cy="12" r="9"/><path d="M9.4 9.2a2.6 2.6 0 1 1 3.6 2.2c-.85.37-1.5.95-1.5 1.9"/><path d="M12 17h.01"/>'),
  terminal: g('<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>'),
  // Thinking level: a brain — two mirrored hemispheres, a midline and a fold each.
  // Named `thinkBrain` so it can never shadow a glyph of cad's set.
  thinkBrain: g(
    '<path d="M12 4.5C11 3 9 2.5 7.5 3.5S5.5 6 6 7c-2 .5-3 2.5-2.5 4.5.3 1.2 1 2 2 2.5-.3 1.7.6 3.3 2.3 3.8 1.2.3 2.7.2 4.2 1.7Z"/>' +
      '<path d="M12 4.5C13 3 15 2.5 16.5 3.5S18.5 6 18 7c2 .5 3 2.5 2.5 4.5-.3 1.2-1 2-2 2.5.3 1.7-.6 3.3-2.3 3.8-1.2.3-2.7.2-4.2 1.7Z"/>' +
      '<path d="M8.5 10c1.2 0 2.2.7 2.7 1.8"/><path d="M15.5 10c-1.2 0-2.2.7-2.7 1.8"/>'
  ),
  // MCP manager: a server rack.
  server: g('<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.01"/><path d="M7 17.5h.01"/>'),
  // Provider marks for the chat sidebar. Deliberately our own simple glyphs in
  // the app's line style, not the vendors' trademarked logos: they tell the
  // providers apart at 14px and adapt to every theme through currentColor.
  providerAnthropic: g('<path d="M12 3v18"/><path d="m4.2 7.5 15.6 9"/><path d="m4.2 16.5 15.6-9"/>'),
  providerOpenai: g('<path d="M12 3 19.8 7.5v9L12 21l-7.8-4.5v-9Z"/><path d="M12 3v6.5m7.8 0L12 12m-7.8-2.5L12 12v9"/>'),
  providerOpencode: g('<path d="m9 7-5 5 5 5"/><path d="m15 7 5 5-5 5"/><path d="M13.5 5.5 10.5 18.5"/>'),
  providerCodex: g('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m8 10 3 2-3 2"/><path d="M13 15h3"/>'),
  providerClaudeCode: g('<path d="M12 3c.6 4.2 2.8 6.4 7 7-4.2.6-6.4 2.8-7 7-.6-4.2-2.8-6.4-7-7 4.2-.6 6.4-2.8 7-7Z"/><path d="M5 21h6"/>'),
} as const;

export const KKSS_UI_GLYPHS = { ...CAD_GLYPHS, ...KKSS_GLYPHS } as const;
export type KkssGlyphId = keyof typeof KKSS_UI_GLYPHS;

/** The shell toolbar's and Home buttons' icons, by their long-standing ids.
 *  One stroke weight across the whole chrome: line glyphs instead of the
 *  TikZ set (preMode = the CAD cube, postMode = mesh layers). */
export type ShellIconId = "home" | "preMode" | "postMode" | "open" | "edit" | "terminal" | "chat" | "settings" | "help";
const SHELL_GLYPH_IDS: Record<ShellIconId, KkssGlyphId> = {
  home: "home",
  preMode: "cube",
  postMode: "layers",
  open: "folderOpen",
  edit: "pencil",
  terminal: "terminal",
  chat: "messageSquare",
  settings: "sliders",
  help: "circleHelp",
};
export const SHELL_GLYPHS: Record<ShellIconId, string> = Object.fromEntries(
  (Object.entries(SHELL_GLYPH_IDS) as [ShellIconId, KkssGlyphId][]).map(([id, glyphId]) => [id, KKSS_UI_GLYPHS[glyphId]]),
) as Record<ShellIconId, string>;

/** `<span class="ui-glyph">` wrapping one glyph; `size` adds the px-size modifier. */
export function glyph(id: KkssGlyphId, size?: "sm" | "lg"): string {
  return `<span class="ui-glyph${size ? ` ${size}` : ""}">${KKSS_UI_GLYPHS[id]}</span>`;
}
