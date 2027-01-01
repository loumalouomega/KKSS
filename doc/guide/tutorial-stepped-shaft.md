# Benchmark: stepped shaft

A shaft that gets thinner carries its highest stress in the fillet between the two diameters. The model is a body of revolution, so half its section is enough. FreeCAD's axisymmetric example quotes the peak stress.

[Download the model and its case](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/stepped-shaft.zip). The diameter drops from 75 to 50 mm through a fillet with a radius of 5 mm. The thick end is clamped and the thin end is pulled with 0.509 MPa. The mesh (`shaft.mdpa`) has 5,816 quadratic triangles, 0.1 mm wide at the fillet. The project's live test solves these files.

## The expected answers

| Quantity | Expected | Run |
| --- | --- | --- |
| Pulling force, 0.509 MPa on the thin end | 999.4 N | **999.4 N** |
| Peak von Mises stress in the fillet | 0.965 MPa | **0.958 MPa** (−0.7 %) |

The force is a check of its own: it is right only when the load acts on the whole circumference.

FreeCAD's example file sets a Poisson ratio of 0, but its quoted stress belongs to 0.3, which this case uses. A separate small finite element program gave 0.967 MPa for 0.3 and 1.051 MPa for 0. With elements of 0.5 mm at the fillet the run gives 0.916 MPa, so a stress peak like this one needs a fine mesh.

## Solve it

Create a study from `shaft.mdpa`, pick **Structural** and apply `shaft.kratoscase.json`, or set the case in the mesh sidebar:

1. Choose the element formulation **Axisymmetric small displacements**. The axis of revolution is Y and the radius is X.
2. Assign **Body / Parts** to `Shaft` with the law `linear_elastic_axisym`, a Young's modulus of 210 GPa and a Poisson ratio of 0.3.
3. Clamp `Bottom` in X and Y, and hold X at zero on `Axis`.
4. Assign **Line load** to `Top` with 509000 in direction (0, 1, 0). On an axisymmetric body this is in N/m².
5. Add `VON_MISES_STRESS` to the results and run.
