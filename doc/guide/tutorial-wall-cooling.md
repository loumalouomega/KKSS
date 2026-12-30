# Transient wall cooling

A simulation can conserve energy and still predict the wrong cooling rate. In this experiment, halving the film coefficient leaves the energy balance nearly exact but changes the total heat removed by **39%**. Use both an analytical comparison and an energy balance to check the model.

## Run the experiment

From the KKSS source checkout, use Python 3.12 with KratosMultiphysics and KratosConvectionDiffusionApplication 10.4.3 installed.

```sh
OMP_NUM_THREADS=1 python tools/tutorials/verifyWall.py --report wall.json
```

The script takes the material and convection process from the [convective end tutorial](./tutorial-thermal-convective.md). It builds each mesh in a temporary directory, changes the solver to transient and replaces the fixed hot end with insulation. It leaves the original case untouched. The scheduled verification workflow includes the JSON report in the `tutorial-verification` artifact.

## Predict the heat loss

Start a 20 mm thick wall at 400 K. Insulate the left edge and both lateral edges. The right edge exchanges heat with a 300 K environment through a film coefficient of 50 W/(m² K). The conductivity is 1 W/(m K), the density is 1000 kg/m³ and the specific heat is 1000 J/(kg K). Report heat per unit area of the exposed face.

The conduction resistance per unit area, L/k, and the film resistance, 1/h, are both 0.02 m² K/W. The ratio hL/k (Biot number) is 1, so a uniform temperature throughout the wall would be a poor approximation. At 200 s the Fourier number kt/(ρcL²) is 0.5.

For a plane wall, the dimensionless temperature θ = (T − 300 K) / (100 K) is a sum of modes. Take x from the insulated face and use the positive roots μ of μ tan(μ) = hL/k. Each mode contributes

```text
A = 4 sin(μ) / (2μ + sin(2μ))
θ(x,t) contribution = A exp(−μ² kt/(ρcL²)) cos(μx/L)
```

The script uses eight roots. At the exposed face the last factor is cos(μ). For the wall average it is sin(μ)/μ. The resulting reference values at 200 s are

- **2522.610 W/m²** outward heat flux, from h times the surface temperature above ambient.
- **637790.869 J/m²** total heat removed, from ρcL times the drop in mean temperature.

## Separate space and time errors

The mesh has N divisions along each side of the square and two linear triangles per square cell. The first three runs halve the element width at a fixed time step. The next three halve the backward Euler time step on one fixed mesh.

| Refinement | N | Step (s) | Flux (W/m²) | Flux error | Heat removed (J/m²) | Heat error |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Space | 2 | 0.5 | 2544.14 | 0.853% | 644968 | 1.125% |
| Space | 4 | 0.5 | 2528.53 | 0.235% | 639477 | 0.264% |
| Space | 8 | 0.5 | 2524.50 | 0.075% | 638043 | 0.039% |
| Time | 16 | 10 | 2533.66 | 0.438% | 633223 | 0.716% |
| Time | 16 | 5 | 2528.23 | 0.223% | 635560 | 0.350% |
| Time | 16 | 2.5 | 2525.57 | 0.117% | 636734 | 0.166% |

The table records a single-threaded Kratos 10.4.3 run. For each sweep both errors must decrease at every refinement and finish at or below 0.25%. This threshold requires better accuracy than the coarse runs while allowing for discretisation in the direction held fixed. The two sweeps approach the reference heat from opposite sides, so changing both settings together could mask an error.

## Check conservation separately

The script integrates the outward heat flux using the mean of each boundary edge's endpoint temperatures at the end of each step. This matches backward Euler. Separately, it calculates stored energy loss from the mean of the three vertex temperatures of each equal-area triangle. The absolute difference divided by the analytical heat removed must stay below one part per million. This tests discrete conservation much more tightly than agreement with the continuum solution.

The seventh run repeats N = 8 and Δt = 0.5 s with h reduced to 25 W/(m² K). It conserves energy but gives 1718.02 W/m² and 391444 J/m². The script requires this run to fail both comparisons with the original reference. If the balance alone fails, check the sign of the outward flux and the time quadrature. If the balance passes but both comparisons fail, check the material, units and film coefficient.
