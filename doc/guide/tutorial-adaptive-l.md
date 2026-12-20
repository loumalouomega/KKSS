# Adaptive refinement on an L-bracket

This tutorial solves an L-shaped bracket three times, refining the mesh from the previous result each time. The inner corner of the L is a stress singularity: no mesh resolves it exactly, and the recovered peak stress keeps growing as the mesh improves — which is precisely what adaptive refinement is for. You will watch the corner element size collapse, the tip deflection settle, and the peak stress climb, and check the deflection against a two-arm frame formula.

## At a glance

<!-- tutorial:glance:begin -->
| | |
|---|---|
| Mesh | 6437 nodes, 30850 cells |
| Run | 1 frame, end time 1 |
| Kratos packages | Kratos core only |
| Download | [adaptive-l case with its verification record](/examples/tutorials/adaptive-l.zip) |
| Open in KKSS | [Open the adaptive-l example in KKSS](kkss://open?example=adaptive-l) |
<!-- tutorial:glance:end -->

## What you will learn

- Why a re-entrant corner defeats uniform refinement, and how an error indicator concentrates elements there.
- How to run the loop by hand (solve → adapt → re-solve) or as one approved queue plan from Home.
- Why the corner stress must *not* converge, while the tip deflection must — and how the verifier distinguishes the two.

## The physical model

The bracket is an L in the X–Y plane, extruded 10 mm in Z: a vertical arm 20 mm wide and 80 mm tall, a horizontal arm 20 mm tall reaching 90 mm from the left face, overlapping in a 20 × 20 mm corner block. The foot of the vertical arm (`Support`, the `y = 0` face) is fully fixed. A downward force of 2000 N is applied to the free end face of the horizontal arm (`Load`, the `x = 90 mm` face). Steel throughout: `E = 210 GPa`, `ν = 0.3`, `ρ = 7850 kg/m³`, static and linear.

The inner corner at `(20, 60)` mm is re-entrant (270°): linear elasticity has a singular stress field there, roughly `r^(λ−1)` with `λ ≈ 0.544` for a 270° corner, so the stress peak grows without bound as elements shrink. The *deflection*, an integrated quantity, converges normally — it is the quantity worth checking against a reference.

## The reference deflection

Treat the bracket as a two-arm frame bending in its plane. Both arms share the second moment `I = t·b³/12` with thickness `t = 10 mm` and in-plane width `b = 20 mm`. With `P = 2000 N`:

- the horizontal arm (corner centroid `x = 10 mm` to the tip, `Lh = 80 mm`) bends as a cantilever: `P·Lh³/(3EI)`;
- the vertical arm (base to corner centroid, `Lv = 70 mm`) rotates at its top under the corner moment `M = P·Lh` and the shear `P`: `θ = M·Lv/(EI) + P·Lv²/(2EI)`, and that rotation carries the tip down by a further `θ·Lh`.

Together: about **1.16 mm**. The frame treats the solid corner block as a flexible joint and ignores shear deformation, so the finite-element result converges *below* it — the verifier allows 35 % and says why.

## Create the geometry

Two boxes and one boolean make the L:

1. Open `blank.brep` from the CAD examples (the downloaded case holds it as `bracket.brep`, already built).
2. **Add Box**: centre `(10, 40, 5)`, size `(20, 80, 10)` — the vertical arm.
3. **Add Box**: centre `(50, 70, 5)`, size `(80, 20, 10)` — the horizontal arm.
4. **Boolean ▸ Union** the two solids.

![The L-bracket in CAD with its named Parts](/screenshots/tutorial-adaptive-l-geometry.png)

*The L-bracket with the Parts panel open and Solid, Support and Load named.*

## Name the Parts

- **Solid**: the whole bracket volume.
- **Support**: the foot face at `y = 0`.
- **Load**: the free end face at `x = 90 mm`.

## Mesh (cycle 0)

In **FE Mesh**, a deliberately coarse 3D mesh: **Size min**/**Size max** 1.5/5 mm. Export Kratos MDPA, unit **m**. This coarse solve is the point of the exercise — its tip deflection is still far from converged.

![The cycle-0 coarse mesh in Post-Processing](/screenshots/tutorial-adaptive-l-mesh.png)

*The exported cycle-0 mesh (size 1.5–5 mm); later cycles adapt it from the solved result.*

## Configure the problemtype

Open the mesh in **Post-Processing**, select **Structural Mechanics**, static linear:

- **Displacement on Support**: `[0, 0, 0]`, all components constrained.
- **Surface load on Load**: modulus 2000 N, direction `(0, −1, 0)`, *Total force* (not distributed traction).
- **Materials**: linear elastic 3D on **Solid**, `E = 210 GPa`, `ν = 0.3`, density 7850 kg/m³.

![The Parts and Materials cards for the case](/screenshots/tutorial-adaptive-l-setup.png)

*The Parts and Materials cards with the case configured.*

![The Conditions card for the L-bracket case](/screenshots/tutorial-adaptive-l-setup-conditions.png)

*The Conditions card: fixed Displacement on Support and a 2000 N total Surface load on Load, directed −Y.*

![The Problem data card for the L-bracket case](/screenshots/tutorial-adaptive-l-setup-solver.png)

*The Problem data card for the static linear analysis, with the preflight notes and Generate controls.*

## Run cycle 0, then adapt

Solve the coarse case. The tip already deflects, but the corner stress is smeared over 3.4 mm elements.

Now adapt. The adaptation must read a mesh that carries both the result field *and* the SubModelParts, so the field is transferred onto the case mesh first (the generator does this for the downloaded case; from the assistant, `mesh_adapt`'s recipe plus the part carry-over does the equivalent). With **Home ▸ Plan adaptive refinement** you can approve the whole loop at once — cycles, the `DISPLACEMENT` field, size bounds, an element budget and a quantity stop — and each later cycle becomes its own study on its adapted mesh.

By hand, the equivalent steps per cycle are: enrich the case mesh with `DISPLACEMENT`, run `mesh_adapt` (error indicator, `hMin` 0.8 mm, `hMax` 8 mm, target ≈ 12 000 then ≈ 30 000 elements), regenerate the same case on the adapted mesh, and solve again. The downloaded case holds all three meshes (`mesh.mdpa`, `mesh_adapted1.mdpa`, `mesh_adapted2.mdpa`), each with its generated case beside it.

## Inspect the results

Open each cycle's result and compare:

- `VON_MISES_STRESS` concentrates ever tighter at the inner corner, and its peak keeps rising — that is the singularity being captured, not an error.
- The tip deflection (largest downward `DISPLACEMENT` at the `x = 90 mm` face) settles: the change from cycle 1 to cycle 2 is a seventh of the change from cycle 0 to cycle 1.

## Verify

The verifier checks, per cycle, the tip deflection from the result field and the smallest element touching the corner from the mesh:

- the cycle-2 tip deflection against the frame reference (within 35 % — the frame model neglects shear deformation and treats the corner block as a flexible joint; the coarse cycle sits far outside the band);
- the corner refinement factor (smallest corner element at least 2.5× finer than cycle 0; measured ≈ 8×);
- that successive deflection changes shrink (ratio ≤ 1; measured ≈ 0.14);
- that the peak von Mises stress grows under refinement (the singularity signature).

<!-- tutorial:verified:begin -->
Verified with Python 3.12.14, Kratos 10.4.3, 2 OpenMP threads: 6437 nodes and 30850 cells, 1 frame through t = 1.

| Check | Measured | Limit |
|---|---|---|
| `tip_deflection_relative_error` | 0.2948257 | ≤ 0.35 |
| `corner_refinement_factor` | 7.997179 | ≥ 2.5 |
| `deflection_change_ratio` | 0.1425697 | ≤ 1 |
| `peak_stress_growth_factor` | 2.427885 | ≥ 1 |
| `frame_reference_mm` | 1.16381 |  |

These are tutorial checks with the tolerances shown, not formal solver certification.
<!-- tutorial:verified:end -->

If a re-run exceeds the deflection limit, check the load mode first (the 2000 must be a *total* force), then the support face, then the modulus.

## Troubleshooting

- **The adapted case refuses to generate (missing SubModelPart).** The adaptation read a bare result file, which carries no Parts. Adapt the case mesh enriched with the result field instead.
- **The tip deflection is near zero.** The surface load's modulus is 0 — the by-direction process needs the modulus/direction fields, not a vector value.
- **The peak stress falls under refinement.** The indicator field or bounds are wrong: adapt on `DISPLACEMENT` in error mode, and check the corner element size actually shrank.

## Variations to try

- **Stop on the quantity instead of the cycle count**: approve the loop from Home with a `relativeTolerance` stop on the tip deflection — it should halt after cycle 2, because the change is already within a few percent.
- **Fillet the inner corner** and adapt again: the singularity disappears, the peak stress now converges, and the same loop checks both behaviours.
- **Swap the driver to Hessian** on the von Mises field and compare where the elements land.

## Reproduce and download

Download [the adaptive L-bracket case](/examples/tutorials/adaptive-l.zip). It holds the CAD source, all three cycle meshes with their generated cases, and the verification record with SHA-256 hashes. To reproduce, unpack it into an empty folder and solve each cycle's `MainKratos.py` with Kratos 10.4.3 and `KratosStructuralMechanicsApplication`, using `OMP_NUM_THREADS=2` (each cycle reads its own mesh stem). Downloaded cases are starting points: rerunning overwrites their generated outputs.
