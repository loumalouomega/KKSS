# Benchmark: a buckling column

A slender column, clamped at the bottom and free at the top, pressed along its axis. Euler's formula gives the load at which it bends sideways, so the answer does not come from KKSS.

[Download the model and its case](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/buckling-column.zip). It holds a 1 m column of 64 shells (`column.mdpa`) and the case setup (`column.kratoscase.json`). The project's live test solves these files.

## The expected answer

For a length *L*, stiffness *E* and second moment of area *I*, a column with one free end buckles at *π²EI* / 4*L*². With *L* = 1 m, a 100 × 20 mm section and *E* = 210 GPa this is **34.54 kN**.

## Solve it

Create a study from `column.mdpa`, apply the settings of `column.kratoscase.json` (or set them in the mesh sidebar: **Analysis** → **Buckling**, element **Shell thick corotational (MITC)**, material **Shell** with thickness 0.02 and Poisson's ratio 0, displacement and rotation fixed on `Start`, point load along −X on `End`) and run.

The load of the case is 1 kN in total. A **Point load** acts on every node of its part, so each of the three nodes of `End` takes a third of it.

The Problemtype panel and the run review show the load factors. The first is **34.55**, which means that the column buckles at 34.55 kN, within 0.1% of Euler's load. The next two belong to shapes with more waves. The buckled shapes are in `EigenResults`.

## What the factor means

The factor multiplies every load of the case. A factor under 1 means that the part buckles before the loads are fully applied, and the review warns about it.

A perfect column is assumed. Imperfections and yielding are not included, so a real column can buckle earlier. If the loads stretch the part, there is no buckling load, and the run ends with that reason instead of a number.
