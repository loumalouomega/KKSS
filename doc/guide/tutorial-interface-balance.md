# FSI interface balance

A flexible wall can receive the right total force at the wrong height. It will then bend under the wrong moment. Even a transfer that preserves both force and moment can do the wrong work on a deforming wall. This experiment checks all three quantities during one fluid–structure interaction (FSI) step.

## Reproduce the check

Use Python 3.12 and the Kratos 10.4.3 packages listed in the [Mok tutorial](./tutorial-fsi.md). Run from the KKSS source checkout.

```sh
OMP_NUM_THREADS=1 python tools/tutorials/verifyInterface.py --report interface.json
```

The script copies the published fluid mesh and materials to a temporary directory. It replaces the solid with a 5 mm wide, 250 mm tall wall split into 3 by 50 rectangular cells, each divided into two triangles. The base stays fixed. The wet perimeter has **254 fluid nodes and 104 solid nodes**. The original tutorial has 254 on both sides.

The simulation starts from rest and stops at 0.05 s. The report lists each coupling iteration in order. These are successive trials of the same step. The experiment leaves the downloaded case and the usual KKSS solver settings unchanged.

## Compare the two transfers

Let H interpolate the wall's trial displacement onto the fluid boundary. Kratos builds H with its nearest-element mapper. If the solid displacement is u, the fluid sees Hu.

1. **Distributed traction** (`native`). Kratos distributes the nodal fluid reactions over the interface, interpolates the traction onto the solid, reverses its sign and integrates it back into point loads. The script records these loads before replacing them.
2. **Transpose transfer** (`transpose`). For nodal fluid reactions r, use the same mapper to apply −Hᵀr to the solid. The structure solves with these loads and returns a new displacement to the coupling loop.

For the second method the work terms cancel because r · (Hu) = (Hᵀr) · u. The comparison uses the relaxed displacement sent to the fluid and its mapped counterpart, before the next structural solve. This is a virtual work check. Summing these trial values would double-count the physical step.

## Read the report

For this unit-thickness model, each side records the in-plane force components in N, the moment in N·m about the left foot at (0.5, 0) m using the initial positions, and the sum of force dotted with trial displacement in J. The relative imbalance is the magnitude of the sum of the two sides divided by the fluid magnitude. Force uses the vector norm. When both sides are zero, as for work on the first predictor, the imbalance is zero. A nonzero residual against a zero reference fails.

The single-threaded Kratos 10.4.3 run converged in six coupling iterations. The table shows the last trial. Each column uses the **same fluid reactions**. Only the transpose loads drove the wall.

| Relative imbalance | Distributed traction | Transpose transfer |
| --- | ---: | ---: |
| Force | 1.270 | 7.99 × 10⁻¹⁷ |
| Moment | 0.173 | 1.34 × 10⁻¹¹ |
| Virtual work | 0.117 | 5.86 × 10⁻¹⁶ |

The fluid's net force in that trial was only about 0.00136 N. Inspect the dimensional values alongside the ratios when contributions nearly cancel. The distributed-traction column diagnoses this mesh pair and trial state. It does not measure the error of a separate converged simulation.

Scheduled verification checks convergence, the step and node counts, and a maximum relative imbalance of 10⁻⁷ for each transpose transfer. This allows for roundoff and coordinate projection while testing the transfer independently of a displacement tolerance. The run must also exercise nonzero force, moment and work. A silent zero-load run cannot pass. The workflow retains `interface.json` in the `tutorial-verification` artifact.

Use the [full Mok tutorial](./tutorial-fsi.md) to check the published tip history. The first-step audit alone cannot establish the accuracy of the coupled transient on unequal meshes.

## Measure wall bending stiffness

How much of the change in tip motion could come from the solid mesh itself? Remove the fluid and compare the same walls under a known static load. This check takes much less time than the coupled runs.

