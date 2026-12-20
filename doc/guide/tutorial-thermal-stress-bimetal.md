# Bimetal strip curvature

Two metal layers bonded face to face — steel below, aluminium above — heated uniformly. The aluminium wants to expand almost twice as much as the steel; bonded together, neither can: the strip curls toward the steel side. The tip deflection follows Timoshenko's bimetal formula, which this case checks quantitatively.

## At a glance

<!-- tutorial:glance:begin -->
| | |
|---|---|
| Mesh | 1362 nodes, 3811 cells |
| Run | 1 frame, end time 1 |
| Kratos packages | Kratos core only |
| Download | [thermal-stress-bimetal case with its verification record](/examples/tutorials/thermal-stress-bimetal.zip) |
| Open in KKSS | [Open the thermal-stress-bimetal example in KKSS](kkss://open?example=thermal-stress-bimetal) |
<!-- tutorial:glance:end -->

## What you will learn

- How mismatched thermal expansion in bonded layers becomes curvature, not just stress.
- How to model two bonded solids with different thermal-elastic materials.
- Why the clamped end makes the real deflection smaller than the closed form.

## The physical model

The strip is 100 mm long, 4 mm tall (2 mm steel + 2 mm aluminium) and 2 mm thick, clamped at its left end and heated uniformly by 50 K over the reference temperature (293.15 K → 343.15 K). Steel: `E = 210 GPa`, `α = 12·10⁻⁶ /K`. Aluminium: `E = 70 GPa`, `α = 23·10⁻⁶ /K`.

Timoshenko's bimetal curvature for two bonded layers is

`κ = 6·Δα·ΔT·(1+m)² / ( h · (3(1+m)² + (1+m·n)(m² + 1/(m·n))) )`,

with thickness ratio `m = 1`, modulus ratio `n = E_steel/E_aluminium = 3`, total thickness `h = 4 mm` and `Δα = 11·10⁻⁶ /K`. That gives `κ ≈ 0.190 /m`. A clamped strip under constant curvature deflects at the tip by `κL²/2 ≈ 0.95 mm`, downward — toward the steel, because the aluminium side becomes the longer, outer arc.

## Create the geometry

Two boxes in Pre-Processing (the downloaded case holds them as `bimetal.brep`):

- steel: centre `(50, −1, 1)`, size `100 × 2 × 2` mm;
- aluminium: centre `(50, 1, 1)`, size `100 × 2 × 2` mm.

They touch along the `y = 0` plane; the mesh export fragments the shared face so the interface meshes conformally.

![The bonded bimetal layers in CAD with their named Parts](/screenshots/tutorial-thermal-stress-bimetal-geometry.png)

*The steel and aluminium layers in CAD with the Parts panel open: Steel, Alu and Fixed.*

## Name the Parts

- **Steel**: the lower volume. **Alu**: the upper volume.
- **Fixed**: the two `x = 0` end faces (one per layer).

## Mesh

Gmsh, 3D, first order, simplex, size min/max 1.0 mm. Export **Kratos MDPA — Elements + Conditions (.mdpa)** in **metres**.

![The conforming bimetal mesh in Post-Processing](/screenshots/tutorial-thermal-stress-bimetal-mesh.png)

*The exported 1.0 mm mesh, with the steel and aluminium layers sharing a conforming face.*

## Configure the problemtype

In **Post-Processing** with **Structural Mechanics**:

- **Thermal body** on **Steel** and on **Alu**, each with the thermal-elastic law: steel `E = 210 GPa, ν = 0.3, α = 12·10⁻⁶ /K`; aluminium `E = 70 GPa, ν = 0.33, α = 23·10⁻⁶ /K`; reference temperature **293.15 K** on both.
- **Displacement** `[0, 0, 0]` fixed on **Fixed**.
- **Temperature** 343.15 K on both **Steel** and **Alu**.

![The Parts and Materials cards for the case](/screenshots/tutorial-thermal-stress-bimetal-setup.png)

*The Parts and Materials cards with the case configured.*

![The Conditions card for the bimetal strip](/screenshots/tutorial-thermal-stress-bimetal-setup-conditions.png)

*The Conditions card: fixed Displacement on Fixed and 343.15 K temperature on Steel and Alu.*

![The Problem data card for the bimetal strip](/screenshots/tutorial-thermal-stress-bimetal-setup-solver.png)

*The Problem data card for the static linear analysis, with the preflight notes and Generate controls.*

## Generate and inspect the case files

Click **Generate case files**. In `StructuralMaterials.json` both layers should carry their own expansion coefficients — swapping them flips the curl direction, which the check catches.

## Run

With Kratos 10.4.3 including `KratosConstitutiveLawsApplication` set as the Python interpreter, click **Run case** (two OpenMP threads in the record).

## Inspect the results

`DISPLACEMENT` shows the strip curling downward from its clamp, tip down by roughly three quarters of a millimetre. The closed-form estimate is 0.95 mm; the clamped end restrains curvature over about one strip thickness and shear deformation softens the strip further, so the finite-element answer sits below the formula — the verifier's 30 % band covers exactly that modelling gap, and the direction check (downward, toward the steel) separates a layer swap from these effects.

## Verify

The verifier recomputes Timoshenko's curvature from the recipe's own material values, checks the mean tip deflection against `κL²/2` (30 % tolerance, reason recorded), and asserts the tip moves downward.

<!-- tutorial:verified:begin -->
Verified with Python 3.12.14, Kratos 10.4.3, 2 OpenMP threads: 1362 nodes and 3811 cells, 1 frame through t = 1.

| Check | Measured | Limit |
|---|---|---|
| `bimetal_tip_deflection_relative_error` | 0.2091686 | ≤ 0.3 |
| `bimetal_tip_downward_m` | 0.0007528107 | ≥ 0.0002 |
| `bimetal_tip_deflection_m` | -0.0007528107 |  |
| `bimetal_expected_deflection_m` | -0.0009519231 |  |

These are tutorial checks with the tolerances shown, not formal solver certification.
<!-- tutorial:verified:end -->

## Troubleshooting

- **The strip stays flat.** A plain elastic law is assigned to a layer, or the Temperature condition is missing on it.
- **The strip curls upward.** The layers are swapped, or their expansion coefficients are.
- **The run fails at import.** The interpreter lacks `KratosConstitutiveLawsApplication`. Fix the setting and check the environment again.
- **The run stops early.** Use **File ▸ Stop Kratos Run**, then read the last lines of the terminal log.

## Variations to try

- **Swap the layers** (aluminium below): the curl must mirror. 
- **Cool by 50 K instead of heating**: the same curvature with opposite sign — use a Temperature of 243.15 K against the same reference.

## Reproduce and download

Download [the bimetal case](/examples/tutorials/thermal-stress-bimetal.zip), with the same reproduction notes as the clamped case.
