# Kratos Problemtypes

The **Problemtype** sidebar section turns the loaded mesh into a runnable Kratos case: pick a built-in, assign conditions and materials to SubModelParts, and **Generate** writes everything the solver needs next to the mesh — then **Run** starts it as a tracked process. The mesh need not be an `.mdpa`: any other format is converted to a `<name>_case.mdpa` case mesh on Generate, since the solver reads `.mdpa`. Not sure which built-in fits your question? Start from [Which problemtype for which problem](/guide/choosing-a-problemtype).

Your form choices are auto-saved to `<name>.kratoscase.json` beside the mesh and restored the next time you open the preview. In KKSS, **Run** is enabled only when the selected case's manual interpreter, required Kratos applications and case directory pass the environment check, and it repeats that check before dispatch. Kratos itself isn't bundled — point Settings at a local install or rely on a pip-installed `KratosMultiphysics` on PATH.

## The built-in catalog

Twenty-four built-ins ship with the app, grouped by family in the Problemtype dropdown. Single-physics problemtypes track [GiDInterface](https://github.com/KratosMultiphysics/GiDInterface); the coupled, reduced-order and optimization families are described in their own sections below. `structural` additionally covers eigenvalue and harmonic analyses through its solver-type field, and `rans` adds the k-epsilon, k-omega and k-omega SST wall-function models.

| Family | Problemtype (`id`) | Kratos application(s) |
|---|---|---|
| Solids & structures | [**Structural Mechanics**](tutorial-structural) (`structural`) | StructuralMechanicsApplication |
| Solids & structures | **Discrete Element Method** (`dem`) | DEMApplication |
| Solids & structures | **Material Point Method** (`mpm`) | MPMApplication |
| Solids & structures | **GeoMechanics (U-Pw)** (`geomechanics`) — soil consolidation, seepage and staged excavation | GeoMechanicsApplication |
| Fluids | [**Fluid Dynamics**](tutorial-fluid) (`fluid`) | FluidDynamicsApplication |
| Fluids | [**Compressible Fluid**](https://github.com/KratosMultiphysics/Kratos/tree/master/applications/FluidDynamicsApplication) (`compressibleFluid`) | FluidDynamicsApplication |
| Fluids | [**Embedded Fluid**](https://github.com/KratosMultiphysics/Kratos/tree/master/applications/FluidDynamicsApplication) (`embeddedFluid`) | FluidDynamicsApplication |
| Fluids | [**Free Surface**](https://github.com/KratosMultiphysics/Kratos/tree/master/applications/FreeSurfaceApplication) (`freeSurface`) | FreeSurfaceApplication |
| Fluids | [**Turbulent Flow (RANS)**](tutorial-rans) (`rans`) | RANSApplication (+ LinearSolversApplication for the coupled solve) |
| Fluids | [**Two Fluids**](tutorial-two-fluids) (`twoFluids`) | FluidDynamicsApplication |
| Fluids | [**Potential Flow**](tutorial-potential-flow) (`potentialFlow`) | CompressiblePotentialFlowApplication |
| Fluids | [**Shallow Water**](tutorial-shallow-water) (`shallowWater`) | ShallowWaterApplication |
| Thermal | [**Convection-Diffusion**](tutorial-thermal) (`convectionDiffusion`) | ConvectionDiffusionApplication |
| Electric | [**Electrostatics**](tutorial-two-spheres) (`electrostatics`) — field, charge and capacitance | ConvectionDiffusionApplication |
| Electric | [**Resistive (Joule) heating**](tutorial-heated-wire) (`jouleHeating`) — conductors warmed by their current | ConvectionDiffusionApplication |
| Coupled physics | [**Buoyancy**](https://github.com/KratosMultiphysics/Kratos/tree/master/applications/ConvectionDiffusionApplication) (`buoyancy`) — Boussinesq natural convection | ConvectionDiffusionApplication + FluidDynamicsApplication |
| Coupled physics | [**Conjugate Heat Transfer**](https://github.com/KratosMultiphysics/Kratos/tree/master/applications/ConvectionDiffusionApplication) (`conjugateHeatTransfer`) — fluid + solid | ConvectionDiffusionApplication (+ fluid/solid participants) |
| Coupled physics | **Thermo-Mechanical** (`thermoMechanical`) — two-way coupling on a shared mesh | StructuralMechanicsApplication + ConvectionDiffusionApplication |
| Coupled physics | [**Fluid-Structure Interaction**](#coupled-simulations-fsi-and-cosimulation) (`fsi`) — see also the [Mok tutorial](tutorial-fsi) | FluidDynamics, StructuralMechanics, MeshMoving, Mapping |
| Coupled physics | [**Generic Coupling (CoSimulation)**](#coupled-simulations-fsi-and-cosimulation) (`cosim`) — see also the [weak-coupling tutorial](tutorial-cosimulation) | CoSimulation, FluidDynamics, StructuralMechanics, Mapping (+ MeshMoving with ALE) |
| Coupled physics | [**Particles on a structure**](tutorial-ball-on-plate) (`demStructure`) — balls, rocks or grains that hit something which bends | CoSimulation, DEM, StructuralMechanics, Mapping |
| Reduced-order models | [**ROM · Structural Mechanics**](#reduced-order-models) (`romStructural`) | StructuralMechanicsApplication + RomApplication |
| Reduced-order models | [**ROM · Convection-diffusion**](#reduced-order-models) (`romThermal`) | ConvectionDiffusionApplication + RomApplication |
| Reduced-order models | [**ROM · Fluid Dynamics**](#reduced-order-models) (`romFluid`) | FluidDynamicsApplication + RomApplication |
| Reduced-order models | [**ROM · Potential Flow**](#reduced-order-models) (`romPotentialFlow`) | CompressiblePotentialFlowApplication + RomApplication |
| Optimization | [**Structural Optimization**](#structural-optimization) (`optimization`) | OptimizationApplication |
| Workflow | [**Flowgraph**](mesh-mode#problemtypes-kratos-case-setup) (`flowgraph`) — node editor, UI-only | — |

A coupled problemtype has several **domains** (for example *Fluid* and *Structure*). For separate meshes, each domain has its own Parts condition, conditions, materials and mesh: Generate writes one `ProjectParameters.json` plus one mesh per physics (`<name>_Fluid.mdpa`, `<name>_Structural.mdpa`, …) sliced from the mesh you have open, and one materials file per domain.

**Thermo-Mechanical** uses a single mesh for both domains. At each structural time step, Kratos solves heat conduction first, then computes deformation from thermal strain. Motion feeds back into the thermal solve. Choose a thermal constitutive law and specify positive density, conductivity and specific heat. The staggered generator is solver-verified: a four-element steel bar reproduces free expansion (`αΔT = 1.2e-4`, max relative strain error `3.3e-8`, zero stress) and clamped thermal stress (`|σ| = EαΔT = 24 MPa`, zero relative error), refuses a plain elastic law by name for its missing `THERMAL_EXPANSION_COEFFICIENT`, and the shared-mesh steady 300→400 K case matches its linear field to `9e-5 K` with mean tip expansion `0.00068193 m` against the analytic `0.00068220 m` (0.04%). Sequential thermal loading means applying a temperature field as a load to a structural solve without the feedback loop; the two-way problemtype runs the staggered heat-then-structure exchange every step instead.

::: warning First-run rule for the newer families
Eleven worked cases are solver-verified end to end — [structural](tutorial-structural), [fluid](tutorial-fluid), [thermal](tutorial-thermal), [potential flow](tutorial-potential-flow), [shallow water](tutorial-shallow-water), [FSI](tutorial-fsi), [CoSimulation](tutorial-cosimulation), [RANS obstacle flow](tutorial-rans), [cantilever eigenmodes](tutorial-eigen), the [two-fluid dam break](tutorial-two-fluids) and the [virtual wind tunnel](tutorial-wind-tunnel) — see the [geometry-to-results tutorials](./tutorial-geometry-to-results) — and the Structural Optimization problemtype has a runnable real-world worked case in the section below. The two-fluid dam break needs a one-file alias for the stock Kratos 10.4.3 serial wrapper, which its page gives. The compressible, embedded, free-surface, buoyancy, conjugate-heat-transfer and ROM problemtypes follow their Kratos writers and applications, but no case of those was run here. Treat the first run as a check of the generated files: every generated driver checks that the Kratos applications the case needs can be imported before it starts, and **Run** asks the configured Python first, refusing with the missing applications named. MPM and DEM are not provided.
:::

## Setting up any case

1. Open the mesh and expand the **Problemtype** section. Pick a problemtype from the dropdown.
2. Under **Conditions**, assign the **Body / Parts** pseudo-condition to your domain SubModelPart(s) — it marks the computing domain and emits no process — then assign boundary conditions and loads to boundary SubModelParts. Each assignment shows its parameter fields inline.
3. Under **Materials**, assign a constitutive law to each Parts SubModelPart — or pick a **material preset** and let it fill the row.
4. Press **Generate case files**, then **Run case**. **Open results** opens the `vtk_output/` folder in the viewer.
5. Optionally, under **Output ▸ also export as**, pick other formats (`.xdmf`, `.pvd`, `.exo`, `.msh`, `.med`). When the run finishes KKSS converts its VTK frames to each of them automatically, into a folder beside — never inside — the solver output. The same conversion is on demand under **File ▸ Convert Results to Other Formats…** and, for the assistant, `mesh__case_export_results`; the choice is saved with the case (`output.exportFormats`).

Generate **refuses the case, writes nothing, and names what to fix** when anything is wrong: missing domain parts, unassigned interfaces, bad material values, unusable time stepping, dangling collection references (see below). The same checks run in the sidebar's **Preflight** card and in MCP `case_validate`, which additionally lists the Kratos `applications` the case needs and — with `checkInstall: true` — asks the configured Python which of them it cannot import. When **Additional solver settings** holds something, both also compare the case with the defaults of the installed Kratos and warn about keys it does not know, such as `max_iteraton`.

## Setup lists: responses, controls, parameters

The newer problemtypes configure repeatable lists — optimization **responses**, **controls** and **constraints**, ROM **parameters** — in a **Setup** stage rendered as collections:

- **Add** creates an entry of a chosen type with every field at its default; entries are named `base`, `base_2`, `base_3`, … Names are identifiers (letters, digits and `_`, never starting with a digit) because they reach Kratos as component names.
- **Renaming** an entry rewrites every dropdown that named it (the objective, the constraints), so a rename can never leave a dangling reference. A name that no longer exists is shown in red, and Generate refuses the case naming it.
- An entry with no parts is evaluated on the whole model part, unless its type requires SubModelParts — then Generate refuses it and says how many it needs.

![Structural Optimization Setup for the Kratos 3D-hook example: the responses, controls and constraints collections with a vertex-morphing control on the hook's own design_surface_1, beside the hook mesh](/screenshots/problemtype-optimization.png)

![The Setup collections close up: responses (mass, strain energy), the vertex-morphing control's filter and damping settings, and a gradient-projection constraint](/screenshots/problemtype-optimization-setup.png)

![Structural Optimization solver cards over the 3D hook: the primal analysis and the objective, algorithm, line-search and convergence sections](/screenshots/problemtype-optimization-algorithm.png)

## Coupled simulations: FSI and CoSimulation

**Fluid-Structure Interaction** (`fsi`, over the FSIApplication) nests both solvers in one `FsiAnalysis`; **Generic Coupling** (`cosim`, over the CoSimulationApplication) drives two separate solvers. Both are built from the [Fluid](tutorial-fluid) and [Structural Mechanics](tutorial-structural) problemtypes, so their fluid and structure fields, conditions and materials are the same ones those problemtypes use, prefixed per physics.

| | Fluid-Structure Interaction | Generic Coupling (CoSimulation) |
|---|---|---|
| Files | `ProjectParameters.json`, `MainKratos.py` | `ProjectParametersCoSim.json`, `ProjectParametersCFD.json`, `ProjectParametersCSM.json`, `MainKratosCoSim.py` |
| Coupling | always iterated (Dirichlet-Neumann with relaxation or quasi-Newton acceleration) | weak (one exchange per step) or strong (iterated to a criterion) |
| Fluid mesh | always moves (ALE mesh solver) | moves only when *Move the fluid mesh (ALE)* is on |

1. Open **one mesh that contains both bodies**. Assign each physics its body with *Fluid body* / *Structure body*, and its conditions as in the single-physics problemtype.
2. Mark the interface on **both** sides: a fluid-side SubModelPart (*FSI fluid interface* or *Coupling interface (fluid side)*) and a structure-side one. Several interface pairs are allowed; the n-th fluid side couples with the n-th structure side, in assignment order.
3. Assign materials to both bodies and generate. Generate writes one mesh per physics, sliced from the open mesh, and one materials file per physics.

Generate refuses a case whose domain has no body, whose interface side is not assigned, whose pair sides are assigned a different number of times, whose interface side carries no boundary cells of the right dimension (line conditions or elements in 2D, surface faces in 3D — a mapper needs geometry, so a node-only part is refused), whose pair sides do not overlap in space (bounding boxes compared within a millionth of the mesh diagonal — usually a wrong pairing order), or whose fluid time stepping is unusable. CoSimulation additionally refuses strong coupling without ALE mesh motion (the fluid would never see the structure's displacement), and an *ALE mesh displacement* assignment while ALE is off.

![CoSimulation Coupling card over the 3D hook: strong coupling with its iteration and tolerance settings, the MVQN accelerator, mapper and ALE mesh motion — the interface sides are the hook's load face and tip](/screenshots/problemtype-coupling.png)

The **Coupling** section of the CoSimulation problemtype:

- **Coupling** — *Weak* writes `coupled_solvers.gauss_seidel_weak`. *Strong* writes `coupled_solvers.gauss_seidel_strong` with **Max coupling iterations** (default 10) and one `relative_norm_previous_residual` criterion per interface pair on the fluid interface displacement (absolute and relative tolerance, default 1e-5 each).
- **Convergence accelerator** (strong coupling) — *MVQN* (default), *IQN-ILS*, *Aitken relaxation* or *None*, one per interface pair.
- **Predictor** — *Average value*, *Linear* or *None*.
- **Mapper** — nearest element (default), nearest neighbor, or barycentric.
- **Move the fluid mesh (ALE)** — the fluid participant becomes an `ale_fluid` solver (structural-similarity or Laplacian mesh motion). Its interfaces follow the structure; mark held boundaries with *ALE mesh displacement*.

The structure reads the fluid `REACTION` as its `POINT_LOAD` with the sign swapped and sends its `DISPLACEMENT` back. Both drivers write one record per coupled step to `kkss-convergence-v2.jsonl`, which the Kratos Runs view, the convergence plot and MCP `case_convergence` read like any other run (a completed *weak* run reports convergence as unavailable — it evaluates no criterion — never as converged).

Reference shapes: the FSI Mok benchmark documents under `https://github.com/KratosMultiphysics/Examples/blob/master/fluid_structure_interaction/validation/fsi_mok/source/` (`fsi_mok_Fluid.mdpa`, `fsi_mok_Structural.mdpa`, `ProjectParameters.json`) show the solver-side file layout Generate produces; the cylinder-cooling case under `https://github.com/KratosMultiphysics/Examples/blob/master/conjugate_heat_transfer/validation/cylinder_cooling_Re100_Pr2/source/` shows the conjugate-heat-transfer equivalent. In KKSS you start from one mesh holding both bodies rather than these per-physics files.

## Reduced-order models

The four **ROM** problemtypes train a reduced-order model with Kratos' [RomApplication](https://github.com/KratosMultiphysics/Kratos/tree/master/applications/RomApplication) `RomManager`: the full-order model (FOM) runs at sampled parameter values, a POD basis is built from the snapshots, an HROM integration domain is optionally selected, and the reduced models are tested against the FOM at further samples. Each is its physics problemtype unchanged — its forms, conditions and materials produce the full-order `ProjectParameters.json` — plus a **Reduced-order model** section, a **Sampling** section and a **Parameters** list. The ANN-enhanced decoder (which needs TensorFlow) is not offered.

1. Set up the full-order case as for its physics: parts, conditions, materials, time stepping. Keep VTK output on to have per-run results written.
2. Under **Parameters**, add one entry per value that varies. **Varies** lists every number of the case — section settings, condition values, material variables — grouped as in the sidebar. Give each a minimum and a maximum.
3. Under **Sampling**, pick how training and test points are drawn — Latin hypercube, Halton sequence, uniform random or a full grid — and how many. The same seed always gives the same points.
4. Under **Reduced-order model**, choose what to train (ROM, or ROM and HROM) and test, the projection (Galerkin, LSPG or Petrov–Galerkin), the SVD truncation tolerance, the snapshot interval and the HROM settings.

![ROM Structural Mechanics: the Reduced-order model, Sampling and Parameters sections over a structural full-order case](/screenshots/problemtype-rom.png)

Generate finds where each parameter lands by generating the case twice with two probe values and comparing the documents — a Young modulus lands in the materials file, a pressure in the matching load process — and the driver then writes exactly those values per sample. Generate refuses a case whose parameter names no value of the case, whose minimum is not below its maximum, whose value the solver never reads, which shares a value with another parameter, or which tests an HROM that is not trained.

| File | Contents |
|---|---|
| `ProjectParameters.json`, the materials file, the case mesh | the full-order case, as its physics problemtype writes it |
| `RomManagerParameters.json` | the manager's general parameters, every key written explicitly from the form |
| `RomSamples.json` | the parameter names and ranges, where each lands in the documents, and the training and test points |
| `MainKratosROM.py` | the driver: builds `RomManager` with the case's documents, updates them per sample, then fits and tests |

The driver writes `kkss-rom-progress.jsonl` (one line per analysis) and `kkss-rom-summary-v1.json` (modes, HROM counts, which stages ran); the materials file is restored after the run. **Stop** ends the current analysis cleanly; the summary then says the database is partial. A run of a ROM case shows a row such as *ROM 12 modes · HROM 340 el / 18 cond · 9/9 runs*, with **Plot ROM Singular Values** (normalized singular values vs mode index, log axis — how fast they fall tells how many modes the basis needs) and **Show HROM Elements** (a selection set over the reduced integration domain) in its context menu. MCP `case_rom` returns the same modes, singular values, HROM ids, samples and progress, and `case_status` carries a compact copy.

Worked inputs: `https://github.com/KratosMultiphysics/Examples/blob/master/rom_application/RomManager/` (`simple_structure_multiple_parameters.mdpa`, `ProjectParameters.json`, `StructuralMaterials.json`, `demo_rom_manager.py`) is the structural starting point the ROM problemtype mirrors; `https://github.com/KratosMultiphysics/Examples/blob/master/rom_application/RomManager_PotentialFlow/` holds the NACA potential-flow equivalents.

## Structural Optimization

The **Structural Optimization** problemtype writes a case for Kratos' [OptimizationApplication](https://github.com/KratosMultiphysics/Kratos/tree/master/applications/OptimizationApplication): the algorithm-based optimizer driven by `optimization_parameters.json` and `OptimizationAnalysis`. The primal analysis is set up exactly as in the [Structural Mechanics](tutorial-structural) problemtype, and the Setup lists on top of it describe the optimization problem: the **responses** it can measure, the **controls** it may change, and the **constraints** that must hold. The older ShapeOptimizationApplication is not targeted.

The primal must be **static**, and a **linear strain energy** response needs a **linear** primal with at least one load; Generate refuses the case otherwise. A new case has two responses: `mass` and `strain_energy`.

| Responses | Kratos response |
|---|---|
| Mass | `mass_response_function` (evaluated parts, perturbation size) |
| Linear strain energy | `linear_strain_energy_response_function` (evaluated on the primal) |
| Geometric centroid deviation | `geometric_centroid_deviation_response_function` |
| Discrete value residual | `discrete_value_residual_response_function` |

| Controls | Kratos control | What changes |
|---|---|---|
| Material property | `material.material_properties_control` | a property of the region's Properties (Young modulus, density, Poisson ratio, thickness) |
| Shell thickness | `thickness.shell_thickness_control` | shell thickness between two physical thicknesses, through filter + projection |
| Shape (vertex morphing) | `shape.vertex_morphing_shape_control` | node positions of the design surface, filtered, with optional damped parts and filter-based mesh motion |
| Topology (SIMP) | `material.simp_control` | element densities of a volume region through a projection |

A constraint names a response, a relation (`<=`, `<`, `=`, `>=`, `>`) and a reference: the response's **initial value**, or a **fixed value**. The objective's response may not also be a constraint. Steepest descent, Nesterov and Adam take no constraints; pick a projection algorithm (gradient projection, relaxed or momentum-relaxed variants) to use them. The initial step is in the units of the control — a Young modulus control needs a step comparable to the modulus.

### Solve half the section of a round part

For a shaft, pipe or vessel under a load that is the same all round, choose an **Axisymmetric** element formulation and mesh only half the section: the axis on Y, the radius along X. Line loads then act on the whole circumference and are entered in N/m², or as a **Total force**. The [stepped shaft](tutorial-stepped-shaft.md) is a worked example.

### Lighten a part and keep some of it

1. Pick **Topology (SIMP)** under **Controls** and assign the design region.
2. List the parts that must stay, such as the rims of bolt holes, under **Keep solid**. List the room a tool needs under **Keep empty**. Both must be SubModelParts of the design region.
3. Under **Constraints**, limit `mass` to a fixed value, such as half the part's mass.
4. Choose **Relaxed gradient projection**, minimise `strain_energy`, and start with an initial step of 0.05 and 40 iterations.

**Generate** names the share of the region that can change. It refuses a load or support in an empty region, and a mass limit that the solid parts alone exceed. In the [check](https://github.com/loumalouomega/KKSS-Problemtypes/blob/master/doc/guide/optimization.md), a cantilever keeps the ring around its hole full and a box empty, and comes within 2% of its mass limit.

| File | Contents |
|---|---|
| `optimization_parameters.json` | `problem_data`, the model part, the primal analysis (`kratos_analysis_execution_policy` named `primal`), `responses`, `controls`, `algorithm_settings`, output processes |
| `primal_parameters.json` | the structural solver document of the primal, reading the model part the optimizer already holds |
| `StructuralMaterials.json` | the primal's materials |
| `MainKratosOpt.py` | the driver: builds `OptimizationAnalysis` and runs it |
| `kkss_optimization_stop.py` | a small process so a **Stop** finishes the run cleanly at the next iteration |

**Optimization progress panel.** **Results ▸ Analysis ▸ Optimization progress** opens a panel showing the formulation (*minimize strain_energy s.t. mass ≤ initial; controls: stiffness*), the verdict (running, finished, stopped, incomplete, or no data yet), the objective against the iteration, each constraint's standardized value against the iteration (at or below zero is satisfied), and the last iterations as a table. Its buttons open the full history in the Plots workspace, open the design fields, and export the summary as CSV. With *Write design fields* on, **Open design fields** opens the per-iteration controls, updates and gradients under `Optimization_Results/` with a timeline. MCP `case_optimization` returns the same summary and verdict.

## Following the shape's evolution — a worked run

The figures below come from a **real run**: OptimizationApplication's own 3D-hook case from `https://github.com/KratosMultiphysics/Examples/blob/master/optimization_application/use_cases/3d_hook/` (a 213,622-cell tetrahedral hook), seeded exactly as described above — a shape (vertex-morphing) control on the hook's own `design_surface_1`, an implicit filter with a 25 mm radius, filter-based mesh motion with the hook's non-design parts damped, with the hook's steel mapped in the model's own units (N/mm, ton/mm³) — and run with **minimize strain energy** (unconstrained compliance minimization) for five constant-size 3 mm steps. Each point of the design surface is a design variable, so the Run executes a primal analysis plus a gradient pass per iteration — about five to six minutes per iteration, or roughly half an hour for the five-iteration run (~6 minutes overall if fewer iterations are requested; measured on this fixture at eight solver threads — thread counts don't imply better solve times).

![Optimization progress panel over the finished real run: the formulation, the objective history and the iteration table beside the hook mesh](/screenshots/problemtype-optimization-progress.png)

**Design fields** opens the per-iteration output in a new Post-Processing tab with a timeline — the initial design first, then one step per iteration, beside the fields the optimizer writes (displacement, reactions, the control and strain-energy fields, the search direction).

![The hook's design-fields timeline: the morphing shape per iteration, with the incident fields the optimizer writes](/screenshots/problemtype-optimization-design-fields.png)

![The shape morphing from the initial design through the five iterations](/screenshots/problemtype-optimization-evolution.gif)

![ROM · Structural Mechanics over the 3D hook: the Reduced-order model stages, projection, POD basis, HROM and Sampling cards beside the hook mesh](/screenshots/problemtype-rom.png)

![ROM Parameters: one range entry whose Varies target is the materials file's Young modulus, with its minimum and maximum](/screenshots/problemtype-rom-parameters.png)

Worked inputs: `https://github.com/KratosMultiphysics/Examples/blob/master/optimization_application/use_cases/archara/shape_only/` (`archara.mdpa`, `ProjectParameters.json`, `implicit_vertex_morphing/optimization_parameters.json`) is a shape-optimization starting point; `https://github.com/KratosMultiphysics/Examples/blob/master/optimization_application/use_cases/3d_hook/` (`hook.mdpa`, `materials_3D.json`, `primal_parameters_main.json`) is the 3D equivalent.

## Checking the optimised shape in KKSS

For a finished topology study, **Check this shape** on the Home screen (or `app__study_from_cut`) asks for a density cut, a share of full material. It creates two static studies with the same supports, loads and material: the solid part, and only the elements above the cut. Plan and run both, then [compare them](./getting-started.md). Less material cannot be stiffer, so read the extra movement and the peak stress against the weight saved.

The check is refused, and creates nothing, when the cut leaves loose pieces or removes part of a support or loaded face; loads are never moved to another surface. An optimiser that was free to remove material under the load usually ends this way. It handles cases with one material region. The cut surface follows the density on the nodes and is not smoothed, so peak stresses at sharp corners depend on the mesh.

## Looking closer at a hot spot

The highest stress of a part often depends on the mesh, and a finer mesh everywhere is slow. **Check and share ▸ Look closer at a hot spot** on the Home screen (or `app__study_zoom`) solves only the region around the peak again, with much smaller elements.

1. Solve a static, linear study of a solid part. Use quadratic elements if you can, for the reason below.
2. Choose **Look closer at a hot spot**. Leave the point empty to take the highest stress of the run, or give one. Leave the size empty to take a few elements each way.
3. KKSS makes a new study. It cuts a box out of the mesh, halves the elements twice, follows round faces and makes the elements quadratic. The cut faces move as they did in the solved part. Your study is not changed.
4. Plan and run the new study, then open **Review run**. **Closer look at a hot spot** shows the highest stress now and before, and how far the two runs are apart on the cut faces.

Supports and loads inside the box stay. Those outside are left out and listed: their effect comes in through the cut faces.

**The review warns when the answer is not reliable:**

- The stress on the cut faces differs by more than 5%. The box is too small, or the first mesh too coarse.
- The highest stress lies at the cut, so the box does not hold the peak.
- The peak lies in a sharp inner corner. The stress there rises with every finer mesh. Give the corner its real radius.
- The first run used linear elements. The region keeps the movement of the first run, with its error.

On a plate with a hole, the peak after a quadratic first run came within 0.2% of a mesh that is fine everywhere. After linear quadrilaterals or hexahedra it stayed about 2% low, and after linear tetrahedra 5% low.

A **Total force** that the box would cut is refused, because only a share of it would act. So are links between two parts when only one is inside. Shells, beams, nonlinear and moving cases are not covered yet.

## Checking a crack in KKSS

A scan found a flaw, or a rule asks you to assume one. **Check and share ▸ Check a crack** on the Home screen (or `app__study_cracked_copy`) tells you whether it grows under the loads of a study.

1. Start from a static structural study with a mesh of linear tetrahedra and one linear-elastic material.
2. Give the crack’s shape, centre, direction and size in the units of the mesh. A round flaw is an ellipse with one half length. A crack that starts at an edge is **Straight**.
3. Give the fracture toughness of the material in MPa·√m, from its data sheet or a test. Without it you get the stress intensity and no verdict. KKSS never guesses it.
4. Give two or three element sizes to see whether the answer settles. Each makes one new study with the same supports, loads and material and the crack in its mesh. Your study is not changed.
5. Plan and run the new studies, then open **Review run**. The verdict **Crack** gives the highest stress intensity along the crack’s edge and reads Pass, Fail or Not assessed. The exported review also says where the highest value is.

A small circular crack in a large block has a published answer, K = 2σ√(a/π). With elements a quarter, a sixth and a ninth of the radius, the highest value came out 3.6 %, 1.6 % and 0.2 % too low.

- The copies use quadratic elements and the AMGCL linear solver when the study left the solver on automatic. Kratos’s automatic choice needs minutes and gigabytes at these sizes; AMGCL needs seconds. The run stops when the forces do not balance, so an unfinished solve cannot pass for an answer.
- An even pressure on both faces of the crack counts. Other loads on the faces, thermal strain, several stiffnesses and moving loads are refused.
- The method holds while the material stays elastic. The review warns when the material law can yield or the result shows plastic strain.
- The verdict is for one load and one crack. It does not cover growth over many load cycles.

To judge a mesh that already holds a crack, name its SubModelPart and the toughness with `app__study_crack_set`. To see the values along the whole edge, open the result and use [Stress intensity](./mesh-mode.md).

## Exporting the optimized shape as CAD

A finished run ends in a real solid: the Optimization panel's **Export CAD** button (or the Kratos Runs row's **Export Optimized Geometry as CAD…**, or the assistant's `case_optimization_cad` tool) writes the run's final shape as STEP through the same `.step` auto-fit pipeline as a mesh export — **shape** mode writes the moved final design-field frame; **topology** contours the density field at a threshold first — with the `<stem>.cad.json` B-rep companion beside it. See [Mesh to CAD](tutorial-mesh-to-cad#5-from-an-optimization-run).

![The optimized hook exported as STEP and reopened in CAD: the run's final design-field frame as a fitted B-rep solid](/screenshots/problemtype-optimization-cad.png)

## Assistant and MCP

The chat sidebar drives case setup through the same servers the viewer uses. `problemtype_list` enumerates the built-ins with families and domains (loading a workspace problemtype *executes* it, so it asks for approval like a write); `problemtype_describe` details one. `case_validate` (read, with optional `checkInstall`), `case_status` (read, carrying compact optimization/ROM briefs), `case_evaluate_quantity` (read) and `case_estimate_timestep` (read) run unasked; `case_generate`, `case_run`, `case_stop`, `case_convergence`, `case_monitors` and `case_optimization` (each able to write files) ask first. `case_rom` (bounded lists, no output path) runs unasked.

Workspace problemtypes live in `.kratos/problemtypes` beside the mesh (plus **Settings ▸ Kratos ▸ Batch Recipe Folders**-style extra paths via `kratos.problemtypes.extraPaths`): `.js` problemtypes load in a sandboxed `node:vm` context, and **`.py` problemtypes load through the bundled Pyodide runtime** (staged beside the app, ~13 MB, loaded only when a `.py` file is discovered). A file that fails to load — either language — shows as a per-file error row instead of a problemtype. `example/problemtypes/coupled.py` in the mesh submodule defines the FSI and CoSimulation problemtypes in Python (`fsi_py`, `cosim_py`), parity-tested against the built-ins — read it as the reference for `domains`, `coupling_interfaces` and the `driver_template` / `extra_files` hooks when authoring your own.
