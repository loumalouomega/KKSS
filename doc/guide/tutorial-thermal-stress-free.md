# Free thermal expansion of a bar

The companion of [Thermal stress in a clamped bar](tutorial-thermal-stress-clamped): the same bar, the same uniform +50 K heating, but only one end fixed. Now the bar simply grows by `α·ΔT·L` and stays (away from the fixed end) stress-free. Together the pair shows the two faces of thermal strain: prevented expansion becomes stress, free expansion becomes displacement.

## At a glance

<!-- tutorial:glance:begin -->
| | |
|---|---|
| Mesh | 1048 nodes, 3896 cells |
| Run | 1 frame, end time 1 |
| Kratos packages | Kratos core only |
| Download | [thermal-stress-free case with its verification record](/examples/tutorials/thermal-stress-free.zip) |
| Open in KKSS | [Open the thermal-stress-free example in KKSS](kkss://open?example=thermal-stress-free) |
<!-- tutorial:glance:end -->

## The physical model

Steel bar 18 × 4 × 5 mm, `α = 12·10⁻⁶ /K`, reference 293.15 K, heated uniformly to 343.15 K. The −X end is fully fixed; the +X end is free. The exact solution is uniform axial strain `α·ΔT`, a tip displacement of `α·ΔT·L = 12·10⁻⁶ · 50 · 0.018 ≈ 10.8 µm`, and zero stress outside the fixed end's restraint zone.

## Create the geometry and mesh

Identical to the clamped case: `block.stp` scaled sixfold along X, exported in metres at 0.8 mm. The downloaded case holds the result as `body.stp` and `mesh.mdpa`.

![The scaled bar in CAD with its named Parts](/screenshots/tutorial-thermal-stress-free-geometry.png)

*The 18 × 4 × 5 mm bar in CAD with the Parts panel open: Domain and EndA.*

![The tetrahedral bar mesh in Post-Processing](/screenshots/tutorial-thermal-stress-free-mesh.png)

*The exported 0.8 mm tetrahedral mesh of the bar.*

## Configure the problemtype

In **Post-Processing** with **Structural Mechanics**: the thermal-elastic law on **Domain** (same values as the clamped case), **Temperature** 343.15 K on **Domain**, and **Displacement** `[0, 0, 0]` on the −X end (**EndA**) only. No condition on the far end.

![The Parts and Materials cards for the case](/screenshots/tutorial-thermal-stress-free-setup.png)

*The Parts and Materials cards with the case configured.*

![The Conditions card for the free-expansion bar](/screenshots/tutorial-thermal-stress-free-setup-conditions.png)

*The Conditions card: fixed Displacement on EndA only and 343.15 K on Domain.*

![The Problem data card for the free-expansion bar](/screenshots/tutorial-thermal-stress-free-setup-solver.png)

*The Problem data card for the static linear analysis, with the preflight notes and Generate controls.*

## Run

With Kratos 10.4.3 including `KratosConstitutiveLawsApplication` set as the Python interpreter, click **Run case** (two OpenMP threads in the record).

## Inspect the results

`DISPLACEMENT` grows linearly from zero at the fixed end to about 11 µm at the free end; `VON_MISES_STRESS` is near zero away from the fixed face.

## Verify

The verifier checks the mean tip displacement against `α·ΔT·L` recomputed from the recipe (10 % tolerance) and bounds the mid-length von Mises stress (2 MPa) — the stress-free interior the exact solution predicts.

<!-- tutorial:verified:begin -->
Verified with Python 3.12.14, Kratos 10.4.3, 2 OpenMP threads: 1048 nodes and 3896 cells, 1 frame through t = 1.

| Check | Measured | Limit |
|---|---|---|
| `free_bar_expansion_relative_error` | 0.0345545 | ≤ 0.1 |
| `free_bar_tip_expansion_m` | 0.00001117319 |  |
| `free_bar_expected_m` | 0.0000108 |  |
| `free_bar_interior_stress_MPa` | 0.1049208 | ≤ 2 |

These are tutorial checks with the tolerances shown, not formal solver certification.
<!-- tutorial:verified:end -->

## Reproduce and download

Download [the free-expansion case](/examples/tutorials/thermal-stress-free.zip), with the same reproduction notes as the clamped case.
