/**
 * Report figures and the saved report definition (roadmap items 22a/d, pure).
 *
 * A study's `reportDefinition` lists the figures its exports render: mesh
 * results through the headless `mesh__view_render`, geometry through
 * `cad__render_snapshot`. Rendering happens in the workflow service (it owns
 * the MCP calls and the result revisions); this module owns the definition's
 * shape, the captions, and the HTML section. A figure that cannot be
 * rendered is a named gap with its reason — never a blank image, never a
 * stale picture presented as current: every caption names the source file,
 * its content revision, and (for mesh) the frame the renderer reported, so
 * a figure rendered from older bytes is detectable in the export itself.
 */
import type { ReportFigureDef, StudyReportDefinition } from "./contracts";

const str = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const text = v.trim().slice(0, max);
  return text || undefined;
};

/** The definition as stored, sanitized the same way everywhere it enters.
 *  Invalid figures (unknown source, unusable frame) are dropped. */
export function sanitizeReportDefinition(raw: unknown): StudyReportDefinition {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const rawFigures = (raw as Record<string, unknown>).figures;
  if (!Array.isArray(rawFigures)) return {};
  const figures: ReportFigureDef[] = [];
  for (const item of rawFigures) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    if (r.source !== "mesh" && r.source !== "cad") continue;
    const fig: ReportFigureDef = { source: r.source };
    const label = str(r.label, 120);
    if (label) fig.label = label;
    const template = str(r.template, 120);
    if (template) fig.template = template;
    const view = str(r.view, 60);
    if (view) fig.view = view;
    const field = str(r.field, 80);
    if (field) fig.field = field;
    const component = str(r.component, 80);
    if (component) fig.component = component;
    if (r.frame !== undefined) {
      if (typeof r.frame !== "number" || !Number.isSafeInteger(r.frame) || r.frame < 0) continue;
      fig.frame = r.frame;
    }
    figures.push(fig);
    if (figures.length >= 10) break;
  }
  return figures.length ? { figures } : {};
}

export interface RenderedFigure {
  label: string;
  caption: string;
  status: "rendered" | "unavailable";
  reason?: string;
  /** `data:image/png;base64,…` — present only when rendered. */
  imageDataUrl?: string;
}

export interface FigureCaptionFacts {
  /** Result/source file name (basename only — captions stay portable). */
  fileName: string;
  /** Content revision of that file (hex sha256). */
  revision: string;
  /** Renderer-reported series frame (mesh), when it reported one. */
  frame?: number;
  steps?: number;
  stepLabel?: string;
  /** Where the view came from (saved sidecar, template, …), when reported. */
  viewSource?: string;
}

/** The caption under one figure: what it shows, from which bytes, at which
 *  frame. Only facts the caller actually holds are stated. */
export function figureCaption(def: ReportFigureDef, facts: FigureCaptionFacts): string {
  const parts = [def.label ?? (def.source === "mesh" ? "Result view" : "Model view")];
  if (def.field || def.component) {
    parts.push(`field ${def.field ?? "?"}${def.component ? `/${def.component}` : ""} as configured in the report definition`);
  }
  parts.push(`from ${facts.fileName}`);
  parts.push(`revision ${facts.revision.slice(0, 12)}`);
  if (facts.frame !== undefined) {
    parts.push(`frame ${facts.frame}${facts.steps !== undefined ? ` of ${facts.steps}` : ""}${facts.stepLabel ? ` (${facts.stepLabel})` : ""}`);
  }
  if (facts.viewSource) parts.push(`view: ${facts.viewSource}`);
  return parts.join(" — ");
}

const escapeHtml = (v: string): string =>
  v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The Figures section for an export HTML: rendered images with captions, and
 *  named gaps with their reasons where a render was unavailable. */
export function figuresHtml(figures: readonly RenderedFigure[]): string {
  if (figures.length === 0) return "";
  const items = figures.map(f => f.status === "rendered" && f.imageDataUrl
    ? `<figure><img alt="${escapeHtml(f.label)}" src="${escapeHtml(f.imageDataUrl)}"><figcaption>${escapeHtml(f.caption)}</figcaption></figure>`
    : `<p><strong>${escapeHtml(f.label)}</strong> — unavailable: ${escapeHtml(f.reason ?? "not rendered")}. ${escapeHtml(f.caption)}</p>`);
  return `<h2>Figures</h2>${items.join("")}`;
}