```bash
OMP_NUM_THREADS=1 python tools/tutorials/verifyWallStiffness.py --report stiffness.json
```

The check uses the tutorial’s plane-stress material and clamped foot. It replaces the large-displacement triangles with linear small-displacement triangles on the same nodes. A uniform horizontal line load of 0.2 N/m across the 5 mm top edge gives a total force of 0.001 N. Dividing this force by the **mean horizontal displacement of the top edge** gives the lateral stiffness. The displacement average weights each segment by length. The coupled comparison below instead tracks the corner point A.

For a slender cantilever, Euler–Bernoulli theory gives a useful scale. With in-plane width b = 0.005 m, out-of-plane thickness t = 1 m, height L = 0.25 m and Young’s modulus E = 2.3 MPa, the second moment of area is I = tb³/12. The estimated stiffness is **k = 3EI/L³ = 4.60 N/m**.

| Wall grid | Triangles | Stiffness (N/m) | Above beam estimate |
| --- | ---: | ---: | ---: |
| Tutorial mesh | 774 | 5.592 | 21.57% |
| 3 × 50 | 300 | 10.793 | 134.63% |
| 6 × 100 | 1,200 | 6.156 | 33.83% |
| 12 × 200 | 4,800 | 4.993 | 8.53% |
| 24 × 400 | 19,200 | 4.700 | 2.18% |

The coarse grid is 93% stiffer than the tutorial mesh. Doubling both grid dimensions reduces the difference to 10.08%. The next refinement crosses below the tutorial value. Agreement with the tutorial and convergence toward beam theory are therefore different tests. This linear calculation cannot predict the large-motion transient on its own.

Scheduled verification checks the base reaction of −0.001 N and moment of 0.00025 N·m to a relative tolerance of 10⁻⁵. It checks that stiffness decreases on the regular grids, the 6 × 100 and 12 × 200 results bracket the tutorial value, the 6 × 100 grid is within 15% of that value and the finest result is within 3% of the beam estimate.

## Full 25-second Mok comparison

The first step checks how loads cross the interface. To see how much the wall actually moves, run three meshes through the entire inlet ramp and subsequent response.

```bash
OMP_NUM_THREADS=1 python tools/tutorials/verifyMok.py --report mok.json
```

All three solves use the same fluid mesh, time step, materials and transpose transfer. The matching run uses the tutorial wall. The other runs use the 3 × 50 grid from the first-step audit and its 6 × 100 refinement. The script samples horizontal displacement at point A, the top-left corner at (0.500, 0.250) m, after every converged step.

![Horizontal displacement over 25 seconds. The matching, refined and coarse walls peak at 77.93, 72.46 and 45.70 mm respectively.](/benchmarks/mok-tip-history.png)

| Wall interface | Peak (mm) | Peak time (s) | At 25 s (mm) |
| --- | ---: | ---: | ---: |
| Published curve, approximate | 83 | 9.5 | 62 |
| Matching, 254 nodes | 77.93 | 9.00 | 58.05 |
| Refined, 207 nodes | 72.46 | 9.00 | 53.99 |
| Coarse, 104 nodes | 45.70 | 9.70 | 34.12 |

