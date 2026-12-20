# Natural convection in a square cavity

A 50 × 50 mm air-filled cavity, its left wall held at 350 K and its right wall at 293.15 K, with insulated top and bottom: the canonical natural-convection benchmark. Hot air rises along the left wall, crosses the top, descends the cold wall and returns along the bottom. The single number that summarises the whole coupling — fluid momentum, heat conduction and advection, and the Boussinesq body force — is the Nusselt number at the hot wall, and this page checks it against the de Vahl Davis square-cavity benchmark.

## At a glance

<!-- tutorial:glance:begin -->
| | |
|---|---|
| Mesh | 1988 nodes, 3802 cells |
| Run | 600 frames, end time 150 |
| Kratos packages | Kratos core only |
| Download | [buoyancy-cavity case with its verification record](/examples/tutorials/buoyancy-cavity.zip) |
| Open in KKSS | [Open the buoyancy-cavity example in KKSS](kkss://open?example=buoyancy-cavity) |
<!-- tutorial:glance:end -->

## What you will learn

- How the **Buoyancy** problemtype couples the incompressible fluid solver to the thermal solver through the Boussinesq approximation — one mesh, two nested solvers, two materials files.
- Why an enclosed cavity needs a pressure datum, and how the case pins one.
- How to read a heat-transfer result honestly: wall heat fluxes from element gradients, time-averaged over an unsteady plume, against a benchmark correlation whose own scatter you must respect.

## The physical model

Square cavity 50 × 50 mm. Left wall isothermal at 350 K, right wall at 293.15 K, top and bottom adiabatic and no-slip everywhere. Gravity −y. Air at film temperature: ρ = 1.225 kg/m³ (Boussinesq reference), μ = 1.8e-5 Pa·s, k = 0.024 W/m·K, c_p = 1006 J/kg·K. The Rayleigh number is

Ra = g·β·ΔT·L³ / (ν·α) ≈ 8.3e5 (β = 1/293.15 K⁻¹, the ideal-gas value the Boussinesq process defaults to),

so the boundary layers are laminar and a few millimetres thick, and the plume is unsteady — the Nusselt number breathes by tens of percent between frames, which is why the verification averages the wall fluxes over the last 200 frames (50 s) instead of trusting one snapshot.

The reference value is the de Vahl Davis square-cavity benchmark (Nu = 8.82 at Ra = 1e6, Pr = 0.71), scaled to this Ra with the benchmark-range exponent 0.29: Nu ≈ 8.36. (The older MacGregor–Emery correlation, 0.42·Ra^¼·Pr^0.012, reads ≈12.6 here and disagrees with the benchmark by ~50% in this range; the verifier says so rather than quietly averaging the two.)

## Create the geometry

A single rectangle profile, 50 × 50 mm, centred at (25, 25) mm (`cavity.brep` in the downloaded case).

![The cavity in CAD with its named Parts](/screenshots/tutorial-buoyancy-cavity-geometry.png)

*The 50 × 50 mm cavity with the Parts panel open: Domain, Hot, Cold, Walls and Datum.*

## Name the Parts

- **Domain**: the square face.
- **Hot**: the left edge (x = 0).
- **Cold**: the right edge (x = 50 mm).
- **Walls**: the top and bottom edges.
- **Datum**: the corner vertex at the origin — a one-node part whose only job is to pin pressure (see Configure).

## Mesh

2-D triangles, 1–2.5 mm, with wall grading on Hot and Cold (0.5 mm at the wall growing to 2.5 mm within 6–20 mm) so the ~2 mm thermal boundary layers carry a few elements. Exported in metres.

![The graded 2-D cavity mesh in Post-Processing](/screenshots/tutorial-buoyancy-cavity-mesh.png)

*The exported 2-D mesh, graded from 0.5 mm at the hot and cold walls to 2.5 mm in the interior.*

## Configure the problemtype

Open the mesh in **Post-Processing**, select **Buoyancy (natural convection)**, and set:

- **Fluid body**: **Domain**.
- **No-slip** on Hot, Cold and Walls.
- **Thermal · Temperature**: 350 K on Hot, 293.15 K on Cold.
- **Thermal · Initial temperature**: 293.15 K on Domain (leave this unset and the Boussinesq force reads uninitialised temperatures — the classic way to make this case explode).
- **Custom pressure constraints**: 0 Pa on **Datum**. An enclosed incompressible cavity has no pressure datum — without one node pinned, the monolithic pressure is singular and the Newton iteration drifts. One constrained node is enough; it does not change the physics.
- **Materials**: Newtonian (2D) on Domain with air values above, including thermal conductivity 0.024 W/m·K and specific heat 1006 J/kg·K — the thermal copy of the material is written to `BuoyancyMaterials.json` automatically.

Solver settings worth knowing: strategy **Monolithic**, element **Quasi-static VMS**, Δt = 0.25 s to t = 150 s (600 steps) so the plume develops without the fluid Newton iteration diverging; the thermal solver shares the fluid time stepping.

![The Parts and Materials cards for the case](/screenshots/tutorial-buoyancy-cavity-setup.png)

*The Parts and Materials cards with the case configured.*

![The Conditions card for the cavity case](/screenshots/tutorial-buoyancy-cavity-setup-conditions.png)

*The Conditions card: no-slip on Hot, Cold and Walls, 350 K on Hot, 293.15 K on Cold, initial 293.15 K on Domain and a 0 Pa pressure datum on Datum.*

![The Problem data card for the cavity case](/screenshots/tutorial-buoyancy-cavity-setup-solver.png)

*The Problem data card for the buoyant monolithic solver, with the preflight notes and Generate controls.*

## Generate and inspect the case files

Click **Generate case files** and look at `ProjectParameters.json`: one `ThermallyCoupled` solver with nested `fluid_solver_settings` and `thermal_solver_settings`, an `apply_boussinesq_force_process` in the constraints list, and two materials files. The fluid and thermal solvers work on **distinct model parts** (`ThermalModelPart` and `ThermalModelPartThermal`): the coupled solver clones the fluid mesh into the thermal part (sharing nodes), and with a single shared part that clone would empty the volume submodelpart — the fluid solver would then report no elements. Thermal conditions (the wall temperatures) are remapped onto the thermal copy; the Boussinesq process stays on the fluid part and reads temperatures through the shared nodes.

## Run

Set **Settings ▸ Kratos ▸ Python Interpreter** to an environment with Kratos 10.4.3 (`KratosMultiphysics` core is enough — the fluid and convection-diffusion applications ship with it), click **Check environment** on the Home screen, then click **Run case**.

## Inspect the results

Open the results and animate TEMPERATURE: a hot boundary layer climbs the left wall, pools at the top, descends the cold wall and returns along the bottom. At Ra ≈ 8e5 the plume is unsteady — watch the hot-wall layer thicken and shed rather than sit still. VELOCITY shows the same single-cell circulation.

## Verify

The verifier recomputes everything from the last frames and the mesh:

- **Nusselt number** from the time-averaged hot-wall heat flux (element gradients of triangles touching the wall, length-weighted), against the Davis-scaled benchmark (within 25% — the correlation's own scatter, the Boussinesq stretch at ΔT/T ≈ 0.19, and a boundary layer only a few elements thick all live inside that band).
- **Wall heat balance**: time-averaged heat in at the hot wall vs out at the cold wall (within 15%; measured 1.7%).
- **Bounded temperatures**: no node leaves [293.15, 350] K by more than 2 K.
- **Plume developed**: peak speedwell above 0.01 m/s (measured 0.104 m/s).

<!-- tutorial:verified:begin -->
Verified with Python 3.12.14, Kratos 10.4.3, 2 OpenMP threads: 1988 nodes and 3802 cells, 600 frames through t = 150.

| Check | Measured | Limit |
|---|---|---|
| `nusselt_relative_error` | 0.09599487 | ≤ 0.25 |
| `wall_heat_balance_relative` | 0.01651956 | ≤ 0.15 |
| `temperature_overshoot_K` | 0.00001 | ≤ 2 |
| `max_velocity_m_per_s` | 0.1043642 | ≥ 0.01 |
| `nusselt_number` | 7.556579 |  |
| `nusselt_expected` | 8.359 |  |
| `rayleigh_number` | 831009.5 |  |
| `hot_wall_heat_flux_W_m2` | 206.2039 |  |
| `cold_wall_heat_flux_W_m2` | 202.7975 |  |
| `averaged_frames` | 200 |  |

These are tutorial checks with the tolerances shown, not formal solver certification.
<!-- tutorial:verified:end -->

If a re-run misses the Nusselt number, check the property pairing first: air conductivity with water density (the Newtonian defaults) makes the diffusivity a thousand times too small and the thermal field oscillation-dominated — the case then diverges within a few steps, temperatures leaving the wall bracket entirely.

## Troubleshooting

- **"There are no elements in model part …fluid_computational_model_part"** at startup: the thermal solver is sharing the fluid model part (the clone-on-itself failure this case's structure avoids). Regenerate the case with the current KKSS rather than editing the JSON by hand.
- **Temperatures explode within the first steps**: unset initial temperature (Boussinesq reads 0 K), or the density/conductivity pairing is off by orders of magnitude (see Verify), or Δt is far too large for the plume speed on this mesh.
- **Pressure drifts or the fluid solver never converges**: the enclosed cavity has no datum — assign the pressure constraint to Datum (or any single node).
- **No plume, pure conduction (Nu ≈ 1)**: gravity vector zero or wrong sign, or the Boussinesq process missing — check `apply_boussinesq_force_process` is in the constraints list and gravity is [0, −9.81, 0].

## Variations to try

- **Swap the walls** (hot right, cold left): the circulation reverses; the Nusselt number should land in the same band.
- **Halve ΔT**: Ra halves-ish (β·ΔT), the plume steadies, and Nu should follow the Davis scaling down.
- **Heat from below** (bottom wall hot, top cold): Rayleigh–Bénard convection with a critical Ra ≈ 1708 — at this size Ra is far above it, so expect multiple cells and a much higher Nu; the same case machinery handles it unchanged.

## Reproduce and download

Download [the buoyancy-cavity case](/examples/tutorials/buoyancy-cavity.zip). It holds the CAD source, the generated coupled case and the verification record, with SHA-256 hashes. To reproduce, unpack it into an empty folder and run `MainKratos.py` with Kratos 10.4.3 and `KratosMultiphysics` (FluidDynamicsApplication and ConvectionDiffusionApplication ship in the core wheel), using `OMP_NUM_THREADS=2`. Downloaded cases are starting points: rerunning overwrites their generated outputs.
