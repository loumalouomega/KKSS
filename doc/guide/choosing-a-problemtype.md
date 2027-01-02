# Which problemtype for which problem

Start from the question, not the application name. Each row names the built-in problemtype whose form you fill in, what fidelity that choice buys, what it needs installed, and a tutorial that shows it end to end. The table is generated from the problemtype catalog, so a renamed or removed problemtype breaks the docs test rather than this page.

<!-- reference:problemtype-chooser:begin -->

| Problem | Problemtype | Fidelity | Needs | Tutorial |
| --- | --- | --- | --- | --- |
| Will this bracket bend, yield or resonate? | `structural` | Linear/nonlinear solid mechanics; verified against beam theory in the tutorial | Standard Kratos application set | [tutorial-structural](/guide/tutorial-structural) |
| What are its first mode shapes and frequencies? | `structural` | Eigenvalue analysis on the structural case | Standard Kratos application set | [tutorial-eigen](/guide/tutorial-eigen) |
| Does this building or rack withstand an earthquake? | `structural` | Peaks of the vibration modes from a response spectrum (EN 1998-1 or a table), linear | Standard Kratos application set | — |
| How does air or water flow through this passage? | `fluid` | Incompressible Navier–Stokes, laminar model | FluidDynamicsApplication | [tutorial-fluid](/guide/tutorial-fluid) |
| Turbulent flow past an obstacle — separation and wake? | `rans` | RANS with k–ε/k–ω SST turbulence models | FluidDynamics + turbulence applications | [tutorial-rans](/guide/tutorial-rans) |
| Gas at speed, compressibility matters (low supersonic)? | `compressibleFluid` | Compressible potential-flow formulation | CompressiblePotentialFlowApplication | — |
| Free-surface or two-fluid sloshing/breaking? | `freeSurface` | VOF-style free surface on the fluid solver | FluidDynamicsApplication | — |
| Two fluids that must not mix (dam break, tanks)? | `twoFluids` | Two-fluid level-set formulation | FluidDynamicsApplication | [tutorial-two-fluids](/guide/tutorial-two-fluids) |
| How hot does this part get? | `convectionDiffusion` | Transient/stable heat conduction with convection boundaries | ConvectionDiffusionApplication | [tutorial-thermal](/guide/tutorial-thermal) |
| What is the capacitance, or how strong is the electric field? | `electrostatics` | Steady field between electrodes, with several dielectrics | ConvectionDiffusionApplication | [tutorial-two-spheres](/guide/tutorial-two-spheres) |
| How hot does a conductor get from its current? | `jouleHeating` | Direct current, steady or over time, with a resistance that depends on temperature | ConvectionDiffusionApplication | [tutorial-heated-wire](/guide/tutorial-heated-wire) |
| A heated plate in still air — natural convection? | `buoyancy` | Boussinesq natural convection | FluidDynamicsApplication | — |
| Chip on a heatsink in a duct — conjugate heat transfer? | `conjugateHeatTransfer` | Coupled fluid/solid thermal solve | FluidDynamics + ConvectionDiffusion applications | — |
| How do heat and deformation affect each other? | `thermoMechanical` | Two-way thermal and structural coupling on a shared mesh | StructuralMechanics + ConvectionDiffusion applications | — |
| Lift on a wing in inviscid flow? | `potentialFlow` | Potential flow (no stall, no viscous drag — stated on the tutorial page) | PotentialFlowApplication | [tutorial-potential-flow](/guide/tutorial-potential-flow) |
| Shallow water, floods, dam-break depth? | `shallowWater` | Shallow-water equations | ShallowWaterApplication | [tutorial-shallow-water](/guide/tutorial-shallow-water) |
| A flexible wall in a flow channel (FSI)? | `fsi` | Partitioned ALE fluid–structure coupling (Mok benchmark tutorial) | FSIApplication | [tutorial-fsi](/guide/tutorial-fsi) |
| Couple two existing solvers weakly? | `cosim` | Weak/strong CoSimulation coupling over interfaces | CoSimulationApplication | [tutorial-cosimulation](/guide/tutorial-cosimulation) |
| What happens when particles hit something that bends? | `demStructure` | DEM particles and a moving shell or solid, coupled every step | DEMApplication, StructuralMechanicsApplication, CoSimulationApplication, MappingApplication | [tutorial-ball-on-plate](/guide/tutorial-ball-on-plate) |
| Many queries of a trained case, fast? | `romStructural` | POD-Galerkin ROM trained over sampled case values | RomApplication (+ TensorFlow only for ANN decoders) | — |
| Lighten this part under load (topology/shape)? | `optimization` | Structural optimization on design fields | StructuralMechanicsApplication | — |
| A wind-tunnel virtual test of a body? | `fluid` | Wind-tunnel wizard case on the fluid/RANS solvers | FluidDynamicsApplication | [tutorial-wind-tunnel](/guide/tutorial-wind-tunnel) |
| Granular material, particles over walls? | `dem` | DEM with FEM walls | DEMApplication | — |
| Large-deformation soil/impact (MPM)? | `mpm` | Material Point Method | MPMApplication | — |
| Something this list does not cover | — | — | See Known limitations; a workspace `.js`/`.py` problemtype can add one | — |

<!-- reference:problemtype-chooser:end -->

## Four-step recipes

1. **Build or attach geometry.** In Pre-Processing, model or repair the shape, name Parts for every region a boundary condition will need, and mesh from the FE Mesh panel — or attach an existing `.mdpa`.
2. **Attach and generate.** **Attach mesh** on Home records the mesh revision and imports an adjacent case setup; in Post-Processing pick the problemtype above, assign its Conditions and materials to SubModelParts, and **Generate**.
3. **Plan, then run.** Home's **Plan run** preview shows every task (isolated run directories, thread/MPI allocation, output estimate) before anything is persisted; **Persist paused plan** stores it, **Start plan** launches exactly that revision.
4. **Review before believing.** **Review run** states convergence from the solver's own monitor — never from process exit — with quantities, mesh quality and the model's assumptions beside the numbers. Export it when the answer has to travel.

Problems the table does not cover — coupled thermo-mechanics beyond the built-ins, a solver KKSS does not generate for, radiation-dominated heat transfer — are listed plainly in [Known limitations](/guide/known-limitations); a workspace `.js`/`.py` problemtype (see [Assistant and MCP](/guide/problemtypes#assistant-and-mcp)) is how a new one gets added without forking the app.