**The coarse wall misses both displacement limits.** Its peak is 37.30 mm below the published value and its final motion is 27.88 mm lower. The [tutorial](./tutorial-fsi.md#verify) allows 20 mm and 15 mm respectively. The largest difference between the coarse and matching histories is 33.15 mm at 8.25 s. Their root mean square difference over 500 steps is 24.51 mm.

**The refined wall passes both limits.** The peak error falls to 10.54 mm and the final error to 8.01 mm. Against the matching run, the maximum difference falls to 5.47 mm at 8.95 s and the root mean square difference to 4.09 mm, an 83% reduction.

The [static check](#measure-wall-bending-stiffness) shows that the refined wall also has a more comparable stiffness. Refinement changes both the solid response and the interface sampling. The [interior refinement study](#refine-only-the-wall-interior) holds interface nodes fixed on a shorter, thicker-wall case to separate those effects.

Scheduled verification saves the three histories in seconds and metres in `mok.json` alongside `stiffness.json` in the `mok-transient` artifact. Check each run’s `within_published_limits` flag. The matching and refined walls must pass the tutorial limits. The refined wall must also reduce both differences from the matching history. The regression checks allow two steps of variation in peak times and 3% variation in the coarse and refined peak and final motions and the coarse maximum difference. The coarse benchmark miss remains visible even when the regression checks pass.

## Compare tip histories

Search **Help ▸ Examples ▸ Example gallery…** for `FSI, MVQN` and download **Flexible wall in a channel**. This shorter case has a 20 mm thick wall and a one-second inlet ramp. Its geometry and loading differ from the 5 mm Mok benchmark above.

With the same Kratos environment, pass the downloaded case folder to the comparison script. It reads the prepared inputs and solves ten temporary copies.

```bash
OMP_NUM_THREADS=1 python tools/tutorials/verifyTip.py ../KKSS-Examples/native/flexible_wall --report tip.json
```

The fluid mesh keeps its 23 interface nodes. Start with the supplied matching wall, then halve the solid cell size twice. For each mesh, run the standard distributed traction transfer and the transpose transfer separately. Measure horizontal displacement at the centre of the top edge every 0.05 s, including steps between saved VTK frames.

| Solid cells | Wet solid nodes | Standard peak (mm) | Transpose peak (mm) | Peak time (s) | Largest difference at the same time (mm) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2 × 10 | 23 | 1.693 | 1.693 | 0.65 | 0.000022 |
| 4 × 20 | 45 | 3.638 | 3.649 | 0.85 | 0.01149 |
| 8 × 40 | 89 | 4.914 | 4.930 | 0.90 | 0.01803 |

On the matching mesh the wall has already swung back to 0.345 mm by 1 s. Reading only the final frame misses the peak. With either transfer method, refining the solid changes the response considerably more than switching methods on the same pair of meshes. Refinement also changes the interface sampling. These results establish neither mesh independence nor a reference displacement for Mok.

### Refine only the wall interior

Does the peak still move when both sides sample the same 23 points? The last four solves start from the original 40 triangles. At each level, bisect every interior edge and share its midpoint between adjacent triangles. Subdivide triangles along the boundary without splitting the wet edges or the clamped foot. The fluid mesh, wall dimensions, material and time step stay the same.

| Wall triangles | Standard peak (mm) | Transpose peak (mm) | Peak time (s) | Standard motion at 1 s (mm) |
| ---: | ---: | ---: | ---: | ---: |
| 40 | 1.693 | 1.693 | 0.65 | 0.345 |
| 136 | 3.288 | 3.288 | 0.80 | 2.399 |
| 520 | 3.951 | 3.951 | 0.85 | 3.352 |

Even with the boundary unchanged, the standard peak rises by 2.258 mm between the first and last rows. The two transfer methods agree within 0.00004 mm at every sampled time on these three meshes. The interior discretization alone can therefore shift the coupled peak and its timing. The difference from the uniform sweep also includes changes in the elements next to the boundary, so it cannot be attributed entirely to transfer error.

In `tip.json`, compare `native_1`, `native_fixed_2` and `native_fixed_4` under `history_s_mm`. Each pair gives time in seconds and horizontal displacement in millimetres. Replace `native` with `transpose` for the other transfer. The suffixes 2 and 4 indicate one and two rounds of interior bisection.

Scheduled verification retains all ten histories in `tip.json`. The Kratos 10.4.3 regression checks allow 3% variation in peak and final motion and one step in peak time. The maximum difference between histories must stay below 0.001 mm on the three matching meshes and between 0.001 and 0.03 mm on the two nonmatching meshes. The lower bound detects accidentally running the same transfer twice.
