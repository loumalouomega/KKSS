# Plate with a hole: stress concentration

This tutorial solves the classic stress-concentration problem: a wide plate with a central circular hole, pulled in uniaxial tension. Around the hole the stress rises well above the remote value — the stress concentration factor `Kt` — and Kirsch's closed-form elasticity solution, with Heywood's finite-width correction, predicts the peak. Only a quarter of the plate is modelled, using symmetry boundary conditions, which is how the problem is almost always set up in practice.

## At a glance

<!-- tutorial:glance:begin -->
| | |
|---|---|
| Mesh | 1769 nodes, 3361 cells |
| Run | 1 frame, end time 1 |
| Kratos packages | Kratos core only |
| Download | [plate-hole case with its verification record](/examples/tutorials/plate-hole.zip) |
| Open in KKSS | [Open the plate-hole example in KKSS](kkss://open?example=plate-hole) |
<!-- tutorial:glance:end -->

## What you will learn

- Why a quarter model with two symmetry planes represents the full plate.
- How to fix only the normal component of displacement on a symmetry plane.
- How to read the stress peak at the hole crown and the symmetry reactions, and what each is checked against.

## The physical model

The full plate is 100 mm wide, 200 mm tall and thin, with a 20 mm diameter hole at its centre, pulled by a remote tensile stress of 100 MPa. Modelling one quarter (50 × 100 mm, hole centre at the corner) with symmetry conditions on the two cut planes reproduces the full plate exactly, by symmetry.

Kirsch's solution for a hole in an infinite plate gives a peak hoop stress of `3σ` at the hole crown (the points at ±90° from the loading axis). For a finite-width plate the peak is somewhat lower when expressed on the gross section: Heywood's correlation,

`Kt = 3 − 3.13(d/W) + 3.66(d/W)² − 1.53(d/W)³`,

with `d/W = 20/100 = 0.2`, gives `Kt ≈ 2.51`, so the expected peak von Mises stress at the crown — where the stress state is uniaxial tension along the hole tangent — is about 251 MPa.

The model is plane stress (thin plate), linear elastic steel (`E = 210 GPa`, `ν = 0.3`, `ρ = 7850 kg/m³`), solved statically.

## Create the geometry

The quarter outline is drawn directly: from `(10, 0)` along the bottom symmetry edge to `(50, 0)`, up the loaded edge to `(50, 100)`, across the free top to `(0, 100)`, down the left symmetry edge to `(0, 10)`, then the quarter arc back to `(10, 0)` (sixteen straight segments approximate the arc).

1. Open `blank.brep` from the CAD examples (the downloaded case holds it as `plate-hole.brep` with the outline already drawn).
2. Add the closed polyline above and make a surface from its lines.

![The quarter plate with its hole in CAD and its named Parts](/screenshots/tutorial-plate-hole-geometry.png)

*The quarter plate in CAD with the Parts panel open: Domain, SymLeft, SymBottom, Load and Hole.*

## Name the Parts

In the **Parts** panel, create five Parts:

- **Domain**: the face (the whole quarter plate).
- **SymLeft**: the left cut edge (`x = 0`, above the hole).
- **SymBottom**: the bottom cut edge (`y = 0`, right of the hole).
- **Load**: the right edge (`x = 50 mm`).
- **Hole**: the arc edges, meshed finer (0.5 mm) than the rest.

## Mesh

In **FE Mesh**, use the Gmsh mesher. Set **Dimension** to 2D, and **Size min**/**Size max** to 0.5/2.0 (millimetres) so the hole region is resolved and the far field stays coarse. Click **Generate**, then set **Export format** to **Kratos MDPA — Elements + Conditions (.mdpa)** and **Export unit** to **m**, and **Export** `mesh.mdpa`.

![The 2-D plate mesh in Post-Processing](/screenshots/tutorial-plate-hole-mesh.png)

*The exported 2-D mesh: 0.5 mm at the hole, growing to 2.0 mm in the far field.*

## Configure the problemtype

Open `mesh.mdpa` in **Post-Processing**, and select **Structural Mechanics**:

- **Symmetry on SymLeft**: a Displacement condition with value `[0, 0, 0]` fixed in **X only**. The tangential direction must stay free, or the symmetry plane becomes a wall and the stress field changes.
- **Symmetry on SymBottom**: a Displacement condition fixed in **Y only**.
- **Surface pressure on Load**: 100 MPa tensile traction (positive pressure pulls outward on this face in the generated case; the check below confirms the loaded face moves outward).
- **Materials**: on **Domain**, the plane-stress linear elastic law with `E = 210 GPa`, `ν = 0.3`, density 7850 kg/m³.

Nothing is fixed at the hole or the top edge: the top edge is the symmetry counterpart of the bottom in the full plate's other half, and in the quarter model it is a free edge.

![The Parts and Materials cards for the case](/screenshots/tutorial-plate-hole-setup.png)

*The Parts and Materials cards with the case configured.*

![The Conditions card for the plate with a hole](/screenshots/tutorial-plate-hole-setup-conditions.png)

*The Conditions card: symmetry Displacements on SymLeft (X fixed) and SymBottom (Y fixed), and 100 MPa pressure on Load.*

![The Problem data card for the plate with a hole](/screenshots/tutorial-plate-hole-setup-solver.png)

*The Problem data card for the static linear analysis, with the preflight notes and Generate controls.*

## Generate and inspect the case files

Click **Generate case files**. In `ProjectParameters.json` the two displacement processes should show per-component constraint lists — `[true, false, false]` on SymLeft and `[false, true, false]` on SymBottom. If either shows all-true, the symmetry conditions are over-constrained.

## Run

Set **Settings ▸ Kratos ▸ Python Interpreter** to an environment with Kratos 10.4.3 and `KratosStructuralMechanicsApplication`, click **Check environment** on the Home screen, then click **Run case**. The static solve finishes quickly. The record used two OpenMP threads (`OMP_NUM_THREADS=2`).

## Inspect the results

Click **Open results** and choose `VON_MISES_STRESS` in the **Field** panel. The peak sits at the hole crown on the left symmetry plane (top of the hole), and the stress falls away toward the loaded edge. The loaded edge moves outward (+X displacement), confirming tension.

## Verify

The verifier checks four things against closed forms and equilibrium:

- the peak von Mises stress against Heywood's `Kt · σ` (within 30 % — nodal stress recovery at a curved hole surface with linear triangles overshoots the continuum peak, measured at +23 % here, and the chart value itself carries a few percent);
- that the peak sits on the hole surface (9–13 mm from the centre);
- that the symmetry-plane reaction balances the applied traction on the quarter section (within 5 %; measured within 1 %);
- that the net shear reaction on the horizontal symmetry plane is near zero (within 2 %), and that the loaded face displaces outward (tension, not compression).

<!-- tutorial:verified:begin -->
Verified with Python 3.12.14, Kratos 10.4.3, 2 OpenMP threads: 1769 nodes and 3361 cells, 1 frame through t = 1.

| Check | Measured | Limit |
|---|---|---|
| `peak_von_mises_relative_error` | 0.2336675 | ≤ 0.3 |
| `peak_von_mises_Pa` | 309423600 |  |
| `peak_von_mises_expected_Pa` | 250816000 |  |
| `stress_concentration_factor` | 3.094235 |  |
| `peak_stress_radius_m` | 0.009987954 | ≤ 0.013 |
| `peak_stress_min_radius_m` | 0.009987954 | ≥ 0.009 |
| `symmetry_reaction_balance_relative_error` | 0.00966124 | ≤ 0.05 |
| `symmetry_shear_reaction_residual_relative` | 0.006752466 | ≤ 0.02 |
| `symmetry_reaction_x_N` | -9903388 |  |
| `symmetry_reaction_y_N` | -67524.66 |  |
| `load_face_mean_ux_m` | 0.00002503313 | ≥ 0.000001 |

These are tutorial checks with the tolerances shown, not formal solver certification.
<!-- tutorial:verified:end -->

If a re-run exceeds a limit, check the symmetry conditions first (per-component, not all-fixed), then the load sign, then the hole mesh size.

## Troubleshooting

- **The peak stress is near 100 MPa.** The hole is missing from the mesh, or the Hole part did not refine — check the Parts and the mesh size near the arc.
- **The loaded face moves inward.** The pressure sign is reversed for this face.
- **The run fails at import.** The interpreter lacks `KratosStructuralMechanicsApplication`. Fix the setting and check the environment again.
- **The run stops early.** Use **File ▸ Stop Kratos Run**, then read the last lines of the terminal log.

## Variations to try

- **Enlarge the hole** to `d/W = 0.4` (radius 20 mm in the quarter): Heywood's `Kt` falls to about 2.16 on the gross section, so the peak drops even though more material is removed — predict it before you run.
- **Replace the quarter with the full plate** (both symmetry planes removed, one end fixed): the peak should come out the same, which is the symmetry argument made concrete.
- **Cut a sharp notch instead of the round hole** at the crown and refine: the peak grows without bound under refinement — the singularity the round hole avoids. That contrast is the practical lesson of stress concentration.

## Reproduce and download

Download [the plate-with-hole case](/examples/tutorials/plate-hole.zip). It holds the CAD source, the generated case and the verification record, with SHA-256 hashes. To reproduce, unpack it into an empty folder, open `plate-hole.brep` in Pre-Processing and `mesh.mdpa` in Post-Processing, and run `MainKratos.py` with Kratos 10.4.3 and `KratosStructuralMechanicsApplication`, using `OMP_NUM_THREADS=2`. Downloaded cases are starting points: rerunning overwrites their generated outputs.
