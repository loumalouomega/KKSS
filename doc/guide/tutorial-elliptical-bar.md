# Benchmark: a twisted elliptical bar

A bar with an elliptical cross-section, fixed at one end and twisted at the other. The shear stress is given by the torsion formula of elasticity, so the answer does not come from KKSS.

[Download the model and its case](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/elliptical-bar.zip). It holds the bar as hexahedra (`bar.mdpa`) and the case setup (`bar.kratoscase.json`). The project's live test solves these files.

## The expected answer

For half-axes *a* = 100 mm and *b* = 50 mm and a torque *T* = 1 kN·m, away from the ends:

- the largest shear stress is 2*T*/(π*ab*²) = **2.546 MPa**, at the ends of the short axis;
- at the ends of the long axis it is 2*T*/(π*a*²*b*) = **1.273 MPa**.

In pure shear the von Mises stress is √3 times the shear stress, so divide the value the viewer shows by √3.

## Solve it

Create a study from `bar.mdpa`, apply the settings of `bar.kratoscase.json` (solid elements; `Fixed` held in all directions; on `Loaded` a **Remote force and moment** at (0, 0, 0.6) with a moment of 1000 N·m about Z) and run. Read the stress halfway along the bar, at z = 0.3 m.

This mesh gives **2.44 MPa** at the end of the short axis, 4% under the formula. The stress is read at the nodes on the surface, where it converges slowly: the same bar gives 2.41 MPa with 3,456 hexahedra, 2.44 with 8,192 and 2.48 with 27,648.
