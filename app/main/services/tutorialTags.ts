/** Tags generated from each tutorial's case files (tools/tutorials/tags.mjs). */
import tags from "./tutorialTags.json";

// These cases live in the separately pinned KKSS-Examples repository.
const nativeTags: Record<string, string[]> = {
  cooling_wall: ["2d", "transient", "convection", "heat flux", "temperature", "slab"],
  flexible_wall: ["2d", "transient", "FSI", "fluid structure interaction", "MVQN", "displacement"],
  pipe_flow: ["3d", "transient", "CFD", "Poiseuille", "pressure drop", "viscous"],
  vectorized_cavity_gpu: ["2d", "transient", "incompressible", "RK4", "CUDA", "CuPy", "float32"],
  vectorized_cavity_openmp: ["2d", "transient", "incompressible", "RK4", "CPU", "float32"],
  industrial_portal_2d: ["2d", "beam", "steel", "portal", "snow", "wind"],
  industrial_hall_3d: ["3d", "beam", "steel", "portal", "bracing", "truss", "snow", "wind"],
  timoshenko_box: ["3d", "beam", "bending", "axial", "hollow section"],
  timoshenko_cantilever: ["2d", "beam", "shear", "cantilever"],
  timoshenko_deep: ["2d", "beam", "shear", "deep"],
  timoshenko_portal: ["2d", "beam", "frame", "ipe"],
  timoshenko_reinforced: ["2d", "beam", "composite", "reinforced concrete", "steel"],
  timoshenko_shaft: ["3d", "beam", "shaft", "torsion"],
  timoshenko_supported: ["2d", "beam", "ipe", "bending moment"],
  mac_donald_shock: ["2d", "transient", "hydraulics", "channel", "discharge", "water depth"],
  backward_step: ["2d", "transient", "hydraulics", "free surface", "reflection", "channel"],
  compressible_sod_shock_tube: ["2d", "transient", "compressible", "euler", "density", "riemann"],
  fluid_pumping_2D: ["2d", "transient", "soil", "injection", "pore pressure", "elastic joints"],
  beam_nonlinear_cantilever3D_bathe: ["3d", "static", "nonlinear", "beam", "torsion", "point load"],
  truss_snap_through: ["3d", "static", "nonlinear", "truss", "symmetry", "prescribed displacement"],
  press_fit_2D: ["frictional", "hyperelastic", "mortar", "2d", "static", "quadrilateral", "plane strain"],
  press_fit_3D: ["frictional", "hyperelastic", "mortar", "3d", "static", "hexahedron"],
  self_contact: ["self-contact", "frictionless", "mortar", "3d", "static", "tetrahedron", "linear elastic"],
  double_arch: ["hyperelastic", "frictional", "frictionless", "mortar", "3d", "static", "hexahedron", "prescribed displacement"],
  hertz: ["contact pressure", "frictionless", "linear elastic", "mortar", "3d", "static", "hexahedron", "surface load"],
  shallow_ironing_3D: ["sliding", "frictionless", "hyperelastic", "mortar", "3d", "static", "hexahedron", "prescribed displacement"],
};

export function tutorialTags(id: string): string[] {
  return (tags as Record<string, string[]>)[id] ?? nativeTags[id] ?? [];
}
