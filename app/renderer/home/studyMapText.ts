import { t, translate } from "../../shared/i18n";

export interface StudyMapValue { nodes?: { kind: string; label: string; state: string; reason?: string; fix?: string }[] }

/** The study map as a tree: geometry, then what is built on it. A state is a word, never only a colour. */
export function renderStudyMap(host: HTMLElement, value: StudyMapValue, fix: (tool: string) => void): void {
  const state: Record<string, string> = { current: t("up to date"), "out-of-date": t("out of date"), missing: t("missing"), unknown: t("cannot tell") };
  const kind: Record<string, string> = { geometry: t("Geometry"), mesh: t("Mesh"), case: t("Case"), run: t("Run"), study: t("Copy") };
  const depth: Record<string, number> = { geometry: 0, mesh: 1, case: 2, run: 3, study: 3 };
  host.replaceChildren(...(value.nodes ?? []).map(node => {
    const row = document.createElement("div");
    row.className = `map-node map-depth-${depth[node.kind] ?? 0}`;
    const text = document.createElement("span");
    text.textContent = `${kind[node.kind] ?? node.kind}: ${node.label} — ${state[node.state] ?? node.state}${node.reason ? `\n${node.reason}` : ""}`;
    row.append(text);
    if (node.fix) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn-link";
      button.textContent = node.fix === "app__study_relink_source" ? t("Relink geometry") : t("Plan run");
      button.addEventListener("click", () => fix(node.fix!));
      row.append(button);
    }
    return row;
  }));
}

export interface TutorialValue { tutorial?: string; title?: string; steps?: { title: string; args?: string[]; status: string; detail?: string }[] }

/** Tutorial steps as lines of text, the state as a word. */
export function tutorialText(value: TutorialValue): string {
  const state: Record<string, string> = { done: t("done"), todo: t("to do"), wrong: t("wrong"), "check-yourself": t("check this yourself") };
  const heading = value.title ? `${translate(value.title)}\n` : "";
  return heading + (value.steps ?? []).map((s, i) => `${i + 1}. ${translate(s.title, Object.fromEntries((s.args ?? []).map((a, n) => [n, translate(a)])))} — ${state[s.status] ?? s.status}${s.detail ? `\n    ${s.detail}` : ""}`).join("\n");
}

export interface DifferenceValue { base?: number; other?: number; totalPercent?: number | null; combinedPercent?: number | null; changes?: { label: string; percent: number | null; reason?: string }[] }

export function differenceText(value: DifferenceValue): string {
  const percent = (v: number | null | undefined) => v === null || v === undefined ? "?" : `${v > 0 ? "+" : ""}${Number(v.toPrecision(4))}%`;
  return [
    t("Base {0}, other {1}: {2}", { 0: String(value.base), 1: String(value.other), 2: percent(value.totalPercent) }),
    ...(value.changes ?? []).map(c => `${c.label}: ${percent(c.percent)}${c.reason ? ` (${c.reason})` : ""}`),
    t("Only together: {0}", { 0: percent(value.combinedPercent) }),
  ].join("\n");
}

export interface ProbeValue { quantities?: { quantity: string; verdict: string; detail: string }[] }

/** The long-study check, one quantity per block, the verdict as words. */
export function probeText(value: ProbeValue): string {
  const verdict: Record<string, string> = { "looks-ready": t("looks ready"), noisy: t("noisy"), "not-smooth": t("not smooth"), "no-effect": t("not affected"), "not-judged": t("not judged") };
  const rows = value.quantities ?? [];
  if (!rows.length) return t("No saved quantity to judge. Evaluate the same quantity on the latest run and on the three extra runs.");
  return [...rows.map(r => `${r.quantity}: ${verdict[r.verdict] ?? r.verdict}\n${r.detail}`), t("Looks ready speaks only for these four solves.")].join("\n\n");
}
