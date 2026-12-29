import * as fs from "node:fs";
import * as path from "node:path";
import {
  fallbackMessage,
  parseRendererSetting,
  selectRendererAtHost,
  type RendererChoice,
  type RendererFallbackReason,
} from "../../../mesh-host/src/parser/render/rendererSelect";
// rendererSelect imports the kind but does not re-export it; the declaration
// lives with the backend-neutral rendering data it describes.
import type { RendererKind } from "../../../mesh-host/src/parser/render/types";
import { localizeHtml, pickCatalogue } from "../../../mesh-host/src/parser/i18n/messages";
import { currentLocale } from "../../shared/i18n";
import { effective, entryForVscode, registry } from "../services/settings/registry";
import { stateStore } from "../services/stateStore";

/**
 * The renderer backend decision for KKSS's mesh preview page, and the page
 * rewrite that carries it into the webview.
 *
 * mesh picks the backend in `mesh-host/src/previewHtml.ts` while it *builds* each
 * preview's HTML (mesh 4.8.0, mesh roadmap item 12). KKSS cannot use that seam: its
 * mesh page is a build artifact (`tools/gen-webview-html.mjs` writes
 * `out/renderer/mesh/index.html` from `webviewChrome`'s own fragments), and the
 * `FakeWebviewPanel`'s `html` setter is inert by design (see meshHost.ts's
 * header). A setting the page is frozen against would be a row that silently
 * does nothing, so the host makes the same decision here — from the same pure
 * module mesh uses — and rewrites the served page instead.
 *
 * `app/main/protocol.ts` calls this for the one request path
 * (`/renderer/mesh/index.html`), so the decision is made per page load: exactly
 * upstream's "applies to previews opened from now on" semantics, and a reload
 * (every file open) is what picks up a change.
 *
 * The renderer rewrite is the attribute addition `webviewChrome.buildPreviewHtml`
 * makes for VTK-wasm, and nothing else moves: VTK-wasm's runtime needs no
 * `'unsafe-eval'` (mesh rewrites the glue at build time so it evaluates
 * nothing). Since mesh 5.45.0 the `'wasm-unsafe-eval'` token is unconditional
 * (the webview Rust core compiles WebAssembly under every renderer), so it
 * lives in the generated CSP itself and this module no longer touches the CSP;
 * `applyMdpaCore` adds only `data-mdpa-core-base`.
 */

/** Where the prepared runtime lands, relative to the mesh page. */
const RUNTIME_DIR = "vtk-wasm";

/** The one file whose presence means the runtime is usable. */
const RUNTIME_MARKER = "vtkWebAssembly.wasm";

/**
 * The base URI handed to the webview, relative to the page
 * (`kkss://app/renderer/mesh/index.html`), so it resolves to the served runtime
 * directory. `createVtkWasmBackend` resolves it against `document.baseURI`
 * before importing the glue and pointing `locateFile` at the same directory.
 */
const RUNTIME_BASE = `./${RUNTIME_DIR}`;

export interface RendererDecision {
  renderer: RendererKind;
  /** Set when VTK-wasm was asked for and the host already ruled it out. */
  fallbackReason?: RendererFallbackReason;
  /** The runtime directory the webview may import from (VTK-wasm only). */
  base?: string;
}

/**
 * Reads the registry-backed setting. The stored value is passed in rather than
 * read here so the decision stays pure and testable — `stateStore` is bound to
 * Electron's userData dir, which does not exist in a unit test (the repo's
 * usual core/glue split, as in jsonStore.ts/stateStore.ts).
 */
function requestedRenderer(stored: unknown): RendererKind {
  const entry = entryForVscode("kratos.preview", "renderer");
  return parseRendererSetting(entry ? effective(entry, stored) : stored);
}

/** mesh 5.45.0's webview Rust core, staged beside the page by esbuild.mjs. */
const CORE_DIR = "mdpa-core";
const CORE_MARKER = "mdpa_core_bg.wasm";

/** Whether the webview-side `mdpa-core` binary ships in this installation. */
export function mdpaCoreAssetsPresent(outDir: string): boolean {
  return fs.existsSync(path.join(outDir, "renderer", "mesh", CORE_DIR, CORE_MARKER));
}

/**
 * Carries mesh 5.45.0's `data-mdpa-core-base` (what `buildPreviewHtml` emits
 * when `media/mdpa-core/mdpa_core_bg.wasm` exists) into the generated page.
 * Absent attribute = the webview stays on pure TypeScript, upstream's own
 * fallback. The CSP half of that change is not done here: the generated page's
 * CSP carries `'wasm-unsafe-eval'` for every renderer, like upstream's
 * `buildCsp` (tools/webviewMarkup.ts).
 */
export function applyMdpaCore(html: string, present: boolean): string {
  if (!present) return html;
  const bodyAt = html.indexOf("<body");
  const headEnd = bodyAt < 0 ? -1 : html.indexOf(">", bodyAt);
  if (bodyAt < 0 || headEnd < 0) throw new Error("mesh page: no <body> tag to carry the mdpa-core base");
  return `${html.slice(0, headEnd)} data-mdpa-core-base="./${CORE_DIR}"${html.slice(headEnd)}`;
}

/** Whether the prepared VTK-wasm runtime ships in this installation. */
export function rendererAssetsPresent(outDir: string): boolean {
  return fs.existsSync(path.join(outDir, "renderer", "mesh", RUNTIME_DIR, RUNTIME_MARKER));
}

