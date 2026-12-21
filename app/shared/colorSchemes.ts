/** Chrome only. The scene, result scales and diagnostic colours stay independent. */
export const COLOR_SCHEMES = ["ocean", "jade", "violet", "copper", "graphite", "custom", "classic"] as const;
export type ColorScheme = (typeof COLOR_SCHEMES)[number];

const accents = {
  // Light / dark
  ocean: ["#1565c8", "#79baff"],
  jade: ["#007459", "#67e4bd"],
  violet: ["#693ac0", "#bea0ff"],
  copper: ["#a8440d", "#ffac72"],
  graphite: ["#34363b", "#e0e1e6"],
} as const;

function luminance(hex: string): number {
  const values = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
}

export function chromePalette(scheme: ColorScheme, kind: string, custom: string) {
  if (scheme === "classic" || (kind !== "vscode-dark" && kind !== "vscode-light")) return undefined;
  const dark = kind === "vscode-dark";
  const accent = scheme === "custom" ? custom : accents[scheme][dark ? 1 : 0];
  const brightness = luminance(accent);
  // A custom accent can be nearly identical to the surrounding surface.
  const link = dark ? (brightness < 0.35 ? "#e5ebf5" : accent) : brightness > 0.14 ? "#172335" : accent;
  return { accent, link, onAccent: brightness > 0.179 ? "#000000" : "#ffffff" };
}
