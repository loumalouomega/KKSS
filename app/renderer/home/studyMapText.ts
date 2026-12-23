import { t } from "../../shared/i18n";

export interface StudyMapValue { nodes?: { kind: string; label: string; state: string; reason?: string }[] }

/** The study map as lines of text: the state is always a word, never only a colour. */
export function studyMapText(value: StudyMapValue): string {
  const state: Record<string, string> = { current: t("up to date"), "out-of-date": t("out of date"), missing: t("missing"), unknown: t("cannot tell") };
  const kind: Record<string, string> = { geometry: t("Geometry"), mesh: t("Mesh"), case: t("Case"), run: t("Run"), study: t("Copy") };
  return (value.nodes ?? []).map(n => `${kind[n.kind] ?? n.kind}: ${n.label} — ${state[n.state] ?? n.state}${n.reason ? `\n    ${n.reason}` : ""}`).join("\n");
}
