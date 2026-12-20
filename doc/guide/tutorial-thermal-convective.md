# Heat conduction with a convective end

This tutorial is a variant of [Stationary heat conduction](tutorial-thermal): the same bar, but one end is held at a fixed temperature and the other exchanges heat with a moving fluid by convection instead of being held. The exact answer comes from two thermal resistances in series, so — like the linear case — the whole chain from CAD to solver to post-processing can be checked against a closed form.

## At a glance

<!-- tutorial:glance:begin -->
| | |
|---|---|
| Mesh | 1048 nodes, 3896 cells |
| Run | 1 frame, end time 1 |
| Kratos packages | Kratos core only |
| Download | [thermal-convective case with its verification record](/examples/tutorials/thermal-convective.zip) |
| Open in KKSS | [Open the thermal-convective example in KKSS](kkss://open?example=thermal-convective) |
<!-- tutorial:glance:end -->

## What you will learn

- Why a convective end replaces a fixed temperature with a resistance `1/(hA)`.
- How to set a thermal-face convection condition in the Convection-Diffusion problemtype.
- How the surface temperature floats to whatever the series balance dictates.

## The physical model

Steady conduction with no heat source obeys `∇·(k∇T) = 0` with `k = 1 W/(m·K)`. The bar is 18 mm long (the 3 mm block scaled sixfold along X) with a 4 × 5 mm cross-section, so `A = 2·10⁻⁵ m²`. The +X end is fixed at 400 K. The −X end convects to a 300 K ambient with coefficient `h = 50 W/(m²·K)`; the four side faces carry no condition and are insulated.

Conduction along the bar and convection at the end are resistances in series:

- conduction: `R_cond = L/(kA) = 0.018 / (1 · 2·10⁻⁵) = 900 K/W`
- convection: `R_conv = 1/(hA) = 1 / (50 · 2·10⁻⁵) = 1000 K/W`

The heat flow is therefore `Q = (400 − 300) / (900 + 1000) ≈ 0.0526 W`, and the convective-end surface temperature — the value the solver must find on its own — is `T_s = 300 + Q · R_conv ≈ 352.63 K`. Inside the bar the profile is the straight line from `T_s` at the convective end to 400 K at the fixed end.

## Create the geometry

The case uses the block supplied with the CAD examples, `cad/examples/STP/block.stp`, scaled sixfold along X (the downloaded case holds a byte-identical copy named `body.stp`):

1. Open `block.stp` with **File ▸ Open…**, or open `body.stp` from the downloaded case.
2. In Pre-Processing, scale `solid-0` by `[6, 1, 1]` about the origin (the Edits panel's Scale operation), giving the 18 × 4 × 5 mm bar.

![The scaled bar in CAD with its named Parts](/screenshots/tutorial-thermal-convective-geometry.png)

*The 18 × 4 × 5 mm bar in CAD with the Parts panel open: Domain, ConvectiveEnd and HotEnd.*

## Name the Parts

In the **Parts** panel, create three Parts:

- **Domain**: the volume `solid-0`, the whole bar.
- **ConvectiveEnd**: the face `face-3`, the end on the −X side.
- **HotEnd**: the face `face-5`, the end on the +X side.

## Mesh

In **FE Mesh**, use the Gmsh mesher. Set **Dimension** to 3D, **Element order** to first order, **Element shape** to simplex, and **Size min** and **Size max** to 0.8 (millimetres). Click **Generate**, then set **Export format** to **Kratos MDPA — Elements + Conditions (.mdpa)** and **Export unit** to **m**, and **Export** `mesh.mdpa`. The CAD geometry is in millimetres and the solver reads metres, so the unit matters.

![The tetrahedral bar mesh in Post-Processing](/screenshots/tutorial-thermal-convective-mesh.png)

*The exported 0.8 mm tetrahedral mesh of the bar.*

## Configure the problemtype

Open `mesh.mdpa` in **Post-Processing**, and select **Convection-Diffusion (thermal)**:

- **Problem data**, **Analysis**: **Stationary**; **Time**: step 1 s, end 1 s, one frame.
- **Thermal body** on **Domain**, with the thermal material assigned (Density 1000, Conductivity 1, Specific heat 1000).
- **Fixed temperature** on **HotEnd**: 400 K.
- **Thermal face (radiation / convection)** on **ConvectiveEnd**: ambient temperature 300 K, **Add ambient convection** on, convection coefficient 50. Leave radiation off.

Add no condition to the other four faces; their absence is the insulated boundary the physics assumes.

![The Parts and Materials cards for the case](/screenshots/tutorial-thermal-convective-setup.png)

*The Parts and Materials cards with the case configured.*

![The Conditions card for the convective-end case](/screenshots/tutorial-thermal-convective-setup-conditions.png)

*The Conditions card: fixed 400 K on HotEnd and ambient convection at 300 K with h = 50 W/(m²·K) on ConvectiveEnd.*

![The Problem data card for the convective-end case](/screenshots/tutorial-thermal-convective-setup-solver.png)

*The Problem data card for the stationary conduction analysis, with the preflight notes and Generate controls.*

## Generate and inspect the case files

Click **Generate case files**. In `ProjectParameters.json` the thermal-face process should carry the ambient temperature and convection coefficient you entered. Note that Kratos reads those parameters as doubles: an ambient temperature entered as a bare integer is serialised with a `.0` by the generator, which the process requires.

## Run

Set **Settings ▸ Kratos ▸ Python Interpreter** to an environment with Kratos 10.4.3 and `KratosConvectionDiffusionApplication`, click **Check environment** on the Home screen, then click **Run case**. The stationary solve finishes quickly. The record used two OpenMP threads (`OMP_NUM_THREADS=2`).

## Inspect the results

Click **Open results** and choose `TEMPERATURE` in the **Field** panel. The convective end should sit near 352.6 K — nowhere near the 300 K ambient, because the bar's conduction resistance and the film resistance are comparable. A result that pins that face at exactly 300 K means the condition was applied as a fixed temperature instead of a thermal face.

## Verify

The verifier recomputes the series-resistance surface temperature from the recipe's own `h`, ambient and fixed-end values and the bar dimensions read from the result points, then checks the convective-end mean and the whole linear profile against it.

<!-- tutorial:verified:begin -->
Verified with Python 3.12.14, Kratos 10.4.3, 2 OpenMP threads: 1048 nodes and 3896 cells, 1 frame through t = 1.

| Check | Measured | Limit |
|---|---|---|
| `convective_end_temperature_error_K` | 0.000009944598 | ≤ 0.5 |
| `convective_profile_error_K` | 0.00001953206 | ≤ 0.5 |
| `convective_end_temperature_K` | 352.6316 |  |
| `convective_end_expected_K` | 352.6316 |  |
| `heat_flow_W` | 0.05263158 |  |

These are tutorial checks with the tolerances shown, not formal solver certification.
<!-- tutorial:verified:end -->

If a re-run exceeds the limit, check the Thermal face assignment first (convection enabled, coefficient as intended), then the lateral faces, which must carry no condition.

## Troubleshooting

- **The run fails at import.** The interpreter lacks `KratosConvectionDiffusionApplication`. Fix the setting and check the environment again.
- **The convective end reads 300 K exactly.** The face carries a Fixed temperature instead of a Thermal face.
- **The convective end reads 400 K.** No thermal-face condition is applied there at all.
- **The run stops early.** Use **File ▸ Stop Kratos Run**, then read the last lines of the terminal log.

## Variations to try

- **Double the convection coefficient.** The resistances become 900 K/W and 500 K/W, so the surface temperature moves to about 364 K — closer to the fixed end, because the film now carries less of the drop.
- **Switch radiation on** at a plausible emissivity and predict the new balance before you run it: radiation adds a second, temperature-dependent path in parallel with convection.

## Reproduce and download

Download [the convective-end case](/examples/tutorials/thermal-convective.zip). It holds the CAD source, the generated case and the verification record, with SHA-256 hashes. To reproduce, unpack it into an empty folder, open `body.stp` in Pre-Processing and `mesh.mdpa` in Post-Processing, and run `MainKratos.py` with Kratos 10.4.3 and `KratosConvectionDiffusionApplication`, using `OMP_NUM_THREADS=2`. Downloaded cases are starting points: rerunning overwrites their generated outputs.
