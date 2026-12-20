# Conjugate heat transfer: air over a heated slab

Air at 300 K is forced at 0.1 m/s through a 300 × 100 mm duct whose floor is a 100 mm aluminium slab held at 350 K on its underside. Heat must conduct through the slab, cross the fluid–solid interface by a mortar-mapped temperature/flux exchange, and be carried away by the air — the **Conjugate Heat Transfer** problemtype solves all three in one partitioned run. This page runs it for 60 s (3000 steps) and verifies the coupling from the solver's own convergence lines plus the temperature fields.

## At a glance

<!-- tutorial:glance:begin -->
| | |
|---|---|
| Mesh | 2481 nodes, 9744 cells |
| Run | 3000 frames, end time 60 |
| Kratos packages | Kratos core only |
| Download | [conjugate-channel case with its verification record](/examples/tutorials/conjugate-channel.zip) |
| Open in KKSS | [Open the conjugate-channel example in KKSS](kkss://open?example=conjugate-channel) |
<!-- tutorial:glance:end -->

## What you will learn

- How a coupled problemtype is assembled from two domains — a fluid problemtype and a thermal one — sharing one duct geometry and one interface Part.
- Why the fluid thermal copy must be a connectivity-preserving clone (shared nodes *and* shared time), and what a second import does instead.
- How to verify a partitioned solve honestly: the coupling's own convergence per step, not just plausible-looking fields.

## The physical model

Two stacked boxes, 1000 mm long in the flow direction and 100 mm deep: air in the upper 300 mm, aluminium in the lower 100 mm. The slab's underside (Base) is fixed at 350 K; the air enters at 300 K and 0.1 m/s. Aluminium: ρ = 2700 kg/m³, k = 180 W/m·K, c_p = 900 J/kg·K. Air: ρ = 1.2 kg/m³, μ = 1.8e-5 Pa·s, k = 0.026 W/m·K, c_p = 1005 J/kg·K. The duct hydraulic diameter is 150 mm, so Re ≈ 1000 — laminar, with slip walls standing in for a smooth duct wall far from the interface.

Gravity is **off** (0, 0, 0): this is forced convection. With the Boussinesq force on, the heated-channel circulation makes the fluid Newton iteration diverge within about twenty steps on the pinned runtime and the temperature coupling explodes; the case notes this rather than hiding it, because a user who turns gravity back on deserves to know the failure mode. (Natural convection has its own tutorial: [Natural convection in a square cavity](/guide/tutorial-buoyancy-cavity).)

The run is a 60 s transient, deliberately not a steady-state claim: the heat wave penetrates √(αt) ≈ 67 mm of the 100 mm slab in that time, so the interface has warmed to ~329 K and the whole slab is past 328 K, but the profile is still developing. Heat pickup and thermal resistance below are reported as that snapshot.

## Create the geometry

Two boxes (`channel.brep` in the downloaded case): the air volume centred at (500, 150, 50) mm sized 1000 × 300 × 100 mm, the slab centred at (500, −50, 50) mm sized 1000 × 100 × 100 mm. They share the y = 0 face exactly — the mesh must be conforming there for the mortar mappers to pair nodes.

![The channel and slab in CAD with their named Parts](/screenshots/tutorial-conjugate-channel-geometry.png)

*The air channel and solid slab with the fluid and solid Parts named in CAD.*

## Name the Parts

- **Fluid**: the air volume. **Solid**: the slab volume.
- **Inlet** (x = 0) and **Outlet** (x = 1000 mm): fluid faces.
- **Walls**: the remaining fluid faces.
- **Interface**: both coincident y = 0 faces (one per solid) — the generator splits this Part per domain.
- **Base**: the slab's underside (y = −100 mm).

## Mesh

3-D, 25 mm maximum size, exported in metres. The resolution is not cosmetic: the solid needs several elements through its 100 mm thickness, and the interface faces on both sides must resolve the exchanged flux. Coarser interface meshes undershoot at the interface nodes and the redistribution amplifies the undershoot into divergence (see Troubleshooting).

![The conforming channel and slab mesh in Post-Processing](/screenshots/tutorial-conjugate-channel-mesh.png)

*The exported 25 mm mesh, with the fluid and solid sharing a conforming interface.*

## Configure the problemtype

Open the mesh in **Post-Processing**, select **Conjugate Heat Transfer**, and set:

- **Fluid body**: **Fluid**. **Inlet velocity** 0.1 m/s in +x on **Inlet**; **Outlet pressure** 0 on **Outlet**; **Slip** on **Walls**.
- **Fluid thermal interface** on **Interface**; **Thermal · Temperature** 300 K on **Inlet**; **Thermal · Initial temperature** 300 K on **Fluid** (the fluid solver's own initial temperature too).
- **Solid body**: **Solid**. **Solid thermal interface** on **Interface**; **Solid · Temperature** 350 K on **Base**; **Solid · Initial temperature** 300 K on **Solid**.
- **Gravity** 0, 0, 0 (see The physical model).
- **Materials**: Newtonian (3D) air on **Fluid** (including conductivity and specific heat — the thermal copy reads them from `BuoyancyMaterials.json` automatically); solid thermal aluminium on **Solid**.

Solver settings worth knowing: coupled (fluid thermal + solid thermal) iteration cap is the problemtype's default 10 with a 1e-5 relative temperature tolerance; Δt = 0.02 s to t = 60 s (3000 steps) — the coupling converges in 2–4 iterations per step when published, and needs the small step while the thermal wave crosses the slab.

![The Parts and Materials cards for the case](/screenshots/tutorial-conjugate-channel-setup.png)

*The Parts and Materials cards with the case configured.*

![The Conditions cards for the conjugate heat transfer case](/screenshots/tutorial-conjugate-channel-setup-conditions.png)

*The Conditions cards: inlet velocity 0.1 m/s and outlet pressure 0, fluid thermal interface and 300 K inlet, solid thermal interface and 350 K base, and zero gravity.*

![The Problem data card for the conjugate heat transfer case](/screenshots/tutorial-conjugate-channel-setup-solver.png)

*The Problem data card for the coupled fluid–solid thermal analysis, with the preflight notes and Generate controls.*

## Generate and inspect the case files

Click **Generate case files** and look at `ProjectParameters.json`: one `conjugate_heat_transfer` solver with `fluid_domain_solver_settings` (a thermally-coupled buoyancy-shaped fluid domain), `solid_domain_solver_settings`, and `coupling_settings` naming `FluidThermalModelPart.Interface` and `ThermalModelPart.Interface`. The modelers are the interesting part: two MDPA imports (FluidModelPart, ThermalModelPart) and a **ConnectivityPreserveModeler** clone from FluidModelPart to FluidThermalModelPart with reference element/condition names. The clone is load-bearing — it shares nodes *and* the ProcessInfo pointer with the fluid part, and `ConjugateHeatTransferSolver.AdvanceInTime` advances only the fluid part, assuming the thermal copy sees the same TIME/DELTA_TIME. A direct second import of the fluid mesh instead leaves the thermal part at DELTA_TIME = 0 forever, and its transient solve returns NaN temperatures from the first step.

## Run

Set **Settings ▸ Kratos ▸ Python Interpreter** to an environment with Kratos 10.4.3 including `KratosFluidDynamicsApplication`, `KratosConvectionDiffusionApplication` and `KratosFSIApplication` (the solver imports FSIApplication's partitioned utilities; the managed runtime and the Docker image both carry it), click **Check environment** on the Home screen, then click **Run case**. Expect about six minutes on two threads; the coupling line `Converged in N iterations` should appear once per step.

## Inspect the results

Animate the solid's TEMPERATURE: the 350 K base pushes a visible wave up through the slab until the whole slab is above 328 K with the interface near 329 K. In the fluid, a warm layer hugs the interface (peak ~329 K) and thins downstream as it mixes into the 300 K stream; the bulk outlet rise on the verifier's estimator is ~2.6 K. VELOCITY stays the imposed channel profile — gravity is off, so nothing recirculates.

## Verify

The verifier reads the solver log and both result series:

- **Coupling converged every step**: `Converged in` lines cover all 3000 steps, zero NaN residuals, zero fluid non-convergences.
- **Bounded temperatures**: fluid undershoot below the 300 K inlet ≤ 8 K (published 6.5 K of Galerkin wiggle); fluid peak ≥ 320 K (published 329 K); solid minimum ≥ 300 K (published 328.5 K); solid overshoot above 350 K ≤ 0.5 K.
- **Heat arrival**: solid-side interface mean ≥ 310 K (published 328.8 K).
- **Mass balance**: outlet vs inlet face-mean axial velocity within 2% (published 0.0%).
- **Laminar**: inlet Reynolds number ≤ 2300 (published 1000).

<!-- tutorial:verified:begin -->
Verified with Python 3.12.14, Kratos 10.4.3, 2 OpenMP threads: 2481 nodes and 9744 cells, 3000 frames through t = 60.

| Check | Measured | Limit |
|---|---|---|
| `coupling_unconverged_steps` | 0 | ≤ 0 |
| `nan_coupling_residuals` | 0 | ≤ 0 |
| `fluid_nonconvergences` | 0 | ≤ 0 |
| `fluid_temperature_undershoot_K` | 6.45145 | ≤ 8 |
| `fluid_max_temperature_K` | 329.1234 | ≥ 320 |
| `solid_min_temperature_K` | 328.461 | ≥ 300 |
| `solid_temperature_overshoot_K` | 0 | ≤ 0.5 |
| `interface_mean_temperature_K` | 328.7911 |  |
| `mass_flux_imbalance_relative` | 0 | ≤ 0.02 |
| `inlet_reynolds_number` | 1000 | ≤ 2300 |
| `outlet_bulk_rise_K` | 2.648993 | ≥ 0.5 |
| `heat_pickup_W` | 9.584056 |  |
| `thermal_resistance_K_per_W` | 5.216998 |  |
| `steps` | 3000 |  |

These are tutorial checks with the tolerances shown, not formal solver certification.
<!-- tutorial:verified:end -->

Heat pickup (~9.6 W on the verifier's node-mean outlet estimator) and the thermal resistance (50 K / Q ≈ 5.2 K/W) are **transient snapshots at t = 60 s**, not steady-state ratings: the slab is still storing heat. The resistance is reported because it is the number a chip designer reaches for — with the caveat attached, not instead of it.

## Troubleshooting

- **`Relative residual: nan` from iteration 1–2**: the thermal copy is not the clone (regenerate with the current KKSS rather than editing JSON) or the fluid Newton iteration is diverging (check the first `did not converge` line — with gravity left on this case explodes within ~20 steps).
- **Interface temperatures below the inlet temperature early in the run**: the interface mesh is too coarse (sliver elements through a thin slab undershoot, and the redistribution amplifies it). Keep several elements through the solid thickness.
- **Temperatures explode while the fields look fine for the first steps**: the coupled iteration is diverging, usually from the fluid side — smaller Δt first, then check the inlet ramp.
- **`No conditions defined on origin model part` at startup**: the clone modeler lost its reference condition; regenerate.

## Variations to try

- **Turn gravity on** ([0, −9.81, 0]) and watch the solver log: the coupling residual blows up within ~20 steps. Understanding *why* (heated-channel circulation vs the Newton iteration) is the fastest route to trusting the off setting.
- **Double the inlet velocity**: Re ≈ 2000 (still laminar), the warm layer thins, and heat pickup per unit time rises while the outlet rise falls.
- **Fix the slab's top instead of its base** (swap Base to the interface side and insulate the underside): the fluid now heats a slab that can only lose heat upward — a different transient with the same machinery.
- **Run to steady state** (t ≈ 600 s): the slab profile goes linear, and the conduction estimate k·A·(350 − T_interface)/0.1 m becomes a legitimate balance check against the air enthalpy rise.

## Reproduce and download

Download [the conjugate-channel case](/examples/tutorials/conjugate-channel.zip). It holds the CAD source, the generated coupled case and the verification record, with SHA-256 hashes. To reproduce, unpack it into an empty folder and run `MainKratos.py` with Kratos 10.4.3 including the FluidDynamics, ConvectionDiffusion and FSI applications, using `OMP_NUM_THREADS=2` (≈6 minutes). Downloaded cases are starting points: rerunning overwrites their generated outputs.
