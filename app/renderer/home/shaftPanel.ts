/** Home's stepped-shaft check: a form and moment diagram over shaftCheck.ts. */
import { checkShaft, type ShaftInput } from "../../main/services/workflows/shaftCheck";
import { t } from "../../shared/i18n";

/** One pair of numbers per line, separated by spaces or a semicolon. */
export function parsePairs(text: string): [number, number][] {
  return text.split("\n").map(l => l.trim()).filter(Boolean).map(line => {
    const parts = line.split(/[\s;x×]+/).map(p => Number(p.replace(",", ".")));
    if (parts.length !== 2 || !parts.every(Number.isFinite)) throw new Error(t("Give two numbers per line: {0}", { 0: line }));
    return parts as [number, number];
  });
}

/** The bending-moment diagram, straight between stations as it is between point loads. */
export function momentSvg(stations: readonly { x: number; moment: number }[], length: number): string {
  const peak = Math.max(...stations.map(s => Math.abs(s.moment)));
  const x = (v: number) => (10 + (v / length) * 300).toFixed(2);
  const y = (v: number) => (60 - (peak ? v / peak : 0) * 45).toFixed(2);
  const points = stations.map(s => `${x(s.x)},${y(s.moment)}`).join(" ");
  const label = `${t("Bending moment")}: ${Number(peak.toPrecision(6))}`;
  return `<svg viewBox="0 0 320 120" role="img" aria-label="${label}"><line class="shaft-axis" x1="10" y1="60" x2="310" y2="60"/><polyline class="shaft-moment" points="${points}"/><text class="shaft-label" x="10" y="115">${label}</text></svg>`;
}

export function setupShaftPanel(): () => ShaftInput | undefined {
  let current: ShaftInput | undefined;
  const root = document.getElementById("shaft-check");
  if (!root) return () => undefined;
  const field = <T extends HTMLElement>(id: string) => document.getElementById(`shaft-${id}`) as T;
  const output = field("output"), diagram = field("diagram");
  const update = (): void => {
    diagram.innerHTML = "";
    current = undefined;
    try {
      const support = field<HTMLSelectElement>("support").value;
      const segments = parsePairs(field<HTMLTextAreaElement>("segments").value).map(([length, diameter]) => ({ length, diameter }));
      const positions = field<HTMLInputElement>("positions");
      positions.disabled = support !== "simple";
      const at = positions.value.trim() ? parsePairs(positions.value)[0]! : [0, segments.reduce((a, s) => a + s.length, 0)] as [number, number];
      const yieldText = field<HTMLInputElement>("yield").value.trim().replace(",", ".");
      const torques = parsePairs(field<HTMLTextAreaElement>("torques").value).map(([position, torque]) => ({ position, torque }));
      const input: ShaftInput = {
        segments,
        supports: support === "simple" ? { type: "simple", positions: at } : { type: "clamped", end: support === "end" ? "end" : "start" },
        forces: parsePairs(field<HTMLTextAreaElement>("forces").value).map(([position, force]) => ({ position, force })),
        torques,
        ...(torques.length && support === "simple" ? { torqueReactionAt: at[0] } : {}),
        ...(yieldText ? { yieldStress: Number(yieldText) } : {}),
      };
      const result = checkShaft(input);
      current = input;
      const n = (v: number) => String(Number(v.toPrecision(5)));
      output.textContent = [
        ...result.reactions.map(r => t("Support at {0}: force {1}", { 0: n(r.x), 1: n(r.force) })),
        t("Largest moment {0}, largest torque {1}", { 0: n(result.maximum.moment), 1: n(result.maximum.torque) }),
        t("Largest von Mises stress {0} at {1} (diameter {2})", { 0: n(result.maximum.vonMises), 1: n(result.maximum.at), 2: n(result.maximum.diameter) }),
        ...(result.maximum.fractionOfYield === undefined ? [] : [t("That is {0}% of the yield stress.", { 0: n(100 * result.maximum.fractionOfYield) })]),
        t("Advice only: no stress concentration at the steps, no fatigue."),
      ].join("\n");
      diagram.innerHTML = momentSvg(result.stations, result.length);
    } catch (error) {
      output.textContent = error instanceof Error ? error.message : String(error);
    }
  };
  root.addEventListener("input", update);
  root.addEventListener("change", update);
  update();
  return () => current;
}
