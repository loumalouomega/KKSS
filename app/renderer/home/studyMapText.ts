import { t, translate } from "../../shared/i18n";

export interface StudyMapValue { nodes?: { kind: string; label: string; state: string; reason?: string }[] }

/** The study map as lines of text: the state is always a word, never only a colour. */
export function studyMapText(value: StudyMapValue): string {
  const state: Record<string, string> = { current: t("up to date"), "out-of-date": t("out of date"), missing: t("missing"), unknown: t("cannot tell") };
  const kind: Record<string, string> = { geometry: t("Geometry"), mesh: t("Mesh"), case: t("Case"), run: t("Run"), study: t("Copy") };
  return (value.nodes ?? []).map(n => `${kind[n.kind] ?? n.kind}: ${n.label} — ${state[n.state] ?? n.state}${n.reason ? `\n    ${n.reason}` : ""}`).join("\n");
}

export interface TutorialValue { steps?: { title: string; status: string; detail?: string }[] }

/** Tutorial steps as lines of text, the state as a word. */
export function tutorialText(value: TutorialValue): string {
  const state: Record<string, string> = { done: t("done"), todo: t("to do"), wrong: t("wrong"), "check-yourself": t("check this yourself") };
  return (value.steps ?? []).map((s, i) => `${i + 1}. ${translate(s.title)} — ${state[s.status] ?? s.status}${s.detail ? `\n    ${s.detail}` : ""}`).join("\n");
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