/**
 * The host-side half of mesh's `selectRendererAtHost`: VTK-wasm only when
 * requested AND its runtime is installed. Everything that can only be known
 * inside the webview (JSPI, WebGL2, a failed boot) is left to the webview,
 * which falls back there with a reason from the same vocabulary.
 */
export function rendererDecision(outDir: string, stored?: unknown): RendererDecision {
  const requested = requestedRenderer(stored);
  const choice: RendererChoice = selectRendererAtHost(
    requested,
    requested === "vtkwasm" && rendererAssetsPresent(outDir)
  );
  return {
    renderer: choice.renderer,
    fallbackReason: choice.fallbackReason,
    base: choice.renderer === "vtkwasm" ? RUNTIME_BASE : undefined,
  };
}

/**
 * Carries `decision` into the generated page: the body attributes
 * `webviewChrome.buildPreviewHtml` emits. Kept as a precise substitution with a
 * hard failure if the anchor is missing, so a page that stops being generated the way this expects breaks
 * loudly at page load instead of quietly falling back to vtk.js forever.
 */
export function applyRenderer(html: string, decision: RendererDecision): string {
  const wantsWasm = decision.renderer === "vtkwasm";
  const attributes =
    (wantsWasm ? ` data-renderer="vtkwasm" data-vtk-wasm-base="${decision.base ?? RUNTIME_BASE}"` : "") +
    (decision.fallbackReason ? ` data-renderer-fallback="${decision.fallbackReason}"` : "");
  // The generated page opens `<body>` bare, so the anchor is the tag name
  // itself and the attributes go in front of its `>`. A page that stopped being
  // generated that way must fail here, not silently keep serving vtk.js.
  const bodyAt = html.indexOf("<body");
  const headEnd = bodyAt < 0 ? -1 : html.indexOf(">", bodyAt);
  if (bodyAt < 0 || headEnd < 0 || /[^\s>]/.test(html[bodyAt + 5])) {
    throw new Error("mesh page: no <body> tag to carry the renderer attributes");
  }
  let out = attributes
    ? `${html.slice(0, headEnd)}${attributes}${html.slice(headEnd)}`
    : html;
  return out;
}

/**
 * The page as the webview receives it. One entry point so a caller can never
 * serve the generated file without the decision, and so the fallback note text
 * is available where the decision is taken.
 */
export function meshPage(outDir: string, html: string): string {
  const entry = entryForVscode("kratos.preview", "renderer");
  const stored = entry?.storeKey ? stateStore.get(entry.storeKey) : undefined;
  const decision = rendererDecision(outDir, stored);
  if (decision.fallbackReason) console.warn(`[kkss] ${fallbackMessage(decision.fallbackReason)}`);
  return applyLocale(applyRibbon(applyMdpaCore(applyRenderer(html, decision), mdpaCoreAssetsPresent(outDir)), ribbonEnabled(), ribbonFull()), currentLocale());
}

/** The Post-Processing ribbon is on unless the user turned it off (KKSS default: on). */
export function ribbonEnabled(stored?: unknown): boolean {
  const entry = registry().find((e) => e.storeKey === "meshRibbon");
  const value = stored !== undefined ? stored : entry?.storeKey ? stateStore.get(entry.storeKey) : undefined;
  return (entry ? effective(entry, value) : value) !== false;
}

/** Whether the ribbon shows every command instead of the everyday ones. */
export function ribbonFull(stored?: unknown): boolean {
  const entry = entryForVscode("kratos.preview", "ribbonCommands");
  return (stored !== undefined ? stored : entry?.storeKey ? stateStore.get(entry.storeKey) : undefined) === "full";
}

/**
 * Carries the ribbon choice into the generated page as mesh's
 * `<body data-ribbon="1">` (what `buildPreviewHtml` emits for
 * `kratos.preview.ribbon`), plus `data-ribbon-commands="full"` when every
 * command goes on the bar. Off adds nothing. Fails loudly like `applyRenderer`
 * when the `<body>` anchor is gone.
 */
export function applyRibbon(html: string, on: boolean, full = false): string {
  if (!on) return html;
  const bodyAt = html.indexOf("<body");
  const headEnd = bodyAt < 0 ? -1 : html.indexOf(">", bodyAt);
  if (bodyAt < 0 || headEnd < 0) throw new Error("mesh page: no <body> tag to carry the ribbon attribute");
  return `${html.slice(0, headEnd)} data-ribbon="1"${full ? ' data-ribbon-commands="full"' : ""}${html.slice(headEnd)}`;
}

/**
 * mesh 5.22's per-load localisation, mirroring `webviewChrome.buildPreviewHtml`:
 * `<html lang>`, `data-locale` on `<body>` (non-English only, which is what
 * `webview/main.ts` feeds to `setRuntimeLocale`) and `localizeHtml` over the
 * body — never the head. English is the identity. Runs AFTER `applyRenderer`,
 * which requires a bare `<body>`.
 */
export function applyLocale(html: string, language: string): string {
  const lang = language.replace(/[^A-Za-z0-9_-]/g, "") || "en";
  const bodyAt = html.indexOf("<body");
  if (bodyAt < 0 || !/<html lang="[^"]*"/.test(html)) {
    throw new Error("mesh page: cannot apply the locale (no <html lang> or <body> found)");
  }
  const head = html.slice(0, bodyAt).replace(/<html lang="[^"]*"/, `<html lang="${lang}"`);
  let body = html.slice(bodyAt);
  if (lang.toLowerCase() !== "en") body = body.replace("<body", `<body data-locale="${lang}"`);
  return head + localizeHtml(body, pickCatalogue(language));
}
