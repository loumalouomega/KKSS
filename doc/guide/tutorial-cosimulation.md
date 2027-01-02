# CoSimulation of a flow over an elastic slab

A fluid channel runs over a thin elastic slab that is held at both ends, and the two are solved as separate Kratos participants. This case uses strong coupling: each time step is repeated until both sides agree on where their common face is. The page also shows what goes wrong with weak coupling, which exchanges the data only once per step.

## At a glance

<!-- tutorial:glance:begin -->
| | |
|---|---|
| Mesh | 561 nodes, 1436 cells |
| Run | 3 frames, end time 0.15 |
| Kratos packages | `KratosCoSimulationApplication==10.4.3`, `KratosFluidDynamicsApplication==10.4.3`, `KratosStructuralMechanicsApplication==10.4.3`, `KratosMappingApplication==10.4.3`, `KratosMeshMovingApplication==10.4.3` |
| Download | [cosim case with its verification record](/examples/tutorials/cosim.zip) |
| Open in KKSS | [Open the cosim example in KKSS](kkss://open?example=cosim) |

KratosCoSimulationApplication, KratosMappingApplication, KratosMeshMovingApplication are not in the docker runtime’s pinned requirements yet; install them from the same Kratos 10.4.3 build.
<!-- tutorial:glance:end -->

## What you will learn

- How the CoSimulation problemtype drives two solvers, and when one exchange per step is not enough.
- Why the slab is dynamic and non-linear, and why both participants use Bossak.
- How the convergence accelerator, the nearest-element mapper and ALE mesh motion each contribute.
- How to read an interface history and a mass balance as coupling diagnostics.

## The physical model

Two touching boxes make the model. A 2.0 × 0.6 × 0.1 m fluid channel sits on a 2.0 × 0.05 × 0.1 m elastic slab held at both ends (x = 0 and x = 2 m), so the flow bends it like a thin beam. The fluid is Newtonian (density 1000 kg/m³, dynamic viscosity 0.6 Pa·s), with a 0.1 m/s inlet in +X, a 0 Pa outlet and slip walls. The slab is linear elastic (E = 500 MPa, ν = 0.3, density 1000 kg/m³).

In each pass the fluid's reaction on the shared face becomes the slab's load, the slab returns its displacement, and the fluid mesh follows through ALE mesh motion with structural similarity. Strong coupling (`gauss_seidel_strong`) repeats the pass until the displacement of the face changes by less than 10⁻⁵, at most ten times per step. The MVQN accelerator learns from the passes before and needs fewer of them, and the nearest-element mapper (`nearest_element`) carries data between the meshes.

The slab is dynamic and non-linear because a linear analysis assembles its stiffness once and never sees the load that the coupling transfers each step. Both participants use Bossak, since BDF2 segfaults on this Kratos branch with the 3D monolithic fluid.

Strong coupling is needed because the fluid is as dense as the slab. The water above the slab has to move with it, and that resistance only shows in the load of the next pass. With a single exchange the slab receives the load of a fluid that has not moved yet and swings too far. Earlier versions of this page used weak coupling, and their numbers were wrong for that reason.

## Create the geometry

1. Open `cad/examples/BREP/blank.brep` in CAD mode.
2. Use the **Box** sketch operation twice: a 2000 × 600 × 100 mm fluid box centred at **(1000, 300, 50) mm**, and a 2000 × 50 × 100 mm structure box centred at **(1000, −25, 50) mm**. The boxes touch on the y = 0 face.
3. The export fragments the touching volumes, so the shared face is meshed once.

![The two touching boxes in CAD mode](/screenshots/tutorial-cosim-geometry.png)

*The fluid box above the slab, in CAD mode.*

## Name the Parts

Name the upper volume `Fluid` and the lower volume `Structure`. On the fluid, name the x = 0 face `Inlet`, the x = 2000 mm face `Outlet`, and the top, front and back faces `Walls`. Name the shared y = 0 face `Interface` once, marked as the coupling surface on both sides. Name the slab's two end faces `Fixed`. Use **Solid** selection for the bodies and **Surf** for boundaries.

![The Parts panel with the named Parts](/screenshots/tutorial-cosim-parts.png)

*The CAD window with the Parts panel open, showing the named Parts.*

## Mesh

Under **FE Mesh**, choose Gmsh, 3D, first-order tetrahedra, with global size min/max **100/100 mm**. The size is uniform on purpose: the shared face must mesh identically from both volumes, so it cannot be graded. Choose **MDPA Elements**, set the export units to **m**, and export as `mesh.mdpa`. The published mesh files hold 392 fluid nodes with 1055 tetrahedra and 169 structure nodes with 381 tetrahedra: 561 nodes and 1436 cells in all.

![The exported mesh of both bodies](/screenshots/tutorial-cosim-mesh.png)

*The uniform 100 mm tetrahedral mesh of both bodies, with the shared interface face between them.*

![The CAD window after FE Mesh Generate, with the Parts panel open](/screenshots/tutorial-cosim-fe-mesh.png)

*The CAD window after FE Mesh ▸ Generate: 501 nodes and 1,432 elements in this run, with the Parts panel open.*

## Configure the problemtype

Select **Generic Coupling (CoSimulation)** and set:

- **Coupling**: Strong, with at most 10 iterations and tolerances of 1e-5 (the defaults). **Convergence accelerator**: MVQN. **Mapper**: Nearest element. **Move the fluid mesh (ALE)**: on.
- **Time**: fluid time step 0.05 s, end time 0.15 s (three steps). Bossak for both participants. Compute reactions on the fluid, so the slab receives the flow force.
- **Conditions**: 0.1 m/s in +X at `Inlet`; 0 Pa at `Outlet`; slip on `Walls`; `Interface` on both sides; ALE mesh displacement on `Inlet`, `Outlet` and `Walls`; zero displacement on `Fixed`.
- **Materials**: fluid 3D Newtonian (1000 kg/m³, 0.6 Pa·s); slab 3D linear elastic (E = 500 MPa, ν = 0.3, 1000 kg/m³).

![The Problemtype setup card](/screenshots/tutorial-cosim-setup.png)

*The setup card, with the CoSimulation problemtype and its two participants.*

![The Conditions card](/screenshots/tutorial-cosim-setup-conditions.png)

*The Conditions card: the inlet, the ALE boundaries and the interface on both sides.*

![The Solver card](/screenshots/tutorial-cosim-setup-solver.png)

*The Solver card, with the settings written for each participant.*

## Generate and inspect the case files

Click **Generate case files**. A coupled case writes:

- `ProjectParametersCoSim.json`, the coupling driver: strong Gauss–Seidel coupling with its criterion and accelerator, the nearest-element mapper and the coupling sequence.
- `ProjectParametersCFD.json`, the fluid participant, an `ale_fluid` solver with structural-similarity mesh motion.
- `ProjectParametersCSM.json`, the structure participant.
- `FluidMaterials.json` and `StructuralMaterials.json`, one materials file per domain.
- `MainKratosCoSim.py`, the driver the run starts.
- `kkss_flow_boundaries.py`, which keeps the flow from leaking where the walls, the slab and the inlet and outlet meet.
- `mesh_Fluid.mdpa` and `mesh_Structural.mdpa`, sliced from `mesh.mdpa`, with `mesh.kratoscase.json` and `recipe.json` beside them.

The published folder also holds `verification.json` and the convergence log of the verified run, `kkss-convergence-v2.jsonl`, with three step records and an end record. Read any generation warnings under the Problemtype panel first.

## Run

Set **Settings ▸ Kratos ▸ Python Interpreter** to a Python that imports Kratos Multiphysics 10.4.3 with CoSimulationApplication, FluidDynamicsApplication, StructuralMechanicsApplication, MappingApplication and MeshMovingApplication. **Check environment** on the Home screen confirms it.

Click **Run case**. After the driver's import check, it starts `MainKratosCoSim.py` in the embedded terminal. The verified run used `OMP_NUM_THREADS=2`. Each of the three steps writes a record to `kkss-convergence-v2.jsonl` with the residual of every pass, and **Kratos Runs** plots them. In the verified run the steps converged after 6, 4 and 5 passes.

## Inspect the results

Click **Open results**. A Post-Processing tab opens at the latest complete step, step 3 of 3, and the document chip names the open file. Open the slab's output in a second tab with **File ▸ New Mesh Tab**, then **File ▸ Open…** and the last `Structure_` file.

In the fluid tab, select **Field** and `VELOCITY`. In the slab tab, select `DISPLACEMENT`, turn on **Deformed**, set **Warp scale** to **100×**, and press `5` for the front view, as in the displacement animation below. The warp is display only: every number in the Field panel and the plots is the solver's own. The slab's motion is read from the interface-displacement history below. For the field controls, see [Reading a Kratos result in KKSS](tutorial-reading-results).

The interface history is the vertical displacement of interface node 89 at the three output steps (0.05, 0.10 and 0.15 s): −1.10 mm, then −2.48 mm, then −2.19 mm. The flow starts at full speed, so its pressure pushes the slab down, and the slab turns back in the third step. The pressure history follows interface node 121, which sits at the same place on the fluid side: 458 Pa, then 1532 Pa, then 1414 Pa.

The fluid ends each step where the slab is. `MESH_DISPLACEMENT` on the fluid side and `DISPLACEMENT` on the slab side differ by at most 0.001 mm.

![Fluid velocity on the final frame](/screenshots/tutorial-cosim-results.png)

*Fluid VELOCITY on the final frame, automatic colour range.*

![Fluid pressure on the final frame](/screenshots/tutorial-cosim-pressure.png)

*Fluid PRESSURE on the final frame, automatic colour range.*

![Fluid mesh displacement](/screenshots/tutorial-cosim-mesh-displacement.png)

*MESH_DISPLACEMENT on the final frame: the fluid mesh moves with the slab.*

![Interface displacement history](/screenshots/tutorial-cosim-interface-displacement-history.png)

*Vertical displacement of interface node 89 at the three output steps.*

![Interface pressure history](/screenshots/tutorial-cosim-pressure-history.png)

*Pressure at interface node 121 across the three output steps.*

![Fluid velocity over the steps](/screenshots/tutorial-cosim-velocity.gif)

*VELOCITY over the output steps, colour pinned at 0 to 0.22 m/s.*

![The structure slab at t = 0.15 s, coloured by displacement magnitude](/screenshots/tutorial-cosim-structure.png)

*The structure slab at the last output step, t = 0.15 s, coloured by displacement magnitude from 0 to 2.20 mm and drawn at a 100× warp for display, which exaggerates the sag.*

![Structure displacement over the steps](/screenshots/tutorial-cosim-displacement.gif)

*Structure DISPLACEMENT over the output steps, at warp 100× (display only), colour pinned at 0 to 2.5 mm.*

## Verify

The verifier checks the final frame and the three steps. The checks that matter most:

- **Inlet and outlet.** The inlet velocity matches its 0.1 m/s profile exactly (error 0, against 10⁻⁶ m/s), and the outlet holds 0 Pa (error 0, against 10⁻⁶ Pa). The two corner nodes where the inlet meets the interface follow the moving wall and carry zero speed in the final frame. They pull the 20-node inlet-face mean down to 0.09 m/s, the 0.01 m/s deviation in the table, inside its 0.02 m/s limit. The outlet mean of 0.132 m/s is informational only.
- **Mass balance.** The net flux through the inlet and outlet, integrated over the frames, plus the change in the moving fluid volume should cancel. The residual, relative to the 2.83 × 10⁻⁴ m³ the inlet delivers in one step, is 9.5 % against a 35 % limit. Most of it comes from summing a fast start over only three frames. Between the first and the last frame the fluid volume grows by 1.14 × 10⁻⁴ m³ as the slab sags, which is what makes the balance non-trivial.
- **Structure motion.** The peak displacement in the last frame is 2.202 mm, against 20 mm.
- **Coupling.** The three steps took 6, 4 and 5 iterations of the 10 allowed, and all of them converged.

<!-- tutorial:verified:begin -->
Verified with Python 3.13.18, Kratos 10.4.3, 2 OpenMP threads: 561 nodes and 1436 cells, 3 frames through t = 0.15.

| Check | Measured | Limit |
|---|---|---|
| `inlet_velocity_error_m_per_s` | 0 | ≤ 0.000001 |
| `interface_corner_speed_m_per_s` | 0 |  |
| `outlet_pressure_error_Pa` | 0 | ≤ 0.000001 |
| `inlet_face_mean_m_per_s` | 0.01 | ≤ 0.02 |
| `outlet_face_mean_m_per_s` | 0.1321337 |  |
| `inlet_face_nodes` | 20 |  |
| `outlet_face_nodes` | 20 |  |
| `delivered_volume_m3` | 0.0002833333 |  |
| `fluid_volume_change_m3` | 0.0001135945 |  |
| `ale_mass_balance_error` | 0.09498337 | ≤ 0.35 |
| `peak_structure_displacement_m` | 0.002202321 | ≥ 1e-7 |
| `peak_structure_displacement_limit_m` | 0.002202321 | ≤ 0.02 |
| `coupling_steps` | 3 |  |
| `coupling_nonconverged_steps` | 0 |  |

These are tutorial checks with the tolerances shown, not formal solver certification.
<!-- tutorial:verified:end -->

## Troubleshooting

- **The mass balance nears the 35 % limit.** The steps are too long for the motion. Shorten them; do not loosen the limit.
- **A step does not converge in ten iterations.** Shorten the fluid time step first, then raise **Max coupling iterations**.
- **Generate refuses the pairing.** The two sides do not overlap in space. Check that `Interface` is marked on both sides and names the same shared face.
- **Strong coupling is refused.** CoSimulation requires ALE mesh motion for strong coupling, so leave ALE on.

## Variations to try

- **Weak coupling.** Set the Coupling card to **Weak** and generate again. Generate warns that the fluid is not light next to the structure. In our run the middle of the slab moved 4.8 mm in the first step instead of 1.1 mm, and it still swung by 2 to 3 mm after a second. Weak coupling suits light fluids, such as air around steel.
- **Smaller steps.** Halve the fluid time step to 0.025 s and see how the balance responds.
- **Other accelerators and mappers.** The Coupling card also offers IQN-ILS and Aitken relaxation, and the mapper can be barycentric.

## Reproduce and download

[Download this runnable case](/examples/tutorials/cosim.zip). The archive holds the CAD source, the generation setup, the generated case, the verification record with SHA-256 provenance, and the convergence log. It was verified with CAD-Preview `2cd5c38`, mesh `fc5e9b3` and KKSS-Problemtypes `808d3c7`. It has no VTK timeline, so run the case to produce one. Downloaded cases are starting points: rerunning overwrites their generated outputs.
