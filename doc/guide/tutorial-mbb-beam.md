# Benchmark: MBB beam

The MBB beam is the standard test of topology optimisation: find the stiffest beam that uses half the material. Andreassen and others published its answer together with an 88-line MATLAB code (*Efficient topology optimization in MATLAB using 88 lines of code*, 2011, [doi:10.1007/s00158-010-0594-7](https://doi.org/10.1007/s00158-010-0594-7)).

[Download the model and its case](https://github.com/loumalouomega/KKSS-Examples/raw/master/benchmarks/mbb-beam.zip). The mesh (`beam.mdpa`) is the right half of the beam, 60 × 20 square elements of size 1. The left edge is the plane of symmetry, a unit force pushes down at its top, and the lower right corner rests on a roller. The project's live test solves these files.

## The expected answer

The papers compare the compliance, which is the force times the displacement under it. Lower is stiffer. It is twice the `strain_energy` that the run reports.

| Quantity | Expected | Run |
| --- | --- | --- |
| Compliance before the first step | 1007.02 | **1007.02** |
| Final compliance | 189.14 | **192.4** (+1.7 %) |
| Material used | 50 % | **50 %** |

The first value belongs to the starting point, with every element at half density. The second is the paper's result with its sharpest filter, on the same mesh and with the same filter radius of 1.8. The project's method differs from the paper's in how it filters and steps, so an exact match is not expected.

A finer mesh comes closer. With 150 × 50 elements and a radius of 4.5, the run reaches 190.7 after 150 steps against the published 191.49.

![The optimised half beam: red elements are solid, blue ones are empty](/screenshots/benchmark-mbb-beam-density.png)

## Solve it

Create a study from `beam.mdpa`, pick **Structural Optimization** and apply `beam.kratoscase.json`. It takes about a minute. The settings that matter:

- **Responses**: the mass, and the strain energy as the objective to minimise.
- **Control**: a topology (SIMP) control on `Beam`, with densities from 0 to 1, Young's modulus from 1e-9 to 1 and a filter radius of 1.8.
- **Constraint**: a mass of at most 600, half of the beam's 1200.
- **Algorithm**: relaxed gradient projection with 200 iterations, a step of 0.05 and no early stop.

Open the last file of `Optimization_Results` and colour it by `DENSITY` to see the design. To keep a rim or a bolt hole in your own part, see [Lighten a part and keep some of it](problemtypes.md#lighten-a-part-and-keep-some-of-it).
