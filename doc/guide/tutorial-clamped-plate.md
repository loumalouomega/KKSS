# Benchmark: a clamped square plate

A flat square plate, clamped on all four edges, under uniform pressure. Its centre deflection is a classical result of thin-plate theory (Timoshenko and Woinowsky-Krieger, *Theory of Plates and Shells*), so the answer does not come from KKSS.

[Download the model and its case](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/clamped-plate.zip). It holds a 1 m plate of 2,048 triangles (`plate.mdpa`) and the case setup (`plate.kratoscase.json`). The project's live test solves these files.

## The expected answer

For a side *a*, pressure *q* and bending stiffness *D = Et³ / 12(1 − ν²)* the centre moves 0.001265 *qa⁴/D*. With *a* = 1 m, *t* = 10 mm, *E* = 210 GPa, *ν* = 0.3 and *q* = 1000 Pa this is **0.0658 mm**.

## Solve it

Create a study from `plate.mdpa`, apply the settings of `plate.kratoscase.json` (or set them in the mesh sidebar: element **Shell thick CS-DSG3**, material **Shell** with thickness 0.01, displacement and rotation fixed on `Edges`, surface load 1000 along −Z on `Load`) and run. The smallest `DISPLACEMENT` z component is **−0.0658 mm**, within 0.1 % of the value above.

Use this shell element: the thin shell elements accept none of the materials the case generator writes, and the pre-solve check says so.
