/** Tags generated from each tutorial's case files (tools/tutorials/tags.mjs). */
import tags from "./tutorialTags.json";

// These contact cases live in the separately pinned KKSS-Examples repository.
const contactTags: Record<string, string[]> = {
  press_fit_2D: ["frictional", "hyperelastic", "mortar", "2d", "static", "quadrilateral", "plane strain"],
  press_fit_3D: ["frictional", "hyperelastic", "mortar", "3d", "static", "hexahedron"],
  self_contact: ["self-contact", "frictionless", "mortar", "3d", "static", "tetrahedron", "linear elastic"],
  double_arch: ["hyperelastic", "frictional", "frictionless", "mortar", "3d", "static", "hexahedron", "prescribed displacement"],
  hertz: ["contact pressure", "frictionless", "linear elastic", "mortar", "3d", "static", "hexahedron", "surface load"],
  shallow_ironing_3D: ["sliding", "frictionless", "hyperelastic", "mortar", "3d", "static", "hexahedron", "prescribed displacement"],
};

export function tutorialTags(id: string): string[] {
  return (tags as Record<string, string[]>)[id] ?? contactTags[id] ?? [];
}
