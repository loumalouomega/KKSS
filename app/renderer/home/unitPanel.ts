/** Home's unit converter: a pure front end over app/shared/units.ts. */
import { t } from "../../shared/i18n";
import { convertUnit, DIMENSIONS, isTemperature, unitDimension, unitsOfDimension } from "../../shared/units";

/** Significant digits that keep 145.0377 readable and 1e-9 exact. */
export function formatResult(value: number): string {
  return String(Number(value.toPrecision(10)));
}

const DIMENSION_LABELS: Record<string, string> = {
  pressure: "Pressure", velocity: "Velocity", length: "Length", force: "Force", area: "Area",
  volume: "Volume", mass: "Mass", density: "Density", time: "Time", energy: "Energy",
  power: "Power", temperature: "Temperature",
};

export function setupUnitPanel(): void {
  const value = document.getElementById("unit-value") as HTMLInputElement | null;
  if (!value) return;
  const from = document.getElementById("unit-from") as HTMLSelectElement;
  const to = document.getElementById("unit-to") as HTMLSelectElement;
  const kind = document.getElementById("unit-kind") as HTMLSelectElement;
  const kindLabel = document.getElementById("unit-kind-label") as HTMLElement;
  const output = document.getElementById("unit-output") as HTMLOutputElement;
  const copy = document.getElementById("unit-copy") as HTMLButtonElement;

  for (const dimension of DIMENSIONS) {
    const group = document.createElement("optgroup");
    group.label = t(DIMENSION_LABELS[dimension] as Parameters<typeof t>[0]);
    for (const unit of unitsOfDimension(dimension)) group.append(new Option(unit, unit));
    from.append(group);
  }
  let shown = "";

  /** `To` only offers units of the same kind as `From`, so a mismatch cannot be picked. */
  function fillTo(): void {
    const dimension = unitDimension(from.value)!;
    const previous = to.value;
    to.replaceChildren(...unitsOfDimension(dimension).map((unit) => new Option(unit, unit)));
    const first = unitsOfDimension(dimension).find((unit) => unit !== from.value);
    to.value = unitsOfDimension(dimension).includes(previous) && previous !== from.value ? previous : first ?? from.value;
    kindLabel.hidden = !isTemperature(from.value);
  }

  function update(): void {
    shown = "";
    copy.disabled = true;
    const text = value!.value.trim().replace(",", ".");
    const number = text === "" ? NaN : Number(text);
    if (!Number.isFinite(number)) { output.textContent = t("Enter a number."); return; }
    const result = convertUnit(number, from.value, to.value, isTemperature(from.value) ? (kind.value as "reading" | "difference") : undefined);
    shown = formatResult(result.result);
    copy.disabled = false;
    output.textContent = `${text} ${from.value} = ${shown} ${to.value}`;
  }

  from.value = "MPa";
  fillTo();
  to.value = "Pa";
  from.addEventListener("change", () => { fillTo(); update(); });
  for (const el of [to, kind]) el.addEventListener("change", update);
  value.addEventListener("input", update);
  copy.addEventListener("click", () => {
    if (!shown) return;
    void navigator.clipboard.writeText(shown).then(
      () => { copy.textContent = t("Copied"); setTimeout(() => { copy.textContent = t("Copy"); }, 1500); },
      () => { output.textContent = t("Could not copy. Select the result and copy it."); },
    );
  });
  update();
}
