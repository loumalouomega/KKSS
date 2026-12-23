/** app__convert_units: the Home converter's table, for the assistant (read-only). */
import type { AppTool } from "../chat/appTools";
import { convertUnit, type TemperatureKind } from "../../../shared/units";

export function unitConversionTool(): AppTool {
  return {
    name: "app__convert_units",
    description:
      "Read-only engineering unit conversion with the same table as the Home converter (pressure, density, length, force, mass, velocity, area, volume, time, energy, power and temperature). Units of different kinds are refused. Temperatures need temperatureKind: a reading (20 degC = 293.15 K) or a difference (a 20 degC rise = 20 K). Use it instead of converting in your head.",
    inputSchema: {
      type: "object",
      properties: {
        value: { type: "number" },
        from: { type: "string", description: "e.g. MPa, psi, g/cm^3, degC" },
        to: { type: "string" },
        temperatureKind: { type: "string", enum: ["reading", "difference"] },
      },
      required: ["value", "from", "to"],
      additionalProperties: false,
    },
    async invoke(args) {
      const kind = args.temperatureKind;
      if (kind !== undefined && kind !== "reading" && kind !== "difference") throw new Error("temperatureKind must be reading or difference.");
      return convertUnit(args.value as number, String(args.from), String(args.to), kind as TemperatureKind | undefined);
    },
  };
}
