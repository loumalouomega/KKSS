# Benchmark: a pressurised thick pipe

A thick-walled pipe under inner pressure, held so that it cannot lengthen (plane strain). Its stresses and displacement are given exactly by Lamé's solution, so the answer does not come from KKSS.

[Download the model and its case](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/pressurised-pipe.zip). It holds a quarter of the pipe, one layer deep (`pipe.mdpa`), and the case setup (`pipe.kratoscase.json`). The project's live test solves these files.

## The expected answer

For inner radius *a* = 1 m, outer radius *b* = 2 m, pressure *p* = 1 MPa, *E* = 210 GPa and *ν* = 0.3, at the inner face:

- radial stress −*p*, hoop stress *p*(*b*² + *a*²)/(*b*² − *a*²) = 1.667 MPa and axial stress *ν* times their sum, giving a von Mises stress of **2.313 MPa**;
- radial displacement (1 + *ν*)/*E* · *pa*²/(*b*² − *a*²) · ((1 − 2*ν*)*a* + *b*²/*a*) = **9.079 µm**.

## Solve it

Create a study from `pipe.mdpa`, apply the settings of `pipe.kratoscase.json` (solid elements; X fixed on `CutX`, Y on `CutY`, Z on `Faces`; surface pressure 1 MPa on `Inner`) and run. The largest displacement is within 0.2 % and the largest von Mises stress within 0.6 % of the values above.
