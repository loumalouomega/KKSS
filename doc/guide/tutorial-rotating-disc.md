# Spinning disc benchmark

A thin disc spinning about its axis has a textbook answer, so the result can be checked against a formula instead of against another program.

[Download the model and its case](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/rotating-disc.zip). It holds a quarter of a disc of radius 1 and thickness 0.05 (`disc.stp`, with its edits and Parts) and the case setup (`disc.kratoscase.json`). The project's live test solves these files.

## The expected answer

For a thin disc in plane stress, with density ρ = 7850, angular speed ω = 100, radius R = 1, Young's modulus E = 2.1×10¹¹ and Poisson's ratio ν = 0.3:

- The stress at the centre is σ = (3 + ν)/8 · ρω²R² = **32.38 MPa**. It is the largest von Mises stress in the disc.
- The largest radial displacement is at r = R·√((3 + ν)/(3(1 + ν))) and equals (1 − ν) ρω² r (3 + ν) R² / (12E) = **66.19 µm**.

| Mesh size | Peak von Mises stress | Largest displacement along X |
|---|---|---|
| 0.08 | 30.35 MPa (−6 %) | 76.27 µm (+15 %) |
| 0.025 | 32.39 MPa (+0.02 %) | 66.24 µm (+0.07 %) |

The coarse mesh is shown so you can see how far off a plausible-looking result can be.

## Solve it

1. Unpack into an empty folder and open `disc.stp` with **File ▸ Open…**.
2. In **FE Mesh**, set 3D, first-order simplex elements, and **Size min** and **Size max** to 0.025. Click **Generate**.
3. Export as **Kratos MDPA — Elements + Conditions** to `disc.mdpa` **in the same folder**, leaving **Export unit** at **mm**, which writes the numbers unchanged.
4. Open `disc.mdpa` in **Post-Processing**. The sidebar reads `disc.kratoscase.json` from beside it, with the material, the three supports and the **Centrifugal load** already set.
5. Click **Generate case files**, then **Run case**.

**Do not edit the three Displacement cards.** Each holds one direction and leaves the other two free. The sidebar shows a free direction as 0, and typing in a card turns its free directions into real zeros, which clamps the disc and changes the answer.

## Read the result

Open the results and choose `VON_MISES_STRESS` in the **Field** panel: the top of its range is the centre stress. Then choose the X component of `DISPLACEMENT`: the top of its range is the largest radial displacement, reached on the X-axis inside the rim.

## What this does not cover

Only a quarter is modelled. The steps above hold it by symmetry supports on the two cut faces and on the bottom face.

## The same disc with cyclic symmetry

The download also holds `disc-sector.mdpa` and `disc-sector.kratoscase.json`: the same quarter with identical node layouts on both cut faces, tied by **Cyclic symmetry** (90°, about Z) instead of symmetry supports. The nodes on the axis are held in X and Y, and one rim node is held in Y so that the disc cannot spin freely. Attach the mesh to a study, apply the case settings and run: the centre stress is 32.38 MPa and the largest displacement along X is 66.20 µm, both within 0.02 % of the formulas. This mesh is written by a script; the CAD mesher does not promise matching nodes on two faces.
