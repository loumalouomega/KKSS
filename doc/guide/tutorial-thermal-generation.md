# Uniform heat generation between fixed ends

This tutorial is a variant of [Stationary heat conduction](tutorial-thermal): the same bar with both ends held at 300 K, but heat is generated uniformly throughout its volume — as in a resistive heating element or a reacting sample. The exact answer is a parabola with a closed-form peak, so the case checks the volumetric source path against theory.

## At a glance

<!-- tutorial:glance:begin -->
| | |
|---|---|
| Mesh | 1048 nodes, 3896 cells |
| Run | 1 frame, end time 1 |
| Kratos packages | Kratos core only |
| Download | [thermal-generation case with its verification record](/examples/tutorials/thermal-generation.zip) |
| Open in KKSS | [Open the thermal-generation example in KKSS](kkss://open?example=thermal-generation) |
<!-- tutorial:glance:end -->

## What you will learn

- Why both fixed ends plus uniform generation give a parabola, not a line.
- How to add a volumetric heat source in the Convection-Diffusion problemtype.
- Why the peak sits at mid-length and scales with `qL²/(8k)`.

## The physical model

Steady conduction with a uniform volumetric source `q` obeys `∇·(k∇T) + q = 0` with `k = 1 W/(m·K)`. The bar is 18 mm long, both ends are fixed at 300 K, and the side faces are insulated. With `x` measured from one end over length `L`, the exact solution is

`T(x) = 300 K + q/(2k) · x · (L − x)`,

a parabola peaking at mid-length with `T_max = 300 K + qL²/(8k)`. The case generates `q = 800000 W/m³`, giving `T_max = 300 + 800000 · 0.018² / 8 ≈ 332.4 K`. Each end carries away half the generated heat, `qAL/2 ≈ 0.144 W`.

Density and specific heat do not affect the stationary result; they feed only the transient storage term the stationary solver swaps out.

## Create the geometry

The case uses the block supplied with the CAD examples, `cad/examples/STP/block.stp`, scaled sixfold along X (the downloaded case holds a byte-identical copy named `body.stp`):

1. Open `block.stp` with **File ▸ Open…**, or open `body.stp` from the downloaded case.
2. In Pre-Processing, scale `solid-0` by `[6, 1, 1]` about the origin (the Edits panel's Scale operation), giving the 18 × 4 × 5 mm bar.

![The scaled bar in CAD with its named Parts](/screenshots/tutorial-thermal-generation-geometry.png)

*The 18 × 4 × 5 mm bar in CAD with the Parts panel open: Domain, ColdEnd and HotEnd.*

## Name the Parts

In the **Parts** panel, create three Parts:

- **Domain**: the volume `solid-0`, the whole bar.
- **ColdEnd**: the face `face-3`, the end on the −X side.
- **HotEnd**: the face `face-5`, the end on the +X side. (Despite the names, both ends are fixed at 300 K here.)

## Mesh

In **FE Mesh**, use the Gmsh mesher. Set **Dimension** to 3D, **Element order** to first order, **Element shape** to simplex, and **Size min** and **Size max** to 0.8 (millimetres). Click **Generate**, then set **Export format** to **Kratos MDPA — Elements + Conditions (.mdpa)** and **Export unit** to **m**, and **Export** `mesh.mdpa`. The CAD geometry is in millimetres and the solver reads metres, so the unit matters.

![The tetrahedral bar mesh in Post-Processing](/screenshots/tutorial-thermal-generation-mesh.png)

*The exported 0.8 mm tetrahedral mesh of the bar.*

## Configure the problemtype

Open `mesh.mdpa` in **Post-Processing**, and select **Convection-Diffusion (thermal)**:

- **Problem data**, **Analysis**: **Stationary**; **Time**: step 1 s, end 1 s, one frame.
- **Thermal body** on **Domain**, with the thermal material assigned (Density 1000, Conductivity 1, Specific heat 1000).
- **Fixed temperature** on **ColdEnd** and on **HotEnd**: 300 K each.
- **Heat flux (volume)** on **Domain**: 800000 W/m³.

Add no condition to the other four faces; their absence is the insulated boundary the physics assumes.

![The Parts and Materials cards for the case](/screenshots/tutorial-thermal-generation-setup.png)

*The Parts and Materials cards with the case configured.*

![The Conditions card for the heat-generation case](/screenshots/tutorial-thermal-generation-setup-conditions.png)

*The Conditions card: fixed 300 K on ColdEnd and HotEnd and an 800000 W/m³ volume heat flux on Domain.*

![The Problem data card for the heat-generation case](/screenshots/tutorial-thermal-generation-setup-solver.png)

*The Problem data card for the stationary conduction analysis, with the preflight notes and Generate controls.*

## Generate and inspect the case files

Click **Generate case files**. In `ProjectParameters.json` the volumetric heat-flux process should carry the source strength you entered on the Domain model part.

## Run

Set **Settings ▸ Kratos ▸ Python Interpreter** to an environment with Kratos 10.4.3 and `KratosConvectionDiffusionApplication`, click **Check environment** on the Home screen, then click **Run case**. The stationary solve finishes quickly. The record used two OpenMP threads (`OMP_NUM_THREADS=2`).

## Inspect the results

Click **Open results** and choose `TEMPERATURE` in the **Field** panel. The temperature should peak near 332.4 K at mid-length and fall to 300 K at both ends — a symmetric hump, flat across each cross-section. A peak at either end, or a straight line, means the source or a fixed temperature is misassigned.

## Verify

The verifier recomputes the parabola from the recipe's own source strength and conductivity and the bar length read from the result points, then checks the peak and the whole profile against it.

<!-- tutorial:verified:begin -->
Verified with Python 3.12.14, Kratos 10.4.3, 2 OpenMP threads: 1048 nodes and 3896 cells, 1 frame through t = 1.

| Check | Measured | Limit |
|---|---|---|
| `generation_peak_temperature_error_K` | 0.01531288 | ≤ 0.5 |
| `generation_profile_error_K` | 0.09023544 | ≤ 0.5 |
| `generation_peak_temperature_K` | 332.4153 |  |
| `generation_peak_expected_K` | 332.4 |  |

These are tutorial checks with the tolerances shown, not formal solver certification.
<!-- tutorial:verified:end -->

If a re-run exceeds the limit, check the Heat flux (volume) assignment first, then the two fixed temperatures.

## Troubleshooting

- **The run fails at import.** The interpreter lacks `KratosConvectionDiffusionApplication`. Fix the setting and check the environment again.
- **The field stays at 300 K everywhere.** The volumetric source is not applied — check the Heat flux (volume) condition is on Domain.
- **The peak is at an end, not the middle.** One end temperature is missing or wrong.
- **The run stops early.** Use **File ▸ Stop Kratos Run**, then read the last lines of the terminal log.

## Variations to try

- **Double the source strength.** The peak excess doubles (to about 64.8 K over the ends) while the parabola's shape is unchanged.
- **Fix only one end** and insulate the other: predict where the peak moves before you run it.

## Reproduce and download

Download [the heat-generation case](/examples/tutorials/thermal-generation.zip). It holds the CAD source, the generated case and the verification record, with SHA-256 hashes. To reproduce, unpack it into an empty folder, open `body.stp` in Pre-Processing and `mesh.mdpa` in Post-Processing, and run `MainKratos.py` with Kratos 10.4.3 and `KratosConvectionDiffusionApplication`, using `OMP_NUM_THREADS=2`. Downloaded cases are starting points: rerunning overwrites their generated outputs.
