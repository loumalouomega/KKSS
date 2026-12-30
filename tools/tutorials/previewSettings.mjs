// Offline gallery capture settings for solved results and mesh-only cards.
const setups = {
  cooling_wall: ['TEMPERATURE', 'front'],
  flexible_wall: ['VELOCITY', 'front'],
  pipe_flow: ['VELOCITY', 'front'],
  vectorized_cavity_gpu: ['VELOCITY', 'front'],
  vectorized_cavity_openmp: ['PRESSURE', 'front'],
  industrial_portal_2d: ['DISPLACEMENT', 'front'],
  industrial_hall_3d: ['DISPLACEMENT'],
  mac_donald_shock: ['HEIGHT', 'front'],
  backward_step: ['FREE_SURFACE_ELEVATION', 'front'],
  compressible_sod_shock_tube: ['DENSITY', 'front'],
  fluid_pumping_2D: ['LIQUID_PRESSURE', 'front'],
  structural: ['DISPLACEMENT', 'top'],
  double_arch: ['DISPLACEMENT', 'front'],
  hertz: ['DISPLACEMENT'],
  shallow_ironing_3D: ['DISPLACEMENT', 'front', 1],
  'shallow-water': ['HEIGHT', 'front'],
  'plate-hole': ['VON_MISES_STRESS', 'front'],
  'thermal-generation': ['TEMPERATURE'],
  'thermal-convective': ['TEMPERATURE'],
  'adaptive-l': ['DISPLACEMENT', 'front'],
  'thermal-stress-bimetal': ['DISPLACEMENT'],
  'thermal-stress-free': ['DISPLACEMENT'],
  'thermal-stress-clamped': ['VON_MISES_STRESS'],
  body_fitted_cylinder_100Re: ['VELOCITY', 'front', 2],
  low_mach_thermally_driven_cavity: ['TEMPERATURE', 'front'],
  press_fit_2D: ['DISPLACEMENT', 'front', 1],
  press_fit_3D: ['DISPLACEMENT'],
  self_contact: ['DISPLACEMENT'],
  consolidation_2D: ['LIQUID_PRESSURE', 'front'],
  undrained_soil_column_2D: ['LIQUID_PRESSURE', 'front'],
  naca0012_potential_incompressible_flow: ['PRESSURE_COEFFICIENT', 'front'],
  naca0012_transonic_scheme: ['VELOCITY', 'front'],
  beam_roll_up: ['DISPLACEMENT', 'front'],
  beam_nonlinear_cantilever3D_bathe: ['DISPLACEMENT'],
  truss_snap_through: ['DISPLACEMENT', 'front'],
  beam_nonlinear_cantilever: ['DISPLACEMENT', 'front'],
  beam_eigenvalue_analysis: ['1_EigenFrequency_[Hz]_0.559591_DISPLACEMENT', 'front'],
  solitary_wave: ['FREE_SURFACE_ELEVATION', 'front'],
  'shake-table': ['DISPLACEMENT'],
  'eigen-coarse': [],
  'eigen-fine': [],
  'eigen-free-free': [],
  'buoyancy-cavity': [],
  'conjugate-channel': [],
};

// Display magnification only. Keep large sliding and folding at true scale.
const warp = {
  industrial_portal_2d: 20,
  industrial_hall_3d: 20,
  structural: 1000,
  'thermal-stress-bimetal': 2,
  'thermal-stress-free': 100,
  'thermal-stress-clamped': 250,
  'shake-table': 250000,
  'plate-hole': 200,
  'adaptive-l': 15,
  double_arch: 25,
  shallow_ironing_3D: 4,
  beam_nonlinear_cantilever: 500,
  beam_eigenvalue_analysis: 5,
};

// Stress supplies colour only. A modal result uses its own displacement vector.
export const previewSettings = Object.fromEntries(
  Object.entries(setups).map(([id, [field, view, zoom = 0]]) => {
    const vector = field?.endsWith('DISPLACEMENT') ? field
      : field === 'VON_MISES_STRESS' ? 'DISPLACEMENT' : undefined;
    const modes = vector ? ['Deformed', 'Contour'] : ['Contour'];
    return [id, { field, view, zoom, modes, vector, scale: warp[id] ?? 1 }];
  }),
);
