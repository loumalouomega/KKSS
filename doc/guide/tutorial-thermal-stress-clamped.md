# Thermal stress in a clamped bar

This tutorial heats a bar that cannot expand. Both ends are fixed, the temperature rises uniformly by 50 K, and the bar answers with a compressive stress of `−E·α·ΔT` — computed here against the closed form. It is the simplest possible thermal-stress problem, and the one where skipping the thermal law is most visible: without it, nothing happens at all.

## At a glance

<!-- tutorial:glance:begin -->
| | |
|---|---|
| Mesh | 1048 nodes, 3896 cells |
| Run | 1 frame, end time 1 |
| Kratos packages | Kratos core only |
| Download | [thermal-stress-clamped case with its verification record](/examples/tutorials/thermal-stress-clamped.zip) |
| Open in KKSS | [Open the thermal-stress-clamped example in KKSS](kkss://open?example=thermal-stress-clamped) |
<!-- tutorial:glance:end -->

## What you will learn

- How the thermal-elastic law turns a nodal temperature field into thermal strain.
- Why a fully clamped heated bar carries `σ = −E·α·ΔT` in its interior.
- How to read stress away from the ends, where the end restraint's triaxial field has decayed.

## The physical model

The bar is the scaled block of [Stationary heat conduction](tutorial-thermal): 18 × 4 × 5 mm, steel (`E = 210 GPa`, `ν = 0.3`, `α = 12·10⁻⁶ /K`), reference temperature 293.15 K, heated uniformly to 343.15 K (`ΔT = 50 K`). Both end faces are fully fixed.

If the bar could expand freely it would simply lengthen by `α·ΔT·L`. Preventing that expansion everywhere requires a compressive axial stress of exactly

`σ = −E·α·ΔT = −210·10⁹ · 12·10⁻⁶ · 50 ≈ −126 MPa`.

Near the fixed ends the constraint is triaxial (the ends also block lateral Poisson expansion), so the von Mises stress there exceeds 126 MPa; the check therefore reads the mid-length slice, where the field is uniaxial and the exact value applies. The companion case [Free thermal expansion of a bar](tutorial-thermal-stress-free) removes the far-end fix and recovers the free expansion instead.

## Create the geometry

The case uses `cad/examples/STP/block.stp` (the downloaded case holds it as `body.stp`), scaled sixfold along X about the origin — the Edits panel's Scale operation with factors `[6, 1, 1]` — giving the 18 × 4 × 5 mm bar.

![The scaled bar in CAD with its named Parts](/screenshots/tutorial-thermal-stress-clamped-geometry.png)

*The 18 × 4 × 5 mm bar in CAD with the Parts panel open: Domain, EndA and EndB.*

## Name the Parts

In the **Parts** panel, create three Parts:

- **Domain**: the volume `solid-0`.
- **EndA**: the face `face-3`, the −X end.
- **EndB**: the face `face-5`, the +X end.

## Mesh

In **FE Mesh**, use the Gmsh mesher, 3D, first order, simplex, size min/max 0.8 mm. Export **Kratos MDPA — Elements + Conditions (.mdpa)** in **metres** as `mesh.mdpa`.

![The tetrahedral bar mesh in Post-Processing](/screenshots/tutorial-thermal-stress-clamped-mesh.png)

*The exported 0.8 mm tetrahedral mesh of the clamped bar.*

## Configure the problemtype

Open `mesh.mdpa` in **Post-Processing**, and select **Structural Mechanics**:

- **Problem data**: static, linear analysis, one step.
- **Thermal body** on **Domain** — note this assigns the *thermal-elastic* law below rather than the plain elastic one; the plain law ignores temperature entirely.
- **Displacement** on **EndA** and on **EndB**: `[0, 0, 0]`, fixed.
- **Temperature** on **Domain**: 343.15 K (the condition is an initial/constant nodal temperature the thermal law reads at the Gauss points).
- **Materials** on **Domain**: Density 7850, Young modulus 210 GPa, Poisson ratio 0.3, **Thermal expansion coefficient** 12·10⁻⁶ /K, **Reference temperature** 293.15 K. The temperature rise that matters is the difference between the applied temperature and this reference: 50 K.

![The Parts and Materials cards for the case](/screenshots/tutorial-thermal-stress-clamped-setup.png)

*The Parts and Materials cards with the case configured.*

![The Conditions card for the clamped bar](/screenshots/tutorial-thermal-stress-clamped-setup-conditions.png)

*The Conditions card: fixed Displacement on EndA and EndB and 343.15 K on Domain.*

![The Problem data card for the clamped bar](/screenshots/tutorial-thermal-stress-clamped-setup-solver.png)

*The Problem data card for the static linear analysis, with the preflight notes and Generate controls.*

## Generate and inspect the case files

Click **Generate case files**. In `StructuralMaterials.json` the Domain property should name the thermal-elastic law with the expansion coefficient and reference temperature; without them the solver would still run — and silently produce an unstressed bar.

## Run

Set **Settings ▸ Kratos ▸ Python Interpreter** to an environment with Kratos 10.4.3 including `KratosConstitutiveLawsApplication` (the thermal laws live there), click **Check environment** on the Home screen, then click **Run case**. The record used two OpenMP threads (`OMP_NUM_THREADS=2`).

## Inspect the results

Click **Open results** and choose `VON_MISES_STRESS`. The interior sits near 126 MPa; the ends run higher where the fixity is triaxial. Axial displacement is zero everywhere — the bar wants to grow and cannot.

## Verify

The verifier reads the mid-length slice (away from both end restraints), compares its mean von Mises stress with `E·α·ΔT` recomputed from the recipe's material values (15 % tolerance, covering the decaying triaxial end field), and bounds the largest axial displacement (2 µm).

<!-- tutorial:verified:begin -->
Verified with Python 3.12.14, Kratos 10.4.3, 2 OpenMP threads: 1048 nodes and 3896 cells, 1 frame through t = 1.

| Check | Measured | Limit |
|---|---|---|
| `clamped_bar_stress_relative_error` | 0.09312403 | ≤ 0.15 |
| `clamped_bar_stress_MPa` | 137.7336 |  |
| `clamped_bar_expected_MPa` | 126 |  |
| `clamped_bar_max_axial_displacement_m` | 6.130302e-7 | ≤ 0.000002 |

These are tutorial checks with the tolerances shown, not formal solver certification.
<!-- tutorial:verified:end -->

If a re-run exceeds the limit, check the material law first (thermal-elastic, with expansion coefficient and reference temperature), then that both ends carry the displacement fix.

## Troubleshooting

- **The stress is zero.** The plain elastic law is assigned, or the Temperature condition is missing. The thermal law is the one that reads temperature.
- **The bar expanded instead of stressing.** One end fix is missing.
- **The run fails at import.** The interpreter lacks `KratosConstitutiveLawsApplication`. Fix the setting and check the environment again.
- **The run stops early.** Use **File ▸ Stop Kratos Run**, then read the last lines of the terminal log.

## Variations to try

- **Release one end** — that is the companion [free-expansion case](tutorial-thermal-stress-free): the same heating then produces movement instead of stress.
- **Heat only half the bar** with a Temperature condition on one half and compare the stress distribution with the uniform case.

## Reproduce and download

Download [the clamped-bar case](/examples/tutorials/thermal-stress-clamped.zip). It holds the CAD source, the generated case and the verification record, with SHA-256 hashes. To reproduce, unpack it into an empty folder, open `body.stp` in Pre-Processing and `mesh.mdpa` in Post-Processing, and run `MainKratos.py` with Kratos 10.4.3 including `KratosConstitutiveLawsApplication`, using `OMP_NUM_THREADS=2`.
